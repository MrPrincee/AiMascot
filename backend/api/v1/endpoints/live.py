from fastapi import APIRouter, WebSocket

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
            await websocket.send_bytes(message["bytes"])