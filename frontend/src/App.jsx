import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const API_BASE = "http://localhost:8000";

function formatPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length === 10
    ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
    : phone || "—";
}

function formatDuration(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  return `${minutes}:${secs}`;
}

function playStartChime() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.12);
    oscillator.onended = () => context.close().catch(() => {});
  } catch (error) {
  }
}

function formatDisplayTime(value) {
  if (!value) return "—";

  return String(value).replace(
    /\b0?(\d{1,2})[:.](\d{2})\s*(am|pm)\b/i,
    (_, hour, minute, meridiem) =>
      `${Number(hour)}:${minute} ${meridiem.toUpperCase()}`
  );
}

function getAppointmentKey(appointment) {
  return [
    appointment.phone_number,
    appointment.doctor_name,
    appointment.time_slot,
    appointment.status,
  ].join("|");
}

function Icon({ name, size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  const paths = {
    phone: (
      <path d="M7.2 3.8 10 7.5 8.2 9.3c1.1 2.2 2.9 4 5.1 5.1l1.8-1.8 3.7 2.8-.8 3.2c-.2.8-1 1.3-1.8 1.2C9.6 18.8 5.2 14.4 4.2 7.8c-.1-.8.4-1.6 1.2-1.8z" />
    ),
    mic: (
      <>
        <rect x="9" y="2.5" width="6" height="12" rx="3" />
        <path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3M8.5 21h7" />
      </>
    ),
    micOff: (
      <>
        <path d="m3 3 18 18M9 9v2.5a3 3 0 0 0 5.1 2.1M15 9V5.5a3 3 0 0 0-5.8-1M5.5 10.5v1a6.5 6.5 0 0 0 11.1 4.6M18.5 10.5v1M12 18v3M8.5 21h7" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    minus: <path d="M5 12h14" />,
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="1.5" />
        <path d="M7 3v4M17 3v4M3 10h18" />
      </>
    ),
  };

  return <svg {...common}>{paths[name]}</svg>;
}

export default function App() {
  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [transcript, setTranscript] = useState([]);
  const [interimText, setInterimText] = useState("");

  const [isPopupOpen, setIsPopupOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [callStatus, setCallStatus] = useState("Idle");
  const [aiAudioState, setAiAudioState] = useState("Waiting");
  const [pipelineState, setPipelineState] = useState("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [micVolume, setMicVolume] = useState(0);

  const [statusFilter, setStatusFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [newAppointmentKey, setNewAppointmentKey] = useState("");
  const [selectedDoctorId, setSelectedDoctorId] = useState("");

  const peerConnectionRef = useRef(null);
  const audioRef = useRef(null);
  const localStreamRef = useRef(null);
  const transcriptBoxRef = useRef(null);

  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationFrameRef = useRef(null);
  const previousAppointmentKeysRef = useRef(new Set());

  const isLive = callStatus === "Live Call";
  const isConnecting = callStatus === "Connecting...";
  const isSpeaking = aiAudioState === "Speaking";

  const confirmedCount = useMemo(
    () =>
      appointments.filter(
        (appointment) =>
          appointment.status === "Confirmed" ||
          appointment.status === "Rescheduled"
      ).length,
    [appointments]
  );

  const filteredAppointments = useMemo(() => {
    return [...appointments].reverse().filter((appointment) => {
      const matchesStatus =
        statusFilter === "All" || appointment.status === statusFilter;

      const matchesPhone = String(
        appointment.phone_number || ""
      ).includes(searchQuery.trim());

      return matchesStatus && matchesPhone;
    });
  }, [appointments, statusFilter, searchQuery]);

  const stateLabel = {
    connecting: "CONNECTING AUDIO LINE...",
    listening: isMuted ? "MIC MUTED" : "MIC OPEN — SPEAK NOW",
    processing: "CHECKING SCHEDULE...",
    speaking: "RECEPTIONIST SPEAKING",
    muted: "MIC MUTED",
    idle: callStatus === "Ended" ? "CALL ENDED" : "VOICE ENGINE STANDBY",
  }[pipelineState];

  // Call timer
  useEffect(() => {
    if (!isLive) return undefined;

    const timer = window.setInterval(() => {
      setCallSeconds((seconds) => seconds + 1);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isLive]);
  useEffect(() => {
    let active = true;

    const fetchClinicData = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/data`);
        if (!response.ok) return;

        const data = await response.json();
        if (!active) return;

        const nextAppointments = data.appointments || [];
        const nextKeys = new Set(nextAppointments.map(getAppointmentKey));
        const previousKeys = previousAppointmentKeysRef.current;
        const addedAppointment = nextAppointments.find((appointment) => {
          const key = getAppointmentKey(appointment);
          return (
            !previousKeys.has(key) &&
            (appointment.status === "Confirmed" ||
              appointment.status === "Rescheduled")
          );
        });

        if (addedAppointment && previousKeys.size > 0) {
          const addedKey = getAppointmentKey(addedAppointment);
          setNewAppointmentKey(addedKey);

          window.setTimeout(() => {
            setNewAppointmentKey((current) =>
              current === addedKey ? "" : current
            );
          }, 4000);
        }

        previousAppointmentKeysRef.current = nextKeys;
        setDoctors(data.doctors || []);
        setAppointments(nextAppointments);
      } catch (error) {
        console.error("Backend not reachable:", error);
      }
    };

    fetchClinicData();
    const interval = window.setInterval(fetchClinicData, 2000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  
  useEffect(() => {
    if (!isLive) return undefined;

    let active = true;

    const fetchTranscript = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/transcript`);
        if (!response.ok) return;

        const data = await response.json();
        if (!active) return;

        const messages = data.transcript || [];
        const nextInterimText =
          data.interim_text || data.interim_transcript || "";

        setTranscript(messages);
        setInterimText(nextInterimText);

        const lastMessage = messages[messages.length - 1];
        const lastRole = String(lastMessage?.role || "").toLowerCase();
        const isCallerTurn =
          Boolean(nextInterimText) ||
          lastRole === "caller" ||
          lastRole === "user";

        if (isSpeaking) {
          setPipelineState("speaking");
        } else if (isCallerTurn) {
          setPipelineState("processing");
        } else if (
          lastRole.includes("receptionist") ||
          lastRole === "assistant"
        ) {
          setPipelineState(isMuted ? "muted" : "listening");
        }
      } catch (error) {
        console.error("Transcript fetch error:", error);
      }
    };

    fetchTranscript();
    const interval = window.setInterval(fetchTranscript, 500);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [isLive, isSpeaking, isMuted]);
  useEffect(() => {
    if (isSpeaking) {
      setPipelineState("speaking");
    } else if (isLive && !isMuted && pipelineState === "speaking") {
      setPipelineState("listening");
    }
  }, [isSpeaking, isLive, isMuted, pipelineState]);

  useEffect(() => {
    if (transcriptBoxRef.current) {
      transcriptBoxRef.current.scrollTop =
        transcriptBoxRef.current.scrollHeight;
    }
  }, [transcript, interimText, pipelineState, isMinimized]);

  const stopMicAnalyser = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    analyserRef.current = null;
    setMicVolume(0);
  };

  const startMicAnalyser = (stream) => {
    try {
      stopMicAnalyser();

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) return;

      const audioContext = new AudioContextClass();
      const analyser = audioContext.createAnalyser();

      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateVolume = () => {
        if (!analyserRef.current) return;

        analyser.getByteTimeDomainData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          const normalized = (dataArray[i] - 128) / 128;
          sum += normalized * normalized;
        }

        const rms = Math.sqrt(sum / dataArray.length);
        const volume = Math.min(1, rms * 5.5);

        setMicVolume(volume);
        animationFrameRef.current = requestAnimationFrame(updateVolume);
      };

      updateVolume();
    } catch (error) {
      console.error("Microphone analyser error:", error);
    }
  };

  const cleanupWebRTC = () => {
    stopMicAnalyser();

    localStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    localStreamRef.current = null;

    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.srcObject = null;
    }
  };

  const startCall = async () => {
    try {
      setIsPopupOpen(true);
      setIsMinimized(false);
      setCallStatus("Connecting...");
      setPipelineState("connecting");
      setAiAudioState("Waiting");
      setTranscript([]);
      setInterimText("");
      setCallSeconds(0);
      setIsMuted(false);
      setMicVolume(0);
      playStartChime();

      const peerConnection = new RTCPeerConnection();
      peerConnectionRef.current = peerConnection;

      peerConnection.createDataChannel("rtvi");

      peerConnection.onconnectionstatechange = () => {
        if (peerConnection.connectionState === "connected") {
          setCallStatus("Live Call");
          setPipelineState("processing");
        } else if (
          peerConnection.connectionState === "failed" ||
          peerConnection.connectionState === "disconnected"
        ) {
          setPipelineState("idle");
        }
      };

      peerConnection.ontrack = async (event) => {
        if (event.track.kind !== "audio") return;

        const remoteStream =
          event.streams?.[0] || new MediaStream([event.track]);

        if (audioRef.current) {
          audioRef.current.srcObject = remoteStream;
          audioRef.current.muted = false;
          audioRef.current.volume = 1;

          try {
            await audioRef.current.play();
          } catch (error) {
            console.error("Audio playback error:", error);
          }
        }
      };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      localStreamRef.current = stream;
      startMicAnalyser(stream);

      stream.getTracks().forEach((track) => {
        peerConnection.addTransceiver(track, {
          direction: "sendrecv",
        });
      });

      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      await new Promise((resolve) => {
        if (peerConnection.iceGatheringState === "complete") {
          resolve();
          return;
        }

        const timeout = window.setTimeout(resolve, 2000);

        peerConnection.onicegatheringstatechange = () => {
          if (peerConnection.iceGatheringState === "complete") {
            window.clearTimeout(timeout);
            resolve();
          }
        };
      });

      const response = await fetch(`${API_BASE}/api/offer`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sdp: peerConnection.localDescription.sdp,
          type: peerConnection.localDescription.type,
        }),
      });

      if (!response.ok) {
        throw new Error("Voice server connection failed");
      }

      const answer = await response.json();

      await peerConnection.setRemoteDescription(
        new RTCSessionDescription(answer)
      );
    } catch (error) {
      console.error("Failed to start call:", error);

      window.alert(
        "Could not start call. Check microphone permissions and backend."
      );

      cleanupWebRTC();
      setCallStatus("Idle");
      setPipelineState("idle");
    }
  };

  const endCall = () => {
    cleanupWebRTC();

    setCallStatus("Ended");
    setPipelineState("idle");
    setAiAudioState("Waiting");
    setInterimText("");
    setIsMuted(false);
  };

  const closePopup = () => {
    if (isLive || isConnecting) {
      cleanupWebRTC();
    }

    setCallStatus("Idle");
    setPipelineState("idle");
    setAiAudioState("Waiting");
    setIsPopupOpen(false);
    setIsMinimized(false);
    setIsMuted(false);
  };

  const toggleMute = () => {
    const audioTrack = localStreamRef.current?.getAudioTracks()?.[0];
    if (!audioTrack) return;

    audioTrack.enabled = !audioTrack.enabled;
    const muted = !audioTrack.enabled;

    setIsMuted(muted);
    setPipelineState(muted ? "muted" : "listening");

    if (muted) {
      setMicVolume(0);
    }
  };

  const handleStartOrReturnCall = () => {
    if (isLive || isConnecting) {
      setIsPopupOpen(true);
      setIsMinimized(false);
    } else {
      startCall();
    }
  };

  const ringStyle = {
    "--mic-volume": micVolume,
    borderColor: `rgba(71, 103, 68, ${0.25 + micVolume * 0.7})`,
    boxShadow: `0 0 0 ${4 + micVolume * 13}px rgba(71, 103, 68, ${
      0.035 + micVolume * 0.12
    })`,
  };

  return (
    <main className="desk-shell">
      <audio
        ref={audioRef}
        autoPlay
        playsInline
        onPlaying={() => setAiAudioState("Speaking")}
        onPause={() => setAiAudioState("Waiting")}
        onEnded={() => setAiAudioState("Waiting")}
      />

      <header className="desk-topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <span>+</span>
            <i />
          </div>

          <div className="brand-copy">
            <h1>
              FIELDNOTE <span>CLINIC</span>
            </h1>
            <p>RECEPTION / OPERATIONS DESK</p>
          </div>
        </div>

        <div className="topbar-right">
          <div className="desk-meta">
            <span className="desk-meta-label">TODAY&apos;S REGISTER</span>
            <strong>
              {doctors.length} DOCTORS <i /> {confirmedCount} ACTIVE
            </strong>
          </div>
        </div>
      </header>

      <section className="intro-row">
        <div>
          <p className="eyebrow">
            CLINIC OPERATIONS <span>/</span> LIVE DESK
          </p>
          <h2>
            Appointments, <em>in order.</em>
          </h2>
          <p className="intro-copy">
            A live view of the schedule and the conversations that keep it moving.
          </p>
        </div>

        <div className="date-stamp">
          <Icon name="calendar" size={16} />
          <span>LIVE REGISTER</span>
          <b>{appointments.length} RECORDS</b>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="sidebar-section appointments-section register-workspace">
          <div className="sidebar-heading">
            <div>
              <p className="eyebrow">THE REGISTER</p>
              <h3>Appointments</h3>
            </div>
            <span className="sidebar-count">{appointments.length}</span>
          </div>

          <div className="appointment-controls">
            <div className="filter-pills">
              {["All", "Confirmed", "Rescheduled", "Cancelled"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`filter-pill ${
                    statusFilter === tab ? "active" : ""
                  }`}
                  onClick={() => setStatusFilter(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            <label className="search-wrap">
              <Icon name="search" size={15} />
              <input
                type="text"
                className="phone-search"
                placeholder="Search phone number"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </label>
          </div>

          <div className="appointment-list">
            {filteredAppointments.length === 0 ? (
              <div className="sidebar-empty">
                <strong>No appointments in this view.</strong>
                <span>
                  Click the phone button in the bottom-right corner to book or
                  reschedule by voice.
                </span>
              </div>
            ) : (
              filteredAppointments.map((appointment, index) => {
                const appointmentKey = getAppointmentKey(appointment);

                return (
                  <article
                    className={`appointment-row ${
                      appointmentKey === newAppointmentKey
                        ? "appointment-new"
                        : ""
                    }`}
                    key={`${appointmentKey}-${index}`}
                  >
                    <div className="appointment-main">
                      <strong>{appointment.doctor_name || "Doctor"}</strong>
                      <span>{formatPhone(appointment.phone_number)}</span>
                      <small>{formatDisplayTime(appointment.time_slot)}</small>
                    </div>

                    <span
                      className={`status-pill ${
                        appointment.status === "Confirmed"
                          ? "confirmed"
                          : appointment.status === "Rescheduled"
                          ? "rescheduled"
                          : "cancelled"
                      }`}
                    >
                      {appointment.status}
                    </span>
                  </article>
                );
              })
            )}
          </div>

          <div className="sidebar-foot">
            <span>{confirmedCount} ACTIVE</span>
            <span>LIVE SYNC</span>
          </div>
        </section>

        <aside className="right-sidebar doctor-rail">
          <section className="sidebar-section doctors-section">
            <div className="sidebar-heading">
              <div>
                <p className="eyebrow">THE TEAM</p>
                <h3>Doctors &amp; slots</h3>
              </div>
              <span className="sidebar-count">{doctors.length}</span>
            </div>

            <div className="doctor-list">
              {doctors.length === 0 ? (
                <div className="sidebar-empty">
                  Doctor details will appear here when clinic data loads.
                </div>
              ) : (
                doctors.map((doctor) => {
                  const freeSlots = Object.entries(doctor.slots || {}).filter(
                    ([, isFree]) => isFree
                  );
                  const initial = String(doctor.name || "D")
                    .replace(/^Dr\.?\s*/i, "")
                    .charAt(0);
                  const doctorId = doctor.id || doctor.name;

                  return (
                    <button
                      type="button"
                      className={`doctor-row ${
                        selectedDoctorId === doctorId ? "selected" : ""
                      }`}
                      key={doctorId}
                      onClick={() => setSelectedDoctorId(doctorId)}
                      aria-pressed={selectedDoctorId === doctorId}
                      title={`Select ${doctor.name || "doctor"}`}
                    >
                      <span className="doctor-initial">{initial}</span>
                      <span className="doctor-info">
                        <strong>{doctor.name}</strong>
                        <span>{doctor.specialty || "General consultation"}</span>
                        <span className="doctor-slot-list">
                          {freeSlots.length > 0 ? (
                            <>
                              {freeSlots.slice(0, 3).map(([time]) => (
                                <span className="slot-chip" key={time}>
                                  {formatDisplayTime(time)}
                                </span>
                              ))}
                              {freeSlots.length > 3 && (
                                <span className="more-slots">
                                  +{freeSlots.length - 3}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="no-slots">NO OPEN SLOTS</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </aside>
      </div>
      {!isPopupOpen && (
        <button
          type="button"
          className={`fab-call-launcher ${isLive ? "in-call" : ""}`}
          onClick={handleStartOrReturnCall}
          title={
            isLive
              ? `Return to active call (${formatDuration(callSeconds)})`
              : "Call Clinic Reception"
          }
          aria-label={
            isLive ? "Return to active call" : "Call Clinic Reception"
          }
        >
          <span className={`fab-pulse ${isLive ? "live" : ""}`} />
          <Icon name="phone" size={24} />
        </button>
      )}

      {/* Side-Docked Non-Blocking Voice Call Pop-up */}
      {isPopupOpen && (
        <aside
          className={`call-popup ${isMinimized ? "minimized" : ""}`}
          aria-label="Voice call window"
        >
          <div
            className={`voice-signal-line ${isLive ? "connected" : ""}`}
          />

          <div
            className="popup-header"
            onClick={() => {
              if (isMinimized) setIsMinimized(false);
            }}
          >
            <div className="popup-title">
              <div className="popup-brand-mark">F</div>
              <div>
                <strong>Fieldnote Reception</strong>
                <span>
                  VOICE DESK <i />{" "}
                  {isLive ? "CONNECTED" : callStatus.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="popup-window-btns">
              <button
                type="button"
                title={isMinimized ? "Expand" : "Minimize"}
                onClick={(event) => {
                  event.stopPropagation();
                  setIsMinimized((value) => !value);
                }}
              >
                <Icon name="minus" size={16} />
              </button>

              <button
                type="button"
                title="Close call window"
                onClick={(event) => {
                  event.stopPropagation();
                  closePopup();
                }}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          </div>

          {!isMinimized && (
            <>
              <div className="call-identity">
                <div className="call-person">
                  <h3>Clinic Reception</h3>
                  <p>
                    {isLive
                      ? "Your call is connected"
                      : isConnecting
                      ? "Establishing audio connection..."
                      : callStatus === "Ended"
                      ? "Call disconnected"
                      : "Ready when you are"}
                  </p>
                </div>

                <div className="call-clock">
                  <span
                    className={`live-indicator ${isLive ? "active" : ""}`}
                  />
                  <strong>{formatDuration(callSeconds)}</strong>
                  <small>{isLive ? "LIVE" : "CALL TIME"}</small>
                </div>
              </div>

              <div className="visualizer-area">
                <div
                  className={`voice-visualizer ${isLive ? "active" : ""} ${
                    isSpeaking ? "ai-speaking" : ""
                  }`}
                  style={ringStyle}
                >
                  <div className="visualizer-inner-ring" />

                  <div className="visualizer-core">
                    <Icon name={isMuted ? "micOff" : "mic"} size={35} />
                  </div>
                </div>

                <div className="visualizer-waveform" aria-hidden="true">
                  {Array.from({ length: 31 }, (_, index) => (
                    <i
                      key={index}
                      style={{
                        "--wave-height": `${5 + ((index * 11) % 19)}px`,
                        "--wave-delay": `${(index % 8) * 0.07}s`,
                      }}
                    />
                  ))}
                </div>

                <span className={`visualizer-caption ${pipelineState}`}>
                  {stateLabel}
                </span>
              </div>

              <div className={`turn-strip ${pipelineState}`}>
                <span className="turn-dot" />
                <span>{stateLabel}</span>

                {pipelineState === "processing" && (
                  <div
                    className="typing-indicator status-typing"
                    aria-label="Receptionist is processing"
                  >
                    <span />
                    <span />
                    <span />
                  </div>
                )}
              </div>

              <div className="telemetry-box">
                <div className="telemetry-heading">
                  <span>VOICE ENGINE</span>
                  <span>REAL-TIME LINK STATUS</span>
                </div>

                <div className="telemetry-row">
                  <span>
                    UPLINK <small>(CALLER MIC)</small>
                  </span>
                  <b className={isLive && !isMuted ? "telemetry-active" : ""}>
                    {isLive && !isMuted
                      ? "ACTIVE // 16kHz"
                      : isMuted
                      ? "MUTED"
                      : "STANDBY"}
                  </b>
                </div>

                <div className="telemetry-row">
                  <span>
                    DOWNLINK <small>(AI DESK)</small>
                  </span>
                  <b className={isLive ? "telemetry-active" : ""}>
                    {isLive ? "CONNECTED // STREAMING" : "WAITING"}
                  </b>
                </div>
              </div>

              <div className="popup-transcript" ref={transcriptBoxRef}>
                {transcript.length === 0 && !interimText && pipelineState !== "processing" ? (
                  <div className="popup-hints">
                    <span className="transcript-label">YOU CAN ASK</span>
                    <p>“Which doctors are available today?”</p>
                    <p>“Book an appointment for 6:30 PM.”</p>
                    <p>“Reschedule my existing appointment.”</p>
                  </div>
                ) : (
                  transcript.map((item, index) => {
                    const role = String(item.role || "").toLowerCase();
                    const isCaller = role === "caller" || role === "user";

                    return (
                      <div
                        key={`${index}-${item.role}`}
                        className={`chat-bubble ${
                          isCaller ? "caller" : "receptionist"
                        }`}
                      >
                        <small>{isCaller ? "YOU" : "RECEPTION"}</small>
                        <p>{item.text}</p>
                      </div>
                    );
                  })
                )}

                {interimText && (
                  <div className="chat-bubble caller interim">
                    <small>YOU · LISTENING</small>
                    <p>{interimText}</p>
                  </div>
                )}

                {pipelineState === "processing" && (
                  <div
                    className="chat-bubble receptionist typing-bubble"
                    aria-label="Receptionist is processing"
                  >
                    <small>RECEPTION</small>
                    <div className="typing-indicator">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}
              </div>

              <div className="popup-footer">
                {isLive || isConnecting ? (
                  <>
                    <button
                      type="button"
                      className={`icon-control mute-btn ${
                        isMuted ? "muted" : ""
                      }`}
                      onClick={toggleMute}
                      disabled={!isLive}
                      title={
                        isMuted ? "Unmute microphone" : "Mute microphone"
                      }
                      aria-label={
                        isMuted ? "Unmute microphone" : "Mute microphone"
                      }
                    >
                      <Icon name={isMuted ? "micOff" : "mic"} size={20} />
                    </button>

                    <button
                      type="button"
                      className="icon-control hangup-btn"
                      onClick={endCall}
                      title="End call"
                      aria-label="End call"
                    >
                      <Icon name="phone" size={20} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="recall-btn"
                    onClick={startCall}
                  >
                    <Icon name="phone" size={17} />
                    <span>Call again</span>
                  </button>
                )}
              </div>
            </>
          )}
        </aside>
      )}
    </main>
  );
}