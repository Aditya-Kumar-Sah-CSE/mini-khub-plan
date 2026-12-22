import time
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.api.routes import (
    activity_settings,
    auth,
    client_access,
    features,
    infrastructure,
    monitoring,
    payments,
    projects,
    task,
    templates,
)
from app.core.config import settings
from app.core.security import require_developer_auth

app = FastAPI(title="BuildFlow — Mini K-Hub Plan API")

raw_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
allow_origins = raw_origins or ["*"]

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Server-Timing", "X-Response-Time-Ms"],
)


@app.middleware("http")
async def add_timing_headers(request: Request, call_next):
    t0 = time.perf_counter()
    response = await call_next(request)
    dur_ms = (time.perf_counter() - t0) * 1000
    response.headers["Server-Timing"] = f"app;dur={dur_ms:.1f}"
    response.headers["X-Response-Time-Ms"] = f"{dur_ms:.1f}"
    return response


@app.get("/")
def root_status():
    return {"status": "ok", "service": "BuildFlow API", "docs": "/docs"}


@app.get("/health")
def health_check():
    return {"status": "ok"}


dev_auth = [Depends(require_developer_auth)]

app.include_router(auth.router, prefix="/api/v1", tags=["Auth"])
app.include_router(task.router, prefix="/api/v1/tasks", tags=["Tasks"], dependencies=dev_auth)
app.include_router(projects.router, prefix="/api/v1", tags=["Projects"], dependencies=dev_auth)
app.include_router(features.router, prefix="/api/v1", tags=["Features"], dependencies=dev_auth)
app.include_router(payments.router, prefix="/api/v1", tags=["Payments"], dependencies=dev_auth)
app.include_router(
    activity_settings.router, prefix="/api/v1", tags=["Activity & Settings"], dependencies=dev_auth
)
# Public client portal routes stay open; share-link management routes enforce require_developer_auth individually
app.include_router(client_access.router, prefix="/api/v1", tags=["Client Workspace"])
# GET /templates stays readable for Client Portal IDEA selector; mutating template routes enforce require_developer_auth
app.include_router(templates.router, prefix="/api/v1", tags=["Feature Templates"])
app.include_router(
    infrastructure.router,
    prefix="/api/v1",
    tags=["Infrastructure & Cost"],
    dependencies=dev_auth,
)
# Public token-scoped & strictly redacted client infrastructure report
app.include_router(
    infrastructure.client_router,
    prefix="/api/v1",
    tags=["Client Infrastructure Report"],
)
# Phase 1 Unified Monitoring & Observability (dev_auth protected)
app.include_router(
    monitoring.router,
    prefix="/api/v1",
    tags=["Monitoring & Observability"],
    dependencies=dev_auth,
)
