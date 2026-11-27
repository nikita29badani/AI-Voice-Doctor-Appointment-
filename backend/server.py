import asyncio
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.connection import SmallWebRTCConnection
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport

from database import load_data
from bot import run_voice_bot, get_live_transcript

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

webrtc_connections = {}


@app.get("/api/data")
def get_dashboard_data():
    return load_data()


@app.get("/api/transcript")
def get_transcript():
    return {"transcript": get_live_transcript()}


@app.post("/api/offer")
async def offer(request: Request):
    body = await request.json()
    pc_id = body.get("pc_id")

    if pc_id and pc_id in webrtc_connections:
        connection = webrtc_connections[pc_id]
        await connection.renegotiate(
            sdp=body["sdp"],
            type=body["type"],
            restart_pc=body.get("restart_pc", False),
        )
    else:
        connection = SmallWebRTCConnection()
        await connection.initialize(sdp=body["sdp"], type=body["type"])

        @connection.event_handler("closed")
        async def handle_closed(webrtc_connection: SmallWebRTCConnection):
            webrtc_connections.pop(webrtc_connection.pc_id, None)

        transport = SmallWebRTCTransport(
            webrtc_connection=connection,
            params=TransportParams(
                audio_in_enabled=True,
                audio_out_enabled=True,
                vad_analyzer=SileroVADAnalyzer(),
            ),
        )

        asyncio.create_task(run_voice_bot(transport))

    answer = connection.get_answer()
    webrtc_connections[answer["pc_id"]] = connection
    return JSONResponse(answer)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)