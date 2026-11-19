import os
import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from app.common.config import ROOT
from app.common.storage import StoreError
from app.services.trophies.catalog import Catalog
from app.services.users.store import AccessDenied, UserStore
from app.services.users.profiles import Profiles
from app.services.trophies.progress import TrophyProgress
from app.services.matrix.catalog import MatrixCatalog
from app.services.matrix.plans import MatrixPlans
from app.services.matrix.roster import MatrixRoster
from app.services.convene.catalog import ConveneCatalog
from app.services.resonators.catalog import ResonatorCatalog
from app.services.data.version import DataVersion
from app.services.sync.events import UpdateEvents
from app.services.access.policy import access_redirect, register_access
from app.services.access.accounts import Accounts
from app.routers.registry import include_routers


@asynccontextmanager
async def lifespan(app):
    async def clear_expired():
        try:
            await run_in_threadpool(app.state.accounts.clear_expired)
        except (OSError, StoreError, ValueError):
            logging.getLogger(__name__).error('无法清理过期登录凭证，请检查用户配置。')

    async def cleanup():
        while True:
            await asyncio.sleep(3600)
            await clear_expired()

    await clear_expired()
    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def create_app(data_dir=None, save_dir=None, static_dir=None):
    app = FastAPI(title='鸣潮工具', docs_url=None, redoc_url=None, openapi_url=None,
                  redirect_slashes=False, lifespan=lifespan)
    data_dir = Path(data_dir or os.environ.get('DATA_DIR', ROOT / 'data'))
    data_dir.mkdir(parents=True, exist_ok=True)
    json_dir = data_dir / 'json'
    app.state.data_version = DataVersion(json_dir / 'common/version.json')
    save_dir = Path(save_dir or os.environ.get('SAVE_DIR', ROOT / 'save'))
    app.state.static_dir = Path(static_dir or ROOT / 'app/static').resolve()
    app.state.images_dir = (data_dir / 'images').resolve()
    app.state.catalog = Catalog(json_dir / 'trophy.json')
    app.state.catalog.load()
    app.state.users = UserStore(save_dir)
    app.state.accounts = Accounts(app.state.users)
    app.state.profiles = Profiles(app.state.users)
    app.state.trophies = TrophyProgress(app.state.profiles, app.state.catalog)
    app.state.resonators = ResonatorCatalog(json_dir / 'common/resonators.json')
    app.state.matrix = MatrixCatalog(json_dir / 'endstate-matrix.json', app.state.resonators)
    app.state.convene = ConveneCatalog(json_dir / 'resonator-convene.json', app.state.resonators)
    app.state.matrix_plans = MatrixPlans(app.state.profiles, app.state.matrix)
    app.state.matrix_roster = MatrixRoster(app.state.profiles, app.state.matrix)
    app.state.events = UpdateEvents()

    async def storage_error(request: Request, exc):
        return JSONResponse({'error': '无法读取或保存本地数据。'}, status_code=503)

    async def access_denied(request: Request, exc):
        return access_redirect()

    app.add_exception_handler(AccessDenied, access_denied)
    app.add_exception_handler(StoreError, storage_error)
    app.add_exception_handler(OSError, storage_error)
    register_access(app)
    include_routers(app)
    return app
