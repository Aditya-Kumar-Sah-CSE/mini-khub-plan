from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.core.security import (
    create_developer_token,
    enforce_login_rate_limit,
    extract_bearer_token,
    is_admin_auth_enabled,
    verify_admin_password,
    verify_developer_token,
)

router = APIRouter()


class LoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=256)


class AuthStatusResponse(BaseModel):
    auth_required: bool
    authenticated: bool


class LoginResponse(BaseModel):
    token: str
    expires_at: Optional[str] = None
    auth_required: bool


@router.get("/auth/status", response_model=AuthStatusResponse)
def get_auth_status(request: Request):
    if not is_admin_auth_enabled():
        return AuthStatusResponse(auth_required=False, authenticated=True)
    token = extract_bearer_token(request)
    return AuthStatusResponse(
        auth_required=True,
        authenticated=verify_developer_token(token),
    )


@router.post(
    "/auth/login",
    response_model=LoginResponse,
    dependencies=[Depends(enforce_login_rate_limit)],
)
def developer_login(payload: LoginRequest):
    if not is_admin_auth_enabled():
        return LoginResponse(token="", expires_at=None, auth_required=False)
    if not verify_admin_password(payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password. Please try again.",
        )
    token, expires_at = create_developer_token()
    return LoginResponse(
        token=token,
        expires_at=expires_at.isoformat(),
        auth_required=True,
    )


@router.post("/auth/logout")
def developer_logout():
    return {"ok": True}

