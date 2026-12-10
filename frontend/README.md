# AiMascot with Bao

This React frontend uses the base, eyes and mouth SVG layers supplied in
`bao.zip`. The layers share one canvas, so their positions stay aligned
at any display size.

## Run locally

From the AiMascot project root, start the existing backend:

```powershell
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second PowerShell terminal:

```powershell
cd .\frontend
npm.cmd install
npm.cmd run dev
```

If your backend runs on port 8001, run
`$env:AIMASCOT_BACKEND_PORT = "8001"` before starting Vite in that terminal.
Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/), start a conversation,
and allow microphone access.

## Lip sync

The existing WebSocket delivers Gemini Live's mono 24 kHz PCM reply.
`voice-session.js` queues that audio for playback through a Web Audio
analyser. `BaoAvatar.jsx` samples the analyser's root-mean-square amplitude
once per display frame and smooths the measurement between frames.

| Smoothed RMS | Mouth sprite |
|---|---|
| Below 0.012 | X, resting |
| 0.012 to below 0.045 | B, small |
| 0.045 to below 0.12 | C, open |
| 0.12 or higher | D, wide |

When playback stops or is interrupted, the analyser helper returns zero and
Bao returns to the resting mouth on the next display frame. The thresholds are
starting values and can be tuned in `src/BaoAvatar.jsx`.

This version follows the timing and volume of the reply. Phoneme-specific
mouth shapes need an audio-to-viseme driver with timestamps aligned to playback.

## Eye expressions

Bao uses open eyes while idle or listening, thinking eyes while waiting for
Gemini, and happy eyes while replying. All states blink periodically. The
waiting indicator estimates the end of speech from the microphone stream:
it waits for at least 120 ms of audible input followed by 600 ms of quiet.
This estimate only affects the display. It does not control when Gemini
starts or ends a turn. Bao returns to open eyes if no reply starts within
15 seconds, or if you resume speaking.

When Bao's eyes are open, the pupils follow the pointer over the character
stage and ease back to center when the pointer leaves. Blinks and the
thinking and speaking expressions take priority over the open-eye gaze.

## Reply captions

The frontend reads the `output_transcription` messages already forwarded by
FastAPI. It appends text fragments for the current reply and shows them under
**Bao’s reply**. The final caption remains readable until the next reply begins.
An interruption clears the caption for the interrupted reply.

The transcript is displayed as it arrives. Lip sync still uses the audio
playing through the analyser, so captions and eye movement require no extra
model call.
