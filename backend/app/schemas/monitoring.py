from typing import Literal, Optional
from pydantic import BaseModel, Field

EnvironmentType = Literal["prod", "staging", "dev"]
TimeRangeType = Literal["1h", "24h", "7d", "30d", "90d"]


class MonitoringConnectionCreate(BaseModel):
    provider_code: str = Field(..., min_length=2, max_length=60)
    environment: EnvironmentType = "prod"
    display_name: str = Field(..., min_length=1, max_length=140)
    base_url: Optional[str] = Field(None, max_length=500)
    external_org: Optional[str] = Field(None, max_length=160)
    external_project_id: Optional[str] = Field(None, max_length=160)
    service_name: Optional[str] = Field(None, max_length=160)
    poll_interval_minutes: int = Field(default=15, ge=1, le=1440)
    credentials: Optional[dict[str, str]] = None
    enabled: bool = True


class MonitoringConnectionUpdate(BaseModel):
    display_name: Optional[str] = Field(None, min_length=1, max_length=140)
    environment: Optional[EnvironmentType] = None
    base_url: Optional[str] = Field(None, max_length=500)
    external_org: Optional[str] = Field(None, max_length=160)
    external_project_id: Optional[str] = Field(None, max_length=160)
    service_name: Optional[str] = Field(None, max_length=160)
    poll_interval_minutes: Optional[int] = Field(None, ge=1, le=1440)
    credentials: Optional[dict[str, str]] = None
    enabled: Optional[bool] = None

