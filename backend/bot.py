import os
import re
from pathlib import Path
import aiohttp
from dotenv import load_dotenv

from pipecat.frames.frames import (
    Frame,
    LLMFullResponseEndFrame,
    LLMRunFrame,
    TTSAudioRawFrame,
    TextFrame,
    TranscriptionFrame,
)

from pipecat.turns.user_stop import SpeechTimeoutUserTurnStopStrategy
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)

from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.turns.user_start import (
    VADUserTurnStartStrategy,
    TranscriptionUserTurnStartStrategy,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.services.elevenlabs.stt import (
    ElevenLabsRealtimeSTTService,
    CommitStrategy,
)
from pipecat.services.elevenlabs.tts import ElevenLabsHttpTTSService
from pipecat.services.google.llm import GoogleLLMService
from pipecat.services.llm_service import FunctionCallParams
from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
from pipecat.adapters.llm.schemas.tools_schema import ToolsSchema

from database import (
    check_doctor_availability,
    book_appointment,
    cancel_appointment,
    reschedule_appointment,
    get_patient_appointments,
)

env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path, override=True)

live_messages = []
current_ai_buffer = ""


def clean_spoken_text(text: str) -> str:
    cleaned = re.sub(r"\b0([1-9]:\d{2})", r"\1", text)
    return cleaned


def get_live_transcript():
    items = list(live_messages)
    if current_ai_buffer.strip():
        items.append({"role": "AI Receptionist", "text": current_ai_buffer.strip()})
    return items


class UserTranscriptRecorder(FrameProcessor):
    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if hasattr(frame, "text") and frame.text:
            print(f"[STT DEBUG] {type(frame).__name__}: {frame.text}")

        if isinstance(frame, TranscriptionFrame) and frame.text.strip():
            print(f"[CALLER]: {frame.text.strip()}")
            live_messages.append({
                "role": "Caller",
                "text": frame.text.strip()
            })

        await self.push_frame(frame, direction)


class AssistantTranscriptRecorder(FrameProcessor):
    def __init__(self):
        super().__init__()
        self._audio_chunks = 0

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        global current_ai_buffer
        await super().process_frame(frame, direction)
        if isinstance(frame, TextFrame) and frame.text:
            frame.text = clean_spoken_text(frame.text)
            current_ai_buffer += frame.text
        elif isinstance(frame, LLMFullResponseEndFrame):
            if current_ai_buffer.strip():
                print(f"[AI RECEPTIONIST]: {current_ai_buffer.strip()}")
                live_messages.append({"role": "AI Receptionist", "text": current_ai_buffer.strip()})
            current_ai_buffer = ""
        elif isinstance(frame, TTSAudioRawFrame):
            self._audio_chunks += 1
            if self._audio_chunks == 1:
                print("[TTS AUDIO]: Sending first audio chunk to browser!")
        await self.push_frame(frame, direction)


async def handle_check_availability(params: FunctionCallParams):
    try:
        doctor = params.arguments.get("doctor_name", "").strip()
        print(f"[TOOL CALLED] check_doctor_availability: {doctor}")

        result = check_doctor_availability(doctor)
        print(f"[TOOL RESULT] {result}")

        await params.result_callback(str(result))

    except Exception as e:
        print(f"[TOOL ERROR] Availability: {e}")
        await params.result_callback(
            "Sorry, I could not check availability right now."
        )


async def handle_book_appointment(params: FunctionCallParams):
    try:
        phone = str(params.arguments.get("phone_number", "")).strip()
        doctor = str(params.arguments.get("doctor_name", "")).strip()
        slot = str(params.arguments.get("time_slot", "")).strip()

        print(
            f"[TOOL CALLED] book_appointment: "
            f"phone={phone}, doctor={doctor}, slot={slot}"
        )

        if not phone or not doctor or not slot:
            await params.result_callback(
                "Phone number, doctor name and time slot are required."
            )
            return

        result = book_appointment(phone, doctor, slot)
        print(f"[TOOL RESULT] {result}")

        await params.result_callback(str(result))

    except Exception as e:
        print(f"[TOOL ERROR] Booking: {e}")
        await params.result_callback(
            "Sorry, I could not book the appointment. Please try again."
        )


async def handle_cancel_appointment(params: FunctionCallParams):
    try:
        phone = str(params.arguments.get("phone_number", "")).strip()

        print(f"[TOOL CALLED] cancel_appointment: phone={phone}")

        if not phone:
            await params.result_callback(
                "Please provide the registered phone number."
            )
            return

        result = cancel_appointment(phone)
        print(f"[TOOL RESULT] {result}")

        await params.result_callback(str(result))

    except Exception as e:
        print(f"[TOOL ERROR] Cancellation: {e}")
        await params.result_callback(
            "Sorry, I could not cancel the appointment. Please try again."
        )


