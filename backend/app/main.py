from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    activity_settings,
    client_access,
    features,
    payments,
    projects,
    task,
    templates,
)
from app.core.config import settings

app = FastAPI(title="BuildFlow — Mini K-Hub Plan API")

raw_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
allow_origins = raw_origins or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root_status():
    return {"status": "ok", "service": "BuildFlow API", "docs": "/docs"}


@app.get("/health")
def health_check():
    return {"status": "ok"}


app.include_router(task.router, prefix="/api/v1/tasks", tags=["Tasks"])
app.include_router(projects.router, prefix="/api/v1", tags=["Projects"])
app.include_router(features.router, prefix="/api/v1", tags=["Features"])
app.include_router(payments.router, prefix="/api/v1", tags=["Payments"])
app.include_router(activity_settings.router, prefix="/api/v1", tags=["Activity & Settings"])
app.include_router(client_access.router, prefix="/api/v1", tags=["Client Workspace"])
app.include_router(templates.router, prefix="/api/v1", tags=["Feature Templates"])
