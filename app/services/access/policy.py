from fastapi import Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from app.common.config import COOKIE, UID_COOKIE, CSP, TOKEN
from app.common.storage import StoreError
from app.services.users.store import AccessDenied

LOGIN_PATH = '/login'


def same_origin(request: Request):
    origin = request.headers.get('origin')
    host = request.headers.get('host', '')
    return request.headers.get('sec-fetch-site') != 'cross-site' and (
        not origin or origin in {'http://' + host, 'https://' + host})


def access_redirect(path=LOGIN_PATH):
    return Response(status_code=303, headers={
        'Location': path, 'Clear-Site-Data': '"cache"'})


async def enforce_access(request: Request, call_next):
    token = request.cookies.get(COOKIE, '')
    request.state.auth_token = token if TOKEN.fullmatch(token) else ''
    request.state.username, request.state.uids, request.state.uid = None, [], None
    if request.state.auth_token:
        try:
            identity = await run_in_threadpool(request.app.state.users.identity_for_cookie, token)
            request.state.username = identity['username']
            request.state.uids = identity['uids']
            selected = request.cookies.get(UID_COOKIE)
            request.state.uid = selected if selected in identity['uids'] else next(iter(identity['uids']), None)
        except (AccessDenied, StoreError, OSError):
            pass
    public = request.url.path == LOGIN_PATH and request.method in ('GET', 'HEAD', 'POST')
    claimed_username = request.headers.get('x-username')
    if claimed_username and claimed_username != request.state.username:
        request.state.username = None
    personal = request.url.path.split('/')[1] in ('trophy', 'endstate-matrix')
    claimed_uid = request.headers.get('x-uid')
    if public:
        response = await call_next(request)
    elif not request.state.username:
        response = access_redirect()
    elif personal and not request.state.uid:
        response = access_redirect('/user')
    elif personal and claimed_uid and claimed_uid != request.state.uid:
        response = JSONResponse({'error': '当前 UID 已切换，请重新加载。', 'code': 'uid_changed'}, status_code=409)
    else:
        response = await call_next(request)
    response.headers.setdefault('Cache-Control', 'no-store')
    response.headers.setdefault('Content-Security-Policy', CSP)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Vary'] = 'Cookie'
    return response


def register_access(app):
    app.middleware('http')(enforce_access)
