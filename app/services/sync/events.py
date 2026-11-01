"""In-process server-to-browser update notifications."""
import asyncio
from dataclasses import dataclass, field
import json
import threading

from fastapi import Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.common.storage import StoreError
from app.services.users.store import AccessDenied


@dataclass(eq=False)
class Subscription:
    uid: str
    resource: str
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=1))
    closed: bool = False


class UpdateEvents:
    """Fan out small invalidation events to connected sessions for one UID."""

    def __init__(self):
        self._lock = threading.RLock()
        self._subscriptions = {}

    def subscribe(self, uid, resource):
        subscription = Subscription(uid, resource, asyncio.get_running_loop())
        with self._lock:
            self._subscriptions.setdefault(uid, set()).add(subscription)
        return subscription

    def unsubscribe(self, subscription):
        with self._lock:
            subscription.closed = True
            subscriptions = self._subscriptions.get(subscription.uid)
            if subscriptions is not None:
                subscriptions.discard(subscription)
                if not subscriptions:
                    self._subscriptions.pop(subscription.uid, None)

    @staticmethod
    def _enqueue(subscription, event):
        if subscription.closed:
            return
        if subscription.queue.full():
            try:
                subscription.queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            subscription.queue.put_nowait(event)
        except asyncio.QueueFull:
            pass

    def publish(self, uid, resource):
        event = {'resource': resource}
        with self._lock:
            subscriptions = list(self._subscriptions.get(uid, ()))
        for subscription in subscriptions:
            if subscription.resource != resource:
                continue
            try:
                subscription.loop.call_soon_threadsafe(self._enqueue, subscription, event)
            except RuntimeError:
                self.unsubscribe(subscription)


async def event_response(request: Request, resource):
    state = request.app.state
    sid = request.state.session_id
    uid = await run_in_threadpool(state.users.uid_for_session, sid)
    return StreamingResponse(
        stream(request, state.events, state.users, sid, uid, resource),
        media_type='text/event-stream',
        headers={'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no'},
    )


async def stream(request, events, users, sid, uid, resource):
    subscription = events.subscribe(uid, resource)
    try:
        yield ': connected\n\n'
        while True:
            if await request.is_disconnected():
                return
            try:
                event = await asyncio.wait_for(subscription.queue.get(), timeout=20)
            except asyncio.TimeoutError:
                event = None
            try:
                current_uid = await run_in_threadpool(users.uid_for_session, sid)
            except AccessDenied:
                current_uid = None
            except (OSError, StoreError):
                return
            if current_uid != uid:
                yield 'event: access-revoked\ndata: {}\n\n'
                return
            if event is None:
                yield ': heartbeat\n\n'
            else:
                payload = json.dumps(event, ensure_ascii=False, separators=(',', ':'))
                yield f'event: update\ndata: {payload}\n\n'
    finally:
        events.unsubscribe(subscription)
