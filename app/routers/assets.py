import re
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response

router = APIRouter()


@router.get('/cache-worker.js')
def cache_worker(request: Request):
    body = (request.app.state.static_dir / 'shared/js/cache-worker.js').read_bytes()
    return Response(body, media_type='application/javascript', headers={'Service-Worker-Allowed': '/'})


def file_response(path, root, images_only=False):
    target = (root / path).resolve()
    if (not re.fullmatch(r'[\w./·-]+', path) or '..' in path or path.endswith('/')
            or not target.is_relative_to(root) or not target.is_file() or target.suffix == '.html'
            or (images_only and target.suffix not in {'.png', '.jpg'})):
        raise HTTPException(status_code=404)
    headers = {'Cache-Control': 'private, max-age=2147483647, immutable'}
    response = FileResponse(target, stat_result=target.stat(), headers=headers)
    del response.headers['etag']
    del response.headers['last-modified']
    return response


@router.api_route('/static/{path:path}', methods=['GET', 'HEAD'])
def asset(path: str, request: Request):
    return file_response(path, request.app.state.static_dir)


@router.api_route('/images/{path:path}', methods=['GET', 'HEAD'])
def image(path: str, request: Request):
    return file_response(path, request.app.state.images_dir, images_only=True)
