"""The bus of the live event streams (design §12.6; contracts C2.4): a word that the store holds something new, which
wakes every stream waiting for one, and the end of a revoked device's streams (C3.6, design §13.8).

A word carries nothing, and none is kept for a stream that was not waiting: each stream reads the log after its own
cursor, so one that misses a word sends what it missed at its next wake, by `keepalive_s` at the latest. Everything here
runs on the event loop.
"""
import asyncio
import contextlib


class Bus:
    def __init__(self) -> None:
        self._waiting: set[asyncio.Future] = set()
        self._closed: set[str] = set()

    def notify(self) -> None:
        """Wake every stream that waits now."""
        waiting, self._waiting = self._waiting, set()
        for future in waiting:
            if not future.done():
                future.set_result(None)

    async def wait(self, timeout: float) -> None:
        """Return at the next `notify`, or after `timeout` seconds, whichever comes first."""
        future = asyncio.get_running_loop().create_future()
        self._waiting.add(future)
        try:
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(timeout):
                    await future
        finally:
            self._waiting.discard(future)

    def close_device(self, device_id: str) -> None:
        """End the streams of the device, a revoked one, for good: a stream that waits wakes at once, and each finds
        the device closed before its next frame."""
        self._closed.add(device_id)
        self.notify()

    def is_closed(self, device_id: str) -> bool:
        """Whether `close_device` has ended the device's streams."""
        return device_id in self._closed
