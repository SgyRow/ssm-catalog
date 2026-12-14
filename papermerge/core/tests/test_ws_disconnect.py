import asyncio
from uuid import uuid4

from papermerge.core.routers import ws as ws_mod


class _Socket:
    def __init__(self):
        self.sent: list[str] = []
        self.closed = False
        self._incoming: asyncio.Queue[dict] = asyncio.Queue()

    async def receive(self):
        return await self._incoming.get()

    async def send_text(self, data: str):
        self.sent.append(data)

    async def close(self):
        self.closed = True

    def disconnect(self):
        self._incoming.put_nowait({"type": "websocket.disconnect"})


def test_closed_socket_does_not_keep_polling(monkeypatch):
    async def scenario():
        polls = 0

        async def marker(_user_id):
            nonlocal polls
            polls += 1
            return (polls, "")

        monkeypatch.setattr(ws_mod, "notifications_marker", marker)
        socket = _Socket()
        task = asyncio.create_task(
            ws_mod.stream_notification_updates(
                socket, uuid4(), last_marker=(0, ""), poll_interval=0.02
            )
        )
        await asyncio.sleep(0.07)
        assert polls >= 2

        socket.disconnect()
        await asyncio.wait_for(task, timeout=1)
        frozen = polls
        await asyncio.sleep(0.06)
        assert polls == frozen
        assert socket.closed is False

    # Own loop via asyncio.run. A pytest-asyncio test here would open a
    # second loop and close the session loop shared by the features suite.
    asyncio.run(scenario())


def test_disconnect_before_first_poll_skips_the_database(monkeypatch):
    async def scenario():
        async def marker(_user_id):
            raise AssertionError("database polled after the client was gone")

        monkeypatch.setattr(ws_mod, "notifications_marker", marker)
        socket = _Socket()
        socket.disconnect()
        await asyncio.wait_for(
            ws_mod.stream_notification_updates(
                socket, uuid4(), last_marker=(0, ""), poll_interval=0.05
            ),
            timeout=1,
        )

    asyncio.run(scenario())