async def handle_reschedule_appointment(params: FunctionCallParams):
    try:
        phone = str(params.arguments.get("phone_number", "")).strip()
        current_doctor = str(params.arguments.get("current_doctor", "")).strip()
        current_time = str(params.arguments.get("current_time", "")).strip()
        new_date = str(params.arguments.get("new_date", "")).strip()
        new_time = str(params.arguments.get("new_time", "")).strip()
        doctor = str(params.arguments.get("doctor_name", "")).strip()

        print(
            f"[TOOL CALLED] reschedule_appointment: "
            f"phone={phone}, current_doctor={current_doctor}, current_time={current_time}, "
            f"new_date={new_date}, new_time={new_time}, doctor={doctor}"
        )

        if not phone or not new_time:
            await params.result_callback(
                "Registered phone number and preferred new time slot are required."
            )
            return

        result = reschedule_appointment(
            phone_number=phone,
            new_time=new_time,
            new_date=new_date or None,
            current_doctor=current_doctor or None,
            current_time=current_time or None,
            doctor_name=doctor or None,
        )
        print(f"[TOOL RESULT] {result}")

        await params.result_callback(str(result))

    except Exception as e:
        print(f"[TOOL ERROR] Rescheduling: {e}")
        await params.result_callback(
            "Sorry, I could not reschedule the appointment right now. Your existing booking is unchanged."
        )


async def handle_get_patient_appointments(params: FunctionCallParams):
    try:
        phone = str(params.arguments.get("phone_number", "")).strip()
        print(f"[TOOL CALLED] get_patient_appointments: phone={phone}")

        if not phone:
            await params.result_callback("Please provide the caller's 10-digit phone number.")
            return

        result = get_patient_appointments(phone)
        print(f"[TOOL RESULT] {result}")
        await params.result_callback(str(result))

    except Exception as e:
        print(f"[TOOL ERROR] Lookup: {e}")
        await params.result_callback("Sorry, I could not look up appointments right now.")


