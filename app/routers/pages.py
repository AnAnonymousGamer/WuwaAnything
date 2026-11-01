from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse

router = APIRouter()
PAGES = {
    '/': 'home/html/index.html',
    '/trophy': 'trophy/html/index.html',
    '/endstate-matrix': 'matrix/html/index.html',
    '/resonator-convene': 'resonator-convene/html/index.html',
}


@router.api_route('/', methods=['GET', 'HEAD'])
@router.api_route('/trophy', methods=['GET', 'HEAD'])
@router.api_route('/endstate-matrix', methods=['GET', 'HEAD'])
@router.api_route('/resonator-convene', methods=['GET', 'HEAD'])
def page(request: Request):
    body = (request.app.state.static_dir / PAGES[request.url.path]).read_bytes()
    metadata = request.app.state.data_version.metadata(request.url.path.strip('/') or None)
    directives = {part.strip().lower() for part in request.headers.get('cache-control', '').split(',')}
    force = bool(directives & {'no-cache', 'no-store'}) or request.headers.get('pragma', '').lower() == 'no-cache'
    values = {**{'data-' + key: value for key, value in metadata.items()}, 'reload-data': str(force).lower()}
    tags = ''.join(f'<meta name="{key}" content="{value}">' for key, value in values.items())
    body = body.replace(b'</head>', (tags + '</head>').encode())
    return HTMLResponse(body, headers={
        'X-Data-Version': metadata['version'], 'X-Data-Revision': metadata['revision'],
        'X-Reload-Data': values['reload-data'],
    })
