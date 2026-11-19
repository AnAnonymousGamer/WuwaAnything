from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, RedirectResponse

router = APIRouter()
PAGES = {
    '/': 'home/html/index.html',
    '/trophy': 'trophy/html/index.html',
    '/endstate-matrix': 'matrix/html/index.html',
    '/resonator-convene/history': 'resonator-convene/html/index.html',
    '/resonator-convene/countdown': 'resonator-convene/html/index.html',
    '/resonator-convene/up-count': 'resonator-convene/html/index.html',
}


@router.api_route('/resonator-convene', methods=['GET', 'HEAD'])
def convene_index():
    return RedirectResponse('/resonator-convene/history', status_code=307)


@router.api_route('/', methods=['GET', 'HEAD'])
@router.api_route('/trophy', methods=['GET', 'HEAD'])
@router.api_route('/endstate-matrix', methods=['GET', 'HEAD'])
@router.api_route('/resonator-convene/history', methods=['GET', 'HEAD'])
@router.api_route('/resonator-convene/countdown', methods=['GET', 'HEAD'])
@router.api_route('/resonator-convene/up-count', methods=['GET', 'HEAD'])
def page(request: Request):
    body = (request.app.state.static_dir / PAGES[request.url.path]).read_bytes()
    metadata = request.app.state.data_version.metadata(request.url.path.split('/')[1] or None)
    directives = {part.strip().lower() for part in request.headers.get('cache-control', '').split(',')}
    force = bool(directives & {'no-cache', 'no-store'}) or request.headers.get('pragma', '').lower() == 'no-cache'
    values = {**{'data-' + key: value for key, value in metadata.items()}, 'reload-data': str(force).lower()}
    tags = ''.join(f'<meta name="{key}" content="{value}">' for key, value in values.items())
    tags += (f'<meta name="username" content="{request.state.username}">'
             f'<meta name="user-uid" content="{request.state.uid or ""}">'
             '<script defer src="/static/shared/js/account.js"></script>')
    body = body.replace(b'</head>', (tags + '</head>').encode())
    return HTMLResponse(body, headers={
        'X-Data-Version': metadata['version'], 'X-Data-Revision': metadata['revision'],
        'X-Reload-Data': values['reload-data'],
    })
