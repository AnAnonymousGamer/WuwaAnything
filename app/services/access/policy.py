from datetime import UTC, datetime
from fastapi import Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from app.common.config import COOKIE, CSP, TOKEN
from app.common.storage import StoreError
from app.services.access.identity import new_session_id

ACCESS_PATH = '/session-access-key'


def same_origin(request: Request):
    origin = request.headers.get('origin')
    host = request.headers.get('host', '')
    return request.headers.get('sec-fetch-site') != 'cross-site' and (
        not origin or origin in {'http://' + host, 'https://' + host})


def access_redirect():
    return Response(status_code=303, headers={
        'Location': ACCESS_PATH, 'Clear-Site-Data': '"cache"'})


async def enforce_access(request: Request, call_next):
    cookie = request.cookies.get(COOKIE)
    token = request.headers.get('x-session-id', cookie)
    valid_token = bool(token and TOKEN.fullmatch(token))
    request.state.session_id = token if valid_token else new_session_id()
    is_key_page = request.url.path == ACCESS_PATH and request.method in ('GET', 'HEAD', 'POST')
    allowed = False
    if valid_token:
        try:
            allowed = await run_in_threadpool(request.app.state.users.is_registered, token)
        except (StoreError, OSError):
            pass
    request.state.registered = allowed
    response = await call_next(request) if is_key_page or allowed else access_redirect()
    response.headers.setdefault('Cache-Control', 'no-store')
    response.headers.setdefault('Content-Security-Policy', CSP)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Vary'] = 'Cookie, X-Session-ID'
    if cookie != request.state.session_id:
        now = datetime.now(UTC)
        try:
            expires = now.replace(year=now.year + 1)
        except ValueError:  # February 29 expires on February 28 of the following year.
            expires = now.replace(year=now.year + 1, day=28)
        response.set_cookie(COOKIE, request.state.session_id,
                            max_age=int((expires - now).total_seconds()), expires=expires, path='/',
                            httponly=True, samesite='strict', secure=request.url.scheme == 'https')
        response.headers['Clear-Site-Data'] = '"cache"'
    return response


def register_access(app):
    app.middleware('http')(enforce_access)
