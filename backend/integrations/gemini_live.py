import asyncio
from collections.abc import AsyncIterator
from contextlib import aclosing
from time import perf_counter

from google import genai
from google.genai import types

from backend.core.config import Settings


async def stream_reply(
    pcm: bytes,
    timings: dict[str, float],
) -> AsyncIterator[bytes]:
    started_at = perf_counter()
    settings = Settings()

    config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                disabled=True,
            ),
        ),
    )

    async with genai.Client(
        api_key=settings.gemini_api_key.get_secret_value(),
        http_options=types.HttpOptions(api_version="v1beta"),
    ).aio as client:
        async with client.live.connect(
            model=settings.gemini_model,
            config=config,
        ) as session:
            ready_at = perf_counter()
            timings["session_setup_ms"] = (ready_at - started_at) * 1000
            await session.send_realtime_input(activity_start=types.ActivityStart())

            for offset in range(0, len(pcm), 3200):
                await session.send_realtime_input(
                    audio=types.Blob(
                        data=pcm[offset : offset + 3200],
                        mime_type="audio/pcm;rate=16000",
                    ),
                )

            await session.send_realtime_input(activity_end=types.ActivityEnd())
            sent_at = perf_counter()
            timings["input_send_ms"] = (sent_at - ready_at) * 1000

            async for event in session.receive():
                chunk = event.data
                if chunk:
                    if "gemini_first_chunk_ms" not in timings:
                        timings["gemini_first_chunk_ms"] = (
                            perf_counter() - sent_at
                        ) * 1000
                    yield chunk


async def reply_to_clip(pcm: bytes) -> bytes:
    reply = bytearray()

    async with asyncio.timeout(45), aclosing(stream_reply(pcm, {})) as chunks:
        async for chunk in chunks:
            reply.extend(chunk)

    return bytes(reply)