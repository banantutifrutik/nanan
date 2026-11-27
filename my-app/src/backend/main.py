import json
from datetime import datetime, timezone
from typing import Dict, Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="WS Chat")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def now_iso() -> str:
    """ISO-8601 UTC timestamp."""
    return datetime.now(timezone.utc).isoformat()


# ============================================================
# 1. ConnectionManager — хранит соединения с привязкой к имени
# ============================================================
class ConnectionManager:
    def __init__(self) -> None:
        # username -> WebSocket
        self.active: Dict[str, WebSocket] = {}

    async def connect(self, username: str, ws: WebSocket) -> bool:
        """
        Принимает соединение. Если имя уже занято — отклоняет.
        Возвращает True, если подключение успешно.
        """
        await ws.accept()

        if username in self.active:
            # Имя занято — сообщаем и закрываем
            await ws.send_json({
                "type": "error",
                "text": f"Имя '{username}' уже занято. Выберите другое.",
                "timestamp": now_iso(),
            })
            await ws.close(code=4001)
            return False

        self.active[username] = ws
        return True

    def disconnect(self, username: str) -> None:
        self.active.pop(username, None)

    async def send_personal(self, username: str, payload: dict) -> None:
        ws = self.active.get(username)
        if ws is None:
            return
        try:
            await ws.send_json(payload)
        except Exception:
            # соединение могло отвалиться — чистим
            self.disconnect(username)

    async def broadcast(self, payload: dict, exclude: Set[str] | None = None) -> None:
        """Рассылка всем активным пользователям."""
        exclude = exclude or set()
        dead: list[str] = []

        for username, ws in list(self.active.items()):
            if username in exclude:
                continue
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(username)

        for u in dead:
            self.disconnect(u)

    def usernames(self) -> list[str]:
        return sorted(self.active.keys())


manager = ConnectionManager()


# ============================================================
# WebSocket-эндпоинт
# ============================================================
@app.websocket("/ws/{username}")
async def chat_ws(ws: WebSocket, username: str):
    username = username.strip()
    if not username:
        await ws.close(code=4000)
        return

    ok = await manager.connect(username, ws)
    if not ok:
        return  # соединение уже закрыто внутри connect()

    # 2. Системное уведомление о подключении — всем, кроме самого вошедшего
    await manager.broadcast(
        {
            "type": "system",
            "text": f"Пользователь {username} вошёл в чат",
            "timestamp": now_iso(),
            "users": manager.usernames(),
        },
        exclude={username},
    )

    # Самому вошедшему — приветствие + текущий список пользователей
    await manager.send_personal(
        username,
        {
            "type": "system",
            "text": f"Добро пожаловать, {username}!",
            "timestamp": now_iso(),
            "users": manager.usernames(),
        },
    )

    try:
        while True:
            # receive_json автоматически парсит JSON от клиента
            data = await ws.receive_json()

            text = (data.get("text") or "").strip()
            if not text:
                continue

            # 3. Структурированное сообщение с type/username/text/timestamp
            message = {
                "type": "message",
                "username": username,
                "text": text,
                "timestamp": now_iso(),
            }
            await manager.broadcast(message)

    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"[WS] Ошибка у {username}: {e}")
    finally:
        manager.disconnect(username)
        # 2. Системное уведомление об отключении — всем остальным
        await manager.broadcast(
            {
                "type": "system",
                "text": f"Пользователь {username} покинул чат",
                "timestamp": now_iso(),
                "users": manager.usernames(),
            }
        )


@app.get("/health")
def health():
    return {"status": "ok", "users": manager.usernames()}