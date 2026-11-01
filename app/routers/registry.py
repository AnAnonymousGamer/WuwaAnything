from .access import router as access_router
from .trophies import router as trophies_router
from .matrix import router as matrix_router
from .convene import router as convene_router
from .pages import router as pages_router
from .assets import router as assets_router


def include_routers(app):
    for router in (access_router, trophies_router, matrix_router, convene_router, pages_router, assets_router):
        app.include_router(router)
