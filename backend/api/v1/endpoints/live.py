import asyncio
import logging
from contextlib import AsyncExitStack
from time import perf_counter

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google.genai.live import AsyncSession

from backend.integrations.gemini_live import (
    MASCOTS,
    MascotProfile,
    VoiceEvidence,
    open_live_session,
    respond_to_tool_call,
    send_pcm,
)


router = APIRouter()
logger = logging.getLogger(__name__)


async def relay_realtime(
    websocket: WebSocket,
    session: AsyncSession,
    mascot: MascotProfile,
) -> None:
    async def receive_browser_audio() -> None:
        while True:
            message = await websocket.receive()

            if message["type"] == "websocket.disconnect":
                return

            pcm = message.get("bytes")
            if not pcm or len(pcm) % 2:
                raise ValueError("Expected 16-bit PCM audio.")

            await send_pcm(session, pcm)

    async def relay_gemini_events(tool_tasks: asyncio.TaskGroup) -> None:
        pending_tools: dict[str, asyncio.Task[None]] = {}
        evidence = VoiceEvidence()

        while True:
            async for event in session.receive():
                content = event.server_content

                if content:
                    if transcription := content.input_transcription:
                        await websocket.send_json({
                            "type": "transcription",
                            "role": "user",
                            "text": transcription.text,
                            "finished": transcription.finished,
                        })

                    if transcription := content.output_transcription:
                        await websocket.send_json({
                            "type": "transcription",
                            "role": "assistant",
                            "text": transcription.text,
                            "finished": transcription.finished,
                        })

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
                            respond_to_tool_call(session, call, evidence, mascot),
                        )
                        pending_tools[call_id] = task
                        task.add_done_callback(
                            lambda _, call_id=call_id: pending_tools.pop(call_id, None),
                        )

                if content and content.interrupted:
                    await websocket.send_json({"type": "interrupted"})
                elif chunk := event.data:
                    await websocket.send_bytes(chunk)

                if content and content.turn_complete:
                    citations = [
                        {**passage, "point_id": str(passage["point_id"])}
                        for passage in evidence.cited
                    ]

                    for task in pending_tools.values():
                        task.cancel()

                    evidence = VoiceEvidence()
                    await websocket.send_json({
                        "type": "done",
                        "citations": citations,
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


async def serve_realtime(websocket: WebSocket, mascot: MascotProfile) -> None:
    started_at = perf_counter()

    try:
        async with AsyncExitStack() as stack:
            async with asyncio.timeout(15):
                session = await stack.enter_async_context(
                    open_live_session(mascot)
                )

            await websocket.send_json({
                "type": "ready",
                "session_setup_ms": (perf_counter() - started_at) * 1000,
            })
            await relay_realtime(websocket, session, mascot)

    except WebSocketDisconnect:
        return
    except Exception:
        logger.exception("Gemini Live WebSocket failed")
        try:
            await websocket.send_json({
                "type": "error",
                "message": "Gemini Live disconnected.",
            })
            await websocket.close(code=1011)
        except (WebSocketDisconnect, RuntimeError, OSError):
            pass


@router.websocket("/live")
async def live_socket(websocket: WebSocket) -> None:
    mascot = MASCOTS.get(websocket.query_params.get("mascot", "bao"))

    if mascot is None:
        await websocket.close(code=1008, reason="Unknown mascot.")
        return

    await websocket.accept()
    await serve_realtime(websocket, mascot)