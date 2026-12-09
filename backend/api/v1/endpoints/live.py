import asyncio
import logging
from contextlib import AsyncExitStack, aclosing
from dataclasses import dataclass
from time import perf_counter

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google.genai import types
from google.genai.live import AsyncSession

from backend.integrations.gemini_live import (
    VoiceEvidence,
    open_live_session,
    reply_to_clip,
    respond_to_tool_call,
    send_pcm,
    stream_reply,
)

router = APIRouter()
logger = logging.getLogger(__name__)


@dataclass
class RealtimeTurn:
    ended_at: float | None = None
    first_audio_ms: float | None = None


async def relay_realtime(
    websocket: WebSocket,
    session: AsyncSession,
    *,
    automatic_vad: bool = False,
) -> None:
    turn: RealtimeTurn | None = None

    async def receive_browser_audio() -> None:
        nonlocal turn

        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                return

            command = message.get("text")
            pcm = message.get("bytes")

            if automatic_vad:
                if not pcm or len(pcm) % 2:
                    raise ValueError("Expected 16-bit PCM audio.")
                await send_pcm(session, pcm)
                continue

            if command == "start" and turn is None:
                turn = RealtimeTurn()
                await session.send_realtime_input(activity_start=types.ActivityStart())
            elif turn is not None and turn.ended_at is None:
                if command == "stop":
                    turn.ended_at = perf_counter()
                    await session.send_realtime_input(activity_end=types.ActivityEnd())
                elif pcm and len(pcm) % 2 == 0:
                    await send_pcm(session, pcm)
                else:
                    raise ValueError("Invalid microphone audio message.")
            else:
                raise ValueError("Audio can only be sent between start and stop.")

    async def relay_gemini_events(tool_tasks: asyncio.TaskGroup) -> None:
        nonlocal turn
        pending_tools: dict[str, asyncio.Task[None]] = {}
        evidence = VoiceEvidence()

        while True:
            async for event in session.receive():
                content = event.server_content
                if content and content.interrupted:
                    for task in pending_tools.values():
                        task.cancel()
                    evidence = VoiceEvidence()

                if cancellation := event.tool_call_cancellation:
                    for call_id in cancellation.ids or []:
                        if task := pending_tools.get(call_id):
                            task.cancel()

                if tool_call := event.tool_call:
                    for call in tool_call.function_calls or []:
                        call_id = call.id
                        if call_id is None or call_id in pending_tools:
                            continue
                        task = tool_tasks.create_task(
                            respond_to_tool_call(session, call, evidence),
                        )
                        pending_tools[call_id] = task
                        task.add_done_callback(
                            lambda _, call_id=call_id: pending_tools.pop(call_id, None),
                        )

                if content and content.turn_complete:
                    citations = [
                        {**passage, "point_id": str(passage["point_id"])}
                        for passage in evidence.cited
                    ]
                    for task in pending_tools.values():
                        task.cancel()
                    evidence = VoiceEvidence()

                if automatic_vad:
                    if content and content.interrupted:
                        await websocket.send_json({"type": "interrupted"})
                    elif chunk := event.data:
                        await websocket.send_bytes(chunk)

                    if content and content.turn_complete:
                        await websocket.send_json({"type": "done", "citations": citations})
                        break
                    continue

                if turn is None or turn.ended_at is None:
                    continue

                chunk = event.data
                if chunk:
                    if turn.first_audio_ms is None:
                        turn.first_audio_ms = (perf_counter() - turn.ended_at) * 1000
                    await websocket.send_bytes(chunk)

                if content and content.turn_complete:
                    timings = {
                        "gemini_first_chunk_ms": turn.first_audio_ms,
                        "backend_turn_ms": (perf_counter() - turn.ended_at) * 1000,
                    }
                    turn = None
                    await websocket.send_json({
                        "type": "done", "timings": timings, "citations": citations,
                    })
                    break
            else:
                raise ConnectionError("Gemini Live closed the audio stream.")

    async def send_gemini_audio() -> None:
        async with asyncio.TaskGroup() as tool_tasks:
            await relay_gemini_events(tool_tasks)

    tasks = (
        asyncio.create_task(receive_browser_audio()),
        asyncio.create_task(send_gemini_audio()),
    )

    try:
        completed, _ = await asyncio.wait(
            tasks,
            return_when=asyncio.FIRST_COMPLETED,
        )
        for task in completed:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def serve_realtime(websocket: WebSocket) -> None:
    automatic_vad = websocket.query_params.get("vad") == "auto"
    started_at = perf_counter()

    try:
        async with AsyncExitStack() as stack:
            async with asyncio.timeout(15):
                session = await stack.enter_async_context(
                    open_live_session(
                        automatic_vad=automatic_vad,
                        enable_knowledge_search=True,
                    ),
                )

            await websocket.send_json(
                {
                    "type": "ready",
                    "session_setup_ms": (perf_counter() - started_at) * 1000,
                },
            )

            await relay_realtime(
                websocket,
                session,
                automatic_vad=automatic_vad,
            )
    except WebSocketDisconnect:
        return
    except Exception:
        logger.exception("Gemini Live WebSocket failed")
        try:
            await websocket.send_json(
                {"type": "error", "message": "Gemini Live disconnected. Reconnecting…"},
            )
            await websocket.close(code=1011)
        except (WebSocketDisconnect, RuntimeError, OSError):
            pass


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

    if websocket.query_params.get("realtime") == "1":
        await serve_realtime(websocket)
        return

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
