# Fieldnote Clinic — AI Voice Receptionist & Appointment Desk

A real-time, voice-enabled clinic receptionist and live appointment management dashboard built with **Pipecat**, **Google Gemini**, **ElevenLabs**, **FastAPI**, and **React**. Patients can call the virtual reception desk from the browser to check doctor availability, book appointments, look up booking history, reschedule slots, or cancel appointments via natural voice conversation—while the operations register updates live.

---

## Features

- **Real-Time Browser Voice Calls (WebRTC):** Low-latency, full-duplex audio streaming with interruption handling and live audio waveform visualization.
- **Natural Conversational Booking:**
  - Check doctor availability by doctor name, specialty, or across all doctors.
  - Book appointments with 10-digit phone number verification.
  - Look up past and active appointments by phone number.
  - Reschedule existing appointments to new available slots without losing active bookings if a requested slot is taken.
  - Cancel active appointments and automatically release slots back to the doctor's schedule.
- **Digit & Time Pronunciation Normalization:** Enforces clear pronunciation of `0` as `"zero"` in phone numbers and strips leading zeros in timestamps (e.g., `6:30 PM` instead of `06:30 PM`) for natural Text-to-Speech output.
- **Live Operations Dashboard:**
  - Real-time synced **Appointments Register** with status filters (`All`, `Confirmed`, `Rescheduled`, `Cancelled`) and phone number search.
  - **Doctors & Slots** availability rail showing open consultation slots.
  - Side-docked non-blocking call pop-up with live transcript bubbles and processing indicators.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, WebRTC (`RTCPeerConnection`), Web Audio API, CSS3 |
| **Backend** | Python 3.12, FastAPI, Uvicorn, Pipecat AI |
| **Speech-to-Text (STT)** | ElevenLabs Realtime STT (`CommitStrategy.VAD`) |
| **LLM & Function Calling** | Google Gemini (`gemini-3.5-flash-lite`) |
| **Text-to-Speech (TTS)** | ElevenLabs HTTP TTS (`eleven_flash_v2_5`) |
| **Storage** | JSON-based persistent clinic schedule (`clinic_data.json`) |

---

## Project Structure

```text
├── backend/
│   ├── bot.py              # Pipecat voice pipeline, Gemini tools & pronunciation rules
│   ├── database.py         # Doctor availability, booking, rescheduling & cancellation logic
│   ├── server.py           # FastAPI endpoints & WebRTC signaling (/api/offer, /api/data, /api/transcript)
│   └── .env                # API keys (ignored in Git)
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Live clinic register, doctor rail & WebRTC call pop-up
│   │   └── App.css         # Editorial desk layout & call widget styling
│   └── package.json
└── README.md