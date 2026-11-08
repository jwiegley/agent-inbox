"""Helpers the test modules share. Each name is added by the task that first needs it and reused, never redefined."""
import asyncio


def run(coro):
    """Drive a coroutine to its result: there is no pytest-asyncio, so async code is tested through this."""
    return asyncio.run(coro)
