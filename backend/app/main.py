from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import task

app = FastAPI(title="Mini K-Hub Plan API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health_check():
    return {"status": "ok"}

app.include_router(task.router, prefix="/api/v1/tasks", tags=["Tasks"])