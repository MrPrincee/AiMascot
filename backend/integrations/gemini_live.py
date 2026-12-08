import asyncio

from google import genai
from google.genai import types

from backend.core.config import Settings


async def reply_to_clip(pcm: bytes) -> bytes:
    settings = Settings()
    reply = bytearray()

    config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                disabled=True,
            ),
        ),
    )

    async with asyncio.timeout(45):
        async with genai.Client(
            api_key=settings.gemini_api_key.get_secret_value(),
            http_options=types.HttpOptions(api_version="v1beta"),
        ).aio as client:
            async with client.live.connect(
                model=settings.gemini_model,
                config=config,
            ) as session:
                await session.send_realtime_input(
                    activity_start=types.ActivityStart(),
                )

                for offset in range(0, len(pcm), 3200):
                    await session.send_realtime_input(
                        audio=types.Blob(
                            data=pcm[offset : offset + 3200],
                            mime_type="audio/pcm;rate=16000",
                        ),
                    )

                await session.send_realtime_input(
                    activity_end=types.ActivityEnd(),
                )

                async for event in session.receive():
                    chunk = event.data
                    if chunk is not None:
                        reply.extend(chunk)

    return bytes(reply)