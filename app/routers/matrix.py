import json
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from app.services.access.policy import same_origin
from app.services.matrix.plans import PlanConflict
from app.services.matrix.roster import RosterConflict
from app.services.sync.events import event_response

router = APIRouter(prefix='/endstate-matrix/api')


@router.get('/events')
async def events(request: Request):
    return await event_response(request, 'matrix')


@router.get('/catalog')
def catalog(request: Request):
    state = request.app.state
    return {**state.matrix.load(), **state.data_version.metadata('endstate-matrix')}


@router.get('/plans')
def plans(request: Request):
    state = request.app.state
    return {**state.matrix_plans.load(request.state.auth_token, request.state.uid), **state.data_version.metadata('endstate-matrix', 'data_')}


@router.post('/plans')
async def save_plans(request: Request):
    return await save_matrix(request, request.app.state.matrix_plans.update)


@router.post('/roster')
async def save_roster(request: Request):
    return await save_matrix(request, request.app.state.matrix_roster.update)


@router.post('/rover-gender')
async def save_rover_gender(request: Request):
    return await save_matrix(request, request.app.state.matrix_roster.update_rover_gender)


async def save_matrix(request: Request, update):
    if not same_origin(request):
        return JSONResponse({'error': '不允许跨站请求。'}, status_code=403)
    if request.headers.get('content-type', '').split(';')[0].strip() != 'application/json':
        return JSONResponse({'error': '请使用 application/json。'}, status_code=415)
    try:
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > 2_000_000:
                return JSONResponse({'error': '配队文件不能超过 2 MB。'}, status_code=413)
        result = await run_in_threadpool(update, request.state.auth_token, request.state.uid, json.loads(body))
        result = result if result is not None else await run_in_threadpool(request.app.state.matrix_plans.load, request.state.auth_token, request.state.uid)
        result.update(request.app.state.data_version.metadata('endstate-matrix', 'data_'))
        request.app.state.events.publish(result['uid'], 'matrix')
        return result
    except PlanConflict as exc:
        return JSONResponse({'error': str(exc), 'code': 'plans_changed'}, status_code=409)
    except RosterConflict as exc:
        return JSONResponse({'error': str(exc), 'code': 'roster_changed'}, status_code=409)
    except (ValueError, UnicodeError) as exc:
        return JSONResponse({'error': str(exc)}, status_code=400)
