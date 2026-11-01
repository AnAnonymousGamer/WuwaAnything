import secrets
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, Response
from app.common.config import CSP, TOKEN
from app.services.access.policy import ACCESS_PATH, access_redirect, same_origin

router = APIRouter()


@router.api_route(ACCESS_PATH, methods=['GET', 'HEAD'])
def access_key(request: Request):
    nonce = secrets.token_urlsafe(24)
    assets = request.app.state.static_dir
    template = (assets / 'access/html/index.html').read_text(encoding='utf-8')
    # Keep the registration page self-contained; its resources also require access.
    template = template.replace('ACCESS_CSS', (assets / 'access/css/access.css').read_text(encoding='utf-8'))
    template = template.replace('ACCESS_JS', (assets / 'access/js/access.js').read_text(encoding='utf-8'))
    html = (template.replace('NONCE', nonce).replace('SESSION_ID', request.state.session_id)
            .replace('ACCESS_REGISTERED', 'true' if request.state.registered else 'false'))
    csp = CSP.replace("script-src 'self'", f"script-src 'nonce-{nonce}'").replace(
        "style-src 'self'", f"style-src 'nonce-{nonce}'")
    return HTMLResponse(html, headers={'Content-Security-Policy': csp})


@router.post(ACCESS_PATH)
def select_browser_key(request: Request):
    token = request.headers.get('x-session-id', '')
    if not same_origin(request) or not TOKEN.fullmatch(token):
        return access_redirect()
    return Response(status_code=204)
