from datetime import UTC, datetime
import json
import secrets

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

from app.common.config import COOKIE, UID_COOKIE, CSP
from app.services.access.accounts import LoginThrottled, year_later
from app.services.access.policy import LOGIN_PATH, same_origin
from app.services.users.profiles import UidExists, UidNotOwned

router = APIRouter()


@router.api_route(LOGIN_PATH, methods=['GET', 'HEAD'])
@router.api_route('/user', methods=['GET', 'HEAD'])
def user_page(request: Request):
    username, uid = request.state.username, request.state.uid
    if request.url.path == LOGIN_PATH and username:
        return RedirectResponse('/user', status_code=303)
    nonce = secrets.token_urlsafe(24)
    root = request.app.state.static_dir / 'user'
    html = (root / 'html/index.html').read_text(encoding='utf-8')
    options = ''.join(f'<button type="button" class="uid-option" data-uid="{item}" aria-pressed="{str(item == uid).lower()}">{item}</button>'
                      for item in request.state.uids)
    html = (html.replace('USER_CSS', (root / 'css/user.css').read_text(encoding='utf-8'))
            .replace('USER_JS', (root / 'js/user.js').read_text(encoding='utf-8'))
            .replace('NONCE', nonce).replace('USER_NAME', username or '')
            .replace('USER_UID', uid or '').replace('UID_OPTIONS', options)
            .replace('UID_HIDDEN', '' if request.state.uids else 'hidden')
            .replace('LOGIN_HIDDEN', 'hidden' if username else '')
            .replace('ACCOUNT_HIDDEN', '' if username else 'hidden'))
    csp = CSP.replace("script-src 'self'", f"script-src 'nonce-{nonce}'").replace(
        "style-src 'self'", f"style-src 'nonce-{nonce}'")
    return HTMLResponse(html, headers={'Content-Security-Policy': csp})


def set_cookie(response, request, name, value, issued, expires):
    response.set_cookie(name, value, max_age=int((expires - issued).total_seconds()),
                        expires=expires, path='/', httponly=True, samesite='strict',
                        secure=request.url.scheme == 'https')


def clear_cookies(response):
    for name in (COOKIE, UID_COOKIE):
        response.delete_cookie(name, path='/', httponly=True, samesite='strict')
    response.headers['Clear-Site-Data'] = '"cache"'
    return response


def notify_logout(request):
    if request.state.username:
        for channel in [*request.state.uids, '@' + request.state.username]:
            for resource in ('trophies', 'matrix', 'convene'):
                request.app.state.events.publish(channel, resource)


@router.post(LOGIN_PATH)
@router.post('/user/logout')
@router.post('/user/password')
@router.post('/user/uids')
@router.delete('/user/uids')
@router.post('/user/uid')
async def account_action(request: Request):
    if not same_origin(request):
        return JSONResponse({'error': '不允许跨站请求。'}, status_code=403)
    if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
        return JSONResponse({'error': '请使用 application/json。'}, status_code=415)
    try:
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > 4096:
                return JSONResponse({'error': '请求过大。'}, status_code=413)
        payload = json.loads(body)
        if not isinstance(payload, dict):
            raise ValueError('请求格式无效。')
        accounts, token = request.app.state.accounts, request.state.auth_token
        action = request.url.path.rsplit('/', 1)[-1]
        if action == 'login':
            if set(payload) != {'username', 'password'}:
                raise ValueError('请填写用户名和密码。')
            credential, issued, expires = await run_in_threadpool(
                accounts.login, payload['username'], payload['password'], token)
            identity = await run_in_threadpool(request.app.state.users.identity_for_cookie, credential)
            selected = request.cookies.get(UID_COOKIE)
            uid = selected if selected in identity['uids'] else next(iter(identity['uids']), '')
            response = JSONResponse({**identity, 'uid': uid}, headers={'Clear-Site-Data': '"cache"'})
            set_cookie(response, request, COOKIE, credential, issued, expires)
            if uid:
                set_cookie(response, request, UID_COOKIE, uid, issued, expires)
            else:
                response.delete_cookie(UID_COOKIE, path='/')
            notify_logout(request)
            return response
        if action in ('uids', 'uid'):
            deleting = request.method == 'DELETE'
            fields = {'uid', 'confirmation'} if deleting else {'uid'}
            if set(payload) != fields or not isinstance(payload['uid'], str):
                raise ValueError('请填写 UID。')
            uid = payload['uid']
            if deleting:
                if payload['confirmation'] != f'我确认删除UID{uid}':
                    raise ValueError('删除确认文字不匹配。')
                uids = await run_in_threadpool(request.app.state.profiles.delete, token, uid)
                for resource in ('trophies', 'matrix', 'convene'):
                    request.app.state.events.publish(uid, resource)
                uid = request.state.uid if request.state.uid in uids else next(iter(uids), '')
            elif action == 'uids':
                uids = await run_in_threadpool(request.app.state.profiles.create, token, uid)
            else:
                identity = await run_in_threadpool(request.app.state.users.identity_for_cookie, token)
                uids = identity['uids']
                if uid not in uids:
                    return JSONResponse({'error': '无法访问该 UID。'}, status_code=403)
            response = JSONResponse({'uid': uid, 'uids': uids}, status_code=201 if action == 'uids' and not deleting else 200)
            if uid:
                issued = datetime.now(UTC).replace(microsecond=0)
                set_cookie(response, request, UID_COOKIE, uid, issued, year_later(issued))
            else:
                response.delete_cookie(UID_COOKIE, path='/')
            return response
        if action == 'password':
            if set(payload) != {'current_password', 'password'}:
                raise ValueError('请填写原密码和新密码。')
            await run_in_threadpool(accounts.change_password, token, payload['current_password'], payload['password'])
        else:
            if payload:
                raise ValueError('请求格式无效。')
            await run_in_threadpool(accounts.logout, token)
        notify_logout(request)
        return clear_cookies(JSONResponse({'ok': True}))
    except UidExists as exc:
        return JSONResponse({'error': str(exc)}, status_code=409)
    except UidNotOwned as exc:
        return JSONResponse({'error': str(exc)}, status_code=403)
    except LoginThrottled as exc:
        return JSONResponse({'error': str(exc)}, status_code=429, headers={'Retry-After': '60'})
    except (ValueError, UnicodeError) as exc:
        return JSONResponse({'error': str(exc) or '请求格式错误。'}, status_code=400)
