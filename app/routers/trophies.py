import json
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from app.services.access.policy import same_origin
from app.services.sync.events import event_response

router = APIRouter(prefix='/trophy/api')


@router.get('/events')
async def events(request: Request):
    return await event_response(request, 'trophies')


@router.get('/catalog')
def catalog(request: Request):
    state = request.app.state
    return {**state.catalog.load(), **state.data_version.metadata('trophy')}


@router.get('/session')
def session(request: Request):
    state = request.app.state
    result = state.trophies.session(request.state.session_id)
    result.update(state.data_version.metadata('trophy', 'data_'))
    return result


@router.post('/progress')
async def progress(request: Request):
    def error(status, message):
        return JSONResponse({'error': message}, status_code=status)

    if not same_origin(request):
        return error(403, '不允许跨站请求。')
    if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
        return error(415, '请使用 application/json。')
    if not request.headers.get('x-session-id'):
        return error(401, '缺少浏览器 ID。')
    try:
        size = int(request.headers.get('content-length', '0'))
        if size <= 0 or size > 256_000:
            return error(413, '请求大小无效。')
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > 256_000:
                return error(413, '请求大小无效。')
        payload = json.loads(body)
        state = request.app.state
        metadata = state.data_version.metadata('trophy')
        if any(request.headers.get('x-data-' + key, value) != value for key, value in metadata.items()):
            return JSONResponse({'error': '成就资料已更新，正在刷新资料后重试。',
                                 'code': 'catalog_changed'}, status_code=409)
        result = await run_in_threadpool(state.trophies.update, request.state.session_id, payload)
        result.update(state.data_version.metadata('trophy', 'data_'))
        state.events.publish(result['uid'], 'trophies')
        return result
    except (ValueError, UnicodeError) as exc:
        return error(400, str(exc))
