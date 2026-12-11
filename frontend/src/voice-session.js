
const REPLY_SAMPLE_RATE = 24000;
const MIC_SAMPLE_RATE = 16000;
const MIC_SPEECH_LEVEL = 0.02;
const MIC_GATE_LEVEL = 0.02;
const MIC_GATE_SPEAKING_LEVEL = 0.04;
const MIC_GATE_HOLD_MS = 300;
const MIC_GATE_PREROLL_MS = 200;
const MIN_SPEECH_MS = 120;
const SPEECH_PAUSE_MS = 600;
const WAITING_TIMEOUT_MS = 15000;
const MAX_BUFFERED_BYTES = 256 * 1024;
const WORKLET_URL = `${import.meta.env.BASE_URL}mic-pcm.js`;

export function createVoiceSession({
  mascotId,
  mascotName,
  onStatus,
  onCitations,
  onTranscript,
  onChatMessage,
  onEnd,
}) {
  const sources = new Set();

  let context;
  let microphone;
  let capture;
  let analyser;
  let samples;
  let socket;
  let setupTimer;
  let waitingTimer;

  let speechMs = 0;
  let quietMs = 0;
  let nextStart = 0;


  let gateHoldMs = 0;
  let gateBufferMs = 0;
  const gateBuffer = [];


  let ready = false;
  let turnDone = false;
  let stopped = false;
  let replyStarted = false;
  let transcript = "";

  function beginReply() {
    if (replyStarted) return;

    replyStarted = true;
    onTranscript("");
  }

  function resetWaiting() {
    clearTimeout(waitingTimer);
    waitingTimer = undefined;
    speechMs = 0;
    quietMs = 0;
  }

  function microphoneVolume(pcm) {
  if (!pcm.byteLength) return 0;

  const bytes = new DataView(pcm);
  const sampleCount = pcm.byteLength / 2;

  let squared = 0;

  for (let offset = 0; offset < pcm.byteLength; offset += 2) {
    const sample = bytes.getInt16(offset, true) / 32768;
    squared += sample * sample;
  }

  return Math.sqrt(squared / sampleCount);
}

function sendMicrophoneAudio(pcm) {
  if (!pcm.byteLength) return;

  const durationMs =
    (pcm.byteLength / 2) * 1000 / MIC_SAMPLE_RATE;

  const threshold = sources.size
    ? MIC_GATE_SPEAKING_LEVEL
    : MIC_GATE_LEVEL;

  const volume = microphoneVolume(pcm);

  if (volume >= threshold) {
    gateHoldMs = MIC_GATE_HOLD_MS;
  } else {
    gateHoldMs = Math.max(0, gateHoldMs - durationMs);
  }

  gateBuffer.push({
    pcm,
    durationMs,
    audible: gateHoldMs > 0,
  });

  gateBufferMs += durationMs;

  if (gateHoldMs > 0) {
    for (const frame of gateBuffer) {
      frame.audible = true;
    }
  }

  while (gateBufferMs > MIC_GATE_PREROLL_MS) {
    const frame = gateBuffer.shift();

    gateBufferMs -= frame.durationMs;

    const output = frame.audible
      ? frame.pcm
      : new ArrayBuffer(frame.pcm.byteLength);

    socket.send(output);
    observeMicPause(output);
  }
}

  function observeMicPause(pcm) {
    if (sources.size || !pcm.byteLength) return;

    const bytes = new DataView(pcm);
    const sampleCount = pcm.byteLength / 2;
    const durationMs = sampleCount * 1000 / MIC_SAMPLE_RATE;

    let squared = 0;

    for (let offset = 0; offset < pcm.byteLength; offset += 2) {
      const sample = bytes.getInt16(offset, true) / 32768;
      squared += sample * sample;
    }

    if (squared >= sampleCount * MIC_SPEECH_LEVEL ** 2) {
      quietMs = 0;
      speechMs += durationMs;

      if (
        waitingTimer !== undefined &&
        speechMs >= MIN_SPEECH_MS
      ) {
        resetWaiting();
        speechMs = durationMs;
        onStatus("Listening…", "listening");
      }

      return;
    }

    if (!speechMs) return;

    quietMs += durationMs;

    if (quietMs < SPEECH_PAUSE_MS) return;

    if (
      speechMs >= MIN_SPEECH_MS &&
      waitingTimer === undefined
    ) {
      onStatus("Waiting for Gemini…", "waiting");

      waitingTimer = setTimeout(() => {
        resetWaiting();
        onStatus("Listening…", "listening");
      }, WAITING_TIMEOUT_MS);
    }

    speechMs = 0;
    quietMs = 0;
  }

  function clearPlayback() {
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }

    sources.clear();
    nextStart = 0;
  }

  function stop(
    notify = true,
    message = "Conversation ended",
    state = "idle"
  ) {
    if (stopped) return;

    stopped = true;

    clearTimeout(setupTimer);
    resetWaiting();
    clearPlayback();
    gateBuffer.length = 0;
    gateBufferMs = 0;
    gateHoldMs = 0;

    microphone?.getTracks().forEach((track) => track.stop());

    if (capture) {
      capture.port.onmessage = null;
      capture.port.close();
    }

    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.close();
    }

    if (context) {
      void context.close().catch(console.error);
    }

    transcript = "";

    if (notify) {
      onStatus(message, state);
      onEnd();
    }
  }

  function playReply(pcm) {
    if (pcm.byteLength === 0 || pcm.byteLength % 2 !== 0) {
      throw new Error(
        "The server returned an incomplete audio chunk."
      );
    }

    resetWaiting();
    beginReply();

    const bytes = new DataView(pcm);

    const buffer = context.createBuffer(
      1,
      pcm.byteLength / 2,
      REPLY_SAMPLE_RATE
    );

    const channel = buffer.getChannelData(0);

    for (let i = 0; i < channel.length; i++) {
      channel[i] = bytes.getInt16(i * 2, true) / 32768;
    }

    const source = context.createBufferSource();

    source.buffer = buffer;
    source.connect(analyser);

    source.onended = () => {
      sources.delete(source);
      source.disconnect();

      if (!stopped && turnDone && sources.size === 0) {
        onStatus("Listening…", "listening");
      }
    };

    const now = context.currentTime;
    const startAt = nextStart > now ? nextStart : now + 0.035;

    source.start(startAt);

    nextStart = startAt + buffer.duration;

    sources.add(source);
    turnDone = false;

    onStatus(`${mascotName} is speaking`, "speaking");
  }

  function handleTranscription(message) {
    const { role, text, finished } = message;

    if (role !== "user" && role !== "assistant") return;

    const fragment = typeof text === "string" ? text : "";

    onChatMessage({
      role,
      text: fragment,
      finished: finished === true,
    });

    if (role === "assistant" && fragment.length > 0) {
      beginReply();

      transcript += fragment;

      onTranscript(transcript.trimStart());
    }
  }

  function finishChatMessage(role) {
    onChatMessage({
      role,
      text: "",
      finished: true,
    });
  }

  function connect() {
    const url = new URL("/api/v1/live", window.location.href);
    url.searchParams.set("mascot", mascotId);

    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

    socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";

    setupTimer = setTimeout(() => {
      stop(
        true,
        "Voice connection timed out. Try again.",
        "error"
      );
    }, 18000);

    socket.onmessage = ({ data }) => {
      if (stopped) return;

      try {
        if (data instanceof ArrayBuffer) {
          playReply(data);
          return;
        }

        const message = JSON.parse(data);

        switch (message.type) {
          case "ready":
            clearTimeout(setupTimer);

            ready = true;

            microphone.getAudioTracks().forEach((track) => {
              track.enabled = true;
            });

            onStatus("Listening…", "listening");
            break;

          case "transcription":
            handleTranscription(message);
            break;

          case "interrupted":
            resetWaiting();
            clearPlayback();

            finishChatMessage("assistant");

            replyStarted = false;
            transcript = "";

            onTranscript("");
            onStatus("Listening…", "listening");
            break;

          case "done":
            resetWaiting();

            finishChatMessage("user");
            finishChatMessage("assistant");

            replyStarted = false;
            transcript = "";

            onCitations(
              Array.isArray(message.citations)
                ? message.citations
                : []
            );

            turnDone = true;

            if (!sources.size) {
              onStatus("Listening…", "listening");
            }

            break;

          case "error":
            stop(
              true,
              message.message || "The voice connection failed.",
              "error"
            );
            break;
        }
      } catch (error) {
        stop(true, error.message, "error");
      }
    };

    socket.onerror = socket.onclose = () => {
      stop(
        true,
        "Voice disconnected. Check that FastAPI is running and that the frontend points to its port.",
        "error"
      );
    };
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      stop(
        true,
        "Open this page on localhost to use the microphone.",
        "error"
      );

      return;
    }

    try {
      context = new AudioContext();

      onStatus("Requesting microphone access…", "connecting");

      await context.resume();

      if (stopped) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });

      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      microphone = stream;

      for (const track of microphone.getAudioTracks()) {
        track.enabled = false;

        track.addEventListener(
          "ended",
          () => {
            stop(true, "Microphone disconnected.", "error");
          },
          { once: true }
        );
      }

      await context.audioWorklet.addModule(WORKLET_URL);

      if (stopped) return;

      analyser = context.createAnalyser();
      analyser.fftSize = 512;

      analyser.connect(context.destination);

      samples = new Float32Array(analyser.fftSize);

      capture = new AudioWorkletNode(context, "mic-pcm", {
        channelCount: 1,
        channelCountMode: "explicit",
      });

      capture.port.onmessage = ({ data }) => {
        if (
          stopped ||
          !ready ||
          socket?.readyState !== WebSocket.OPEN
        ) {
          return;
        }

        if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
          stop(
            true,
            "The connection could not keep up with the microphone.",
            "error"
          );

          return;
        }

        sendMicrophoneAudio(data);
      };

      capture.addEventListener("processorerror", () => {
        stop(
          true,
          "Microphone processing stopped. Try again.",
          "error"
        );
      });

      const silent = context.createGain();

      silent.gain.value = 0;

      context
        .createMediaStreamSource(microphone)
        .connect(capture)
        .connect(silent)
        .connect(context.destination);

      onStatus("Connecting to Gemini…", "connecting");

      connect();
    } catch (error) {
      const message =
        error.name === "NotAllowedError"
          ? "Microphone access was denied. Allow it in your browser and try again."
          : error.message;

      stop(true, message, "error");
    }
  }

  function playbackVolume() {
    if (!sources.size) return 0;

    analyser.getFloatTimeDomainData(samples);

    let squared = 0;

    for (const sample of samples) {
      squared += sample * sample;
    }

    return Math.sqrt(squared / samples.length);
  }

  return {
    start,
    stop,
    playbackVolume,
  };
}
