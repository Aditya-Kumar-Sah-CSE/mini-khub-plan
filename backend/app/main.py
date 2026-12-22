import logging
import re
import time
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError, ProgrammingError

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

logger = logging.getLogger("buildflow.api")

DEV_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]


def parse_cors_origins(raw: str) -> list[str]:
    """Parse explicit CORS origins and forbid wildcard '*' when credentials are enabled."""
    origins: list[str] = []
    saw_wildcard = False
    for entry in (raw or "").split(","):
        cleaned = entry.strip().rstrip("/")
        if not cleaned:
            continue
        if cleaned == "*":
            saw_wildcard = True
            continue
        if cleaned not in origins:
            origins.append(cleaned)

    if saw_wildcard:
        logger.warning(
            "CORS_ORIGINS contained wildcard '*' which cannot be used with allow_credentials=True; "
            "ignoring wildcard. Set explicit origins via CORS_ORIGINS (e.g. https://your-app.vercel.app)."
        )
    if not origins:
        logger.warning(
            "No explicit non-wildcard CORS_ORIGINS configured; falling back to local dev origins %s.",
            DEV_CORS_ORIGINS,
        )
        return list(DEV_CORS_ORIGINS)
    return origins


def _extract_missing_table_name(exc: Exception) -> str | None:
    msg = str(getattr(exc, "orig", exc))
    orig_name = type(getattr(exc, "orig", exc)).__name__
    pg_match = re.search(r'relation\s+"([A-Za-z0-9_]+)"\s+does not exist', msg, re.IGNORECASE)
    if pg_match:
        return pg_match.group(1)
    sq_match = re.search(r"no such table:\s*([A-Za-z0-9_]+)", msg, re.IGNORECASE)
    if sq_match:
        return sq_match.group(1)
    if orig_name == "UndefinedTable" or "does not exist" in msg.lower():
        return "unknown"
    return None


app = FastAPI(title="BuildFlow — Mini K-Hub Plan API")

allow_origins = parse_cors_origins(settings.CORS_ORIGINS)

# Starlette applies middleware LIFO (last registered runs outermost).
# Order (innermost -> outermost): GZipMiddleware -> error_and_timing -> CORSMiddleware.
# Keeping error conversion inside CORSMiddleware guarantees 500/503 responses still carry
# Access-Control-Allow-Origin headers instead of appearing as misleading CORS errors.
app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def error_and_timing_middleware(request: Request, call_next):
    t0 = time.perf_counter()
    try:
        response = await call_next(request)
    except (ProgrammingError, OperationalError) as exc:
        logger.exception("Database error while handling %s %s", request.method, request.url.path)
        missing_table = _extract_missing_table_name(exc)
        if missing_table:
            detail = (
                f"Database schema for this module is not migrated yet "
                f"(missing table: {missing_table}). Apply pending additive SQL migrations "
                f"to the configured database before using this page."
            )
            response = JSONResponse(status_code=503, content={"detail": detail})
        else:
            response = JSONResponse(
                status_code=503,
                content={"detail": "Database error while processing request. Check backend logs."},
            )
    except Exception:
        logger.exception("Unhandled error while handling %s %s", request.method, request.url.path)
        response = JSONResponse(
            status_code=500,
            content={"detail": "Internal server error. Check backend server logs for details."},
        )
    dur_ms = (time.perf_counter() - t0) * 1000
    response.headers["Server-Timing"] = f"app;dur={dur_ms:.1f}"
    response.headers["X-Response-Time-Ms"] = f"{dur_ms:.1f}"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
    expose_headers=["Server-Timing", "X-Response-Time-Ms"],
)


@app.get("/")
def root_status():
    return {"status": "ok", "service": "BuildFlow API", "docs": "/docs"}


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/api/v1/health")
def api_health_check():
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
# Phase 1–4 Unified Monitoring & Observability (dev_auth protected)
app.include_router(
    monitoring.router,
    prefix="/api/v1",
    tags=["Monitoring & Observability"],
    dependencies=dev_auth,
)
# Public OTLP/HTTP JSON push receiver (authenticated via per-project SHA-256 ingest token)
app.include_router(
    monitoring.ingest_router,
    prefix="/api/v1",
    tags=["OpenTelemetry Ingest"],
)
