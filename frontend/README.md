# AiMascot with Bao and Tiko

Bao is shown when the page opens. Use the button below the avatar to switch
to Tiko for deposits and withdrawals or back to Bao for account questions
and bonuses. Switching ends any active conversation and clears its history.
Select **Start conversation** to open a voice session with the chosen mascot.
The backend searches `aimascot_bao` for Bao and `aimascot_tiko` for Tiko.
The existing `QDRANT_URL_AIMASCOT` and `QDRANT_API_KEY_AIMASCOT` settings
are shared. The key needs read access to both collections. Set
`QDRANT_COLLECTION_BAO` or `QDRANT_COLLECTION_TIKO` only if you used different
collection names.

## Run locally

From the AiMascot project root, start the existing backend:

```powershell
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8001
```

In a second PowerShell terminal:

```powershell
cd .\frontend
npm.cmd install
npm.cmd run dev
```

For a different backend port, set `AIMASCOT_BACKEND_PORT` before starting Vite.
Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/), start a conversation,
and allow microphone access.

## Lip sync

The existing WebSocket delivers Gemini Live's mono 24 kHz PCM reply.
`voice-session.js` queues that audio for playback through a Web Audio
analyser. `MascotAvatar.jsx` samples the analyser's root-mean-square amplitude
once per display frame and smooths the measurement between frames.

| Smoothed RMS | Mouth sprite |
|---|---|
| Below 0.012 | X, resting |
| 0.012 to below 0.045 | B, small |
| 0.045 to below 0.12 | C, open |
| 0.12 or higher | D, wide |

When playback stops or is interrupted, the analyser helper returns zero and
the mascot returns to the resting mouth on the next display frame. The
thresholds can be tuned in `src/MascotAvatar.jsx`.

This version follows the timing and volume of the reply. Phoneme-specific
mouth shapes need an audio-to-viseme driver with timestamps aligned to playback.

## Eye expressions

Both mascots use open eyes while idle or listening and thinking eyes while
waiting for Gemini. During replies, open eyes alternate with a brief closed-eye
smile. All states blink periodically. The
waiting indicator estimates the end of speech from the microphone stream:
it waits for at least 120 ms of audible input followed by 600 ms of quiet.
This estimate only affects the display. It does not control when Gemini
starts or ends a turn. The mascot returns to open eyes if no reply starts within
15 seconds, or if you resume speaking.

When either mascot's eyes are open, the pupils follow the pointer over the character
stage and ease back to center when the pointer leaves. Blinks and the
thinking and speaking expressions take priority over the open-eye gaze.

## Conversation history

FastAPI forwards transcription fragments for both the microphone and the
mascot's reply. They appear in **Conversation history** as they arrive.
