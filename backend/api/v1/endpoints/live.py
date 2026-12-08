import asyncio
from contextlib import aclosing
from time import perf_counter

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from backend.integrations.gemini_live import reply_to_clip, stream_reply

router = APIRouter()


async def send_streamed_reply(websocket: WebSocket, pcm: bytes) -> None:
    started_at = perf_counter()
    timings: dict[str, float] = {}

    async with asyncio.timeout(45), aclosing(stream_reply(pcm, timings)) as chunks:
        async for chunk in chunks:
            await websocket.send_bytes(chunk)

    if "gemini_first_chunk_ms" not in timings:
        await websocket.send_text("Gemini returned no audio.")
        return

    timings["backend_total_ms"] = (perf_counter() - started_at) * 1000
    await websocket.send_json({"type": "done", "timings": timings})


@router.websocket("/live")
async def live_socket(websocket: WebSocket):
    await websocket.accept()
    streaming = websocket.query_params.get("stream") == "1"

    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break

            if message.get("text") is not None:
                await websocket.send_text(message["text"])
                continue

            pcm = message.get("bytes")
            if not pcm or len(pcm) % 2:
                await websocket.send_text("Expected 16-bit PCM audio.")
                continue

            try:
                if streaming:
                    await send_streamed_reply(websocket, pcm)
                else:
                    reply = await reply_to_clip(pcm)
                    if reply:
                        await websocket.send_bytes(reply)
                    else:
                        await websocket.send_text("Gemini returned no audio.")
            except TimeoutError:
                await websocket.send_text("Gemini did not finish the reply in time.")
    except WebSocketDisconnect:
        return