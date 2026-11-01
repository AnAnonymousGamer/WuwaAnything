from fastapi import APIRouter, Request
from app.services.sync.events import event_response

router = APIRouter(prefix='/resonator-convene/api')


@router.get('/events')
async def events(request: Request):
    return await event_response(request, 'convene')


@router.get('/catalog')
def catalog(request: Request):
    state = request.app.state
    return {**state.convene.load(), **state.data_version.metadata('resonator-convene')}


@router.get('/version')
def version(request: Request):
    return request.app.state.data_version.metadata('resonator-convene')
