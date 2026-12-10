from fastapi import APIRouter

from .endpoints import health, live

router = APIRouter()
router.include_router(health.router)

router.include_router(live.router)

