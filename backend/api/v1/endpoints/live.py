from fastapi import APIRouter, WebSocket

from backend.integrations.gemini_live import reply_to_clip

router = APIRouter()


@router.websocket("/live")
async def live_socket(websocket: WebSocket):
    await websocket.accept()

    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            break

        if message.get("text") is not None:
            await websocket.send_text(message["text"])
        elif message.get("bytes") is not None:
            pcm = message["bytes"]
            if not pcm or len(pcm) % 2:
                await websocket.send_text("Expected 16-bit PCM audio.")
                continue

            reply = await reply_to_clip(pcm)
            if reply:
                await websocket.send_bytes(reply)
            else:
                await websocket.send_text("Gemini returned no audio.")