async def run_voice_bot(transport):
    global live_messages, current_ai_buffer
    live_messages = []
    current_ai_buffer = ""

    el_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    gem_key = (os.getenv("GEMINI_API_KEY") or "").strip()

    async with aiohttp.ClientSession() as session:
        stt = ElevenLabsRealtimeSTTService(
            api_key=el_key,
            commit_strategy=CommitStrategy.VAD,
        )

        llm = GoogleLLMService(
            api_key=gem_key,
            model="gemini-3.5-flash-lite",
        )

        llm.register_function("check_doctor_availability", handle_check_availability)
        llm.register_function("book_appointment", handle_book_appointment)
        llm.register_function("cancel_appointment", handle_cancel_appointment)
        llm.register_function("reschedule_appointment", handle_reschedule_appointment)
        llm.register_function("get_patient_appointments", handle_get_patient_appointments)

        tts = ElevenLabsHttpTTSService(
            api_key=el_key,
            voice_id=(os.getenv("ELEVENLABS_VOICE_ID") or "EXAVITQu4vr4xnSDxMaL").strip(),
            settings=ElevenLabsHttpTTSService.Settings(
                model="eleven_flash_v2_5"
            ),
            aiohttp_session=session,
        )

        tools = ToolsSchema(
            standard_tools=[
                FunctionSchema(
                    name="check_doctor_availability",
                    description="Check available slots for a specific doctor, specialty, or all doctors.",
                    properties={
                        "doctor_name": {
                            "type": "string",
                            "description": "Name or specialty of the doctor",
                        }
                    },
                    required=["doctor_name"],
                ),
                FunctionSchema(
                    name="book_appointment",
                    description="Book an appointment using caller's 10-digit phone number",
                    properties={
                        "phone_number": {
                            "type": "string",
                            "description": "Caller's 10-digit phone number",
                        },
                        "doctor_name": {
                            "type": "string",
                            "description": "Full name of the doctor",
                        },
                        "time_slot": {
                            "type": "string",
                            "description": "Time slot such as 10:00 AM",
                        },
                    },
                    required=["phone_number", "doctor_name", "time_slot"],
                ),
                FunctionSchema(
                    name="cancel_appointment",
                    description="Cancel an appointment using caller's 10-digit phone number",
                    properties={
                        "phone_number": {
                            "type": "string",
                            "description": "Caller's 10-digit phone number",
                        }
                    },
                    required=["phone_number"],
                ),
                FunctionSchema(
                  name="reschedule_appointment",
                  description="Reschedule an existing confirmed or rescheduled appointment to a new time/date after verifying slot availability.",
                  properties={
                   "phone_number": {
                      "type": "string",
                       "description": "Caller's 10-digit phone number to identify their existing appointment",
                    },
                    "current_doctor": {
                      "type": "string",
                       "description": "Existing doctor name if caller has multiple bookings",
                    },
                    "current_time": {
                      "type": "string",
                       "description": "Existing appointment time slot if caller has multiple bookings",
                    },
                    "new_date": {
                        "type": "string",
                        "description": "New requested date for the appointment",
                    },
                    "new_time": {
                     "type": "string",
                      "description": "New requested time slot such as 4:00 PM",
                    },
                    "doctor_name": {
                      "type": "string",
                       "description": "Optional new doctor name if the caller wants to switch doctors",
                    },
                },
                    required=["phone_number", "new_time"],
                 ),
                FunctionSchema(
                    name="get_patient_appointments",
                    description="Look up all past, cancelled, rescheduled, and active appointments for a caller using their 10-digit phone number.",
                    properties={
                        "phone_number": {
                            "type": "string",
                            "description": "Caller's 10-digit phone number",
                        }
                    },
                    required=["phone_number"],
                ),
            ]
        )

        system_prompt = """
You are a polite and professional clinic receptionist.

Your tasks are:
1. Check doctor availability.
2. Book appointments.
3. Cancel appointments.
4. Look up past/existing appointments and reschedule active appointments.

BOOKING RULES:
- First ask which doctor or specialty the caller wants.
- Check availability using check_doctor_availability.
- Tell the caller the available slots.
- Ask which slot they prefer.
- Ask for their 10-digit phone number.
- Repeat the phone number and ask for confirmation.
- Only after the caller confirms, call book_appointment.
- Never book without phone number confirmation.
- If booking succeeds, clearly confirm the doctor and time slot.
- If booking fails, explain the reason.

RESCHEDULING & HISTORY RULES:
- Whenever a caller asks about their past, previous, or existing appointments, OR wants to reschedule, FIRST ask for their 10-digit phone number.
- Repeat all 10 digits individually (using "zero" for 0) and confirm with the caller.
- Once confirmed, ALWAYS call get_patient_appointments first to fetch their complete appointment history (Confirmed, Rescheduled, and Cancelled records).
- Read out their appointments clearly (status, doctor name, and time slot — never mention any IDs).
- Ask which active appointment they want to reschedule and what new time slot (or doctor) they prefer.
- Check slot availability if needed, then call reschedule_appointment.
- Never cancel or modify an existing appointment if the requested new slot is unavailable.

CANCELLATION RULES:
- Ask for the registered 10-digit phone number.
- Confirm the number before cancelling.
- Use cancel_appointment.
- Report the actual result.

SPOKEN NUMBER & TIME PRONUNCIATION RULES (CRITICAL):
- NEVER pronounce or write the digit 0 as the letter "O" (oh).
- In phone numbers: whenever you repeat a phone number back to the caller, ALWAYS write and say the word "zero" for every 0 (for example: "nine, eight, zero, zero, one..."). Understand when a caller says "oh" or "O" in a phone number as digit 0.
- In time slots: NEVER include a leading zero when speaking or writing times to the caller. Say "6:30 PM" (six thirty PM), NOT "06:30 PM" or "O six thirty PM". Say "9:30 AM", NOT "09:30 AM". Say "4:00 PM" or "four PM", NOT "04:00 PM".
- Never skip, guess, or assume a missing digit in a phone number.
- Ask the caller to speak their phone number slowly, preferring individual digits.
- Understand expressions like double seven as 77 and triple three as 333.

IMPORTANT:
- Never claim an appointment is booked, cancelled, or rescheduled unless the tool succeeds.
- Never offer an already booked slot.
- Keep responses short and conversational.
- Speak in simple English.
- Do not use markdown or emojis.
"""

        context = LLMContext(
            messages=[{"role": "system", "content": system_prompt}],
            tools=tools,
        )
        context_aggregator = LLMContextAggregatorPair(
            context,
            user_params=LLMUserAggregatorParams(
                user_turn_strategies=UserTurnStrategies(
                    start=[
                        VADUserTurnStartStrategy(
                            enable_interruptions=True
                        ),
                        TranscriptionUserTurnStartStrategy(
                            enable_interruptions=True
                        ),
                    ],
                    stop=[
                        SpeechTimeoutUserTurnStopStrategy(
                            user_speech_timeout=0.8,
                            wait_for_transcript=True
                        )
                    ],
                )
            ),
        )

        pipeline = Pipeline(
            [
                transport.input(),
                stt,
                UserTranscriptRecorder(),
                context_aggregator.user(),
                llm,
                AssistantTranscriptRecorder(),
                tts,
                transport.output(),
                context_aggregator.assistant(),
            ]
        )

        task = PipelineTask(
            pipeline,
            params=PipelineParams(allow_interruptions=True),
        )

        @transport.event_handler("on_client_connected")
        async def on_client_connected(transport, client):
            await task.queue_frames([LLMRunFrame()])

        @transport.event_handler("on_client_disconnected")
        async def on_client_disconnected(transport, client):
            await task.cancel()

        runner = PipelineRunner(handle_sigint=False)
        await runner.run(task)