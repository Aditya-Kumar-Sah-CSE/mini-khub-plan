from datetime import datetime, timezone
from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.sql import func

from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class MonitoringRateLimitBucket(Base):
    """Shared DB-backed rate-limit hits table for multi-worker deployments."""

    __tablename__ = "monitoring_rate_limit_buckets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    bucket_key = Column(String(180), nullable=False, index=True)
    hit_at = Column(DateTime, nullable=False, default=_utcnow, index=True)

    __table_args__ = (
        Index("idx_mon_rl_key_hit", bucket_key, hit_at),
    )


class ProjectMonitoringConnection(Base):
    """Per-project monitoring/observability provider connection.

    Reuses infrastructure_provider_catalog for provider metadata and
    app.core.secrets (Fernet) for credential encryption at rest.
    """

    __tablename__ = "project_monitoring_connections"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_id = Column(
        Integer,
        ForeignKey("infrastructure_provider_catalog.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    provider_code = Column(String(60), nullable=False, index=True)
    environment = Column(String(20), nullable=False, default="prod", index=True)
    display_name = Column(String(140), nullable=False)
    base_url = Column(String(500), nullable=True)
    external_org = Column(String(160), nullable=True)
    external_project_id = Column(String(160), nullable=True)
    service_name = Column(String(160), nullable=True)
    encrypted_credentials = Column(Text, nullable=True)
    credentials_configured = Column(Boolean, nullable=False, default=False)
    credentials_updated_at = Column(DateTime, nullable=True)
    ingest_token_hash = Column(String(128), nullable=True, index=True)
    ingest_token_prefix = Column(String(24), nullable=True)
    ingest_token_revoked_at = Column(DateTime, nullable=True)
    status = Column(String(30), nullable=False, default="not_configured")
    poll_interval_minutes = Column(Integer, nullable=False, default=15)
    last_sync_at = Column(DateTime, nullable=True)
    last_error = Column(Text, nullable=True)
    capabilities_json = Column(JSON, nullable=False, default=dict)
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    __table_args__ = (
        Index("idx_mon_conn_proj_env", project_id, environment, provider_code),
    )


class MonitoringMetricPoint(Base):
    """Bounded, normalized time-series aggregates from real connected sources."""

    __tablename__ = "monitoring_metric_points"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_code = Column(String(60), nullable=False)
    environment = Column(String(20), nullable=False, default="prod")
    service_name = Column(String(160), nullable=True)
    metric_name = Column(String(80), nullable=False, index=True)
    value = Column(Numeric(18, 4), nullable=False)
    unit = Column(String(30), nullable=True)
    is_sampled = Column(Boolean, nullable=False, default=False)
    sample_rate = Column(Numeric(6, 4), nullable=True)
    labels_json = Column(JSON, nullable=False, default=dict)
    source_ref = Column(String(500), nullable=True)
    recorded_at = Column(DateTime, nullable=False, default=_utcnow, index=True)

    __table_args__ = (
        Index("idx_mon_metric_proj_env_name_ts", project_id, environment, metric_name, recorded_at),
    )


class MonitoringDeployment(Base):
    __tablename__ = "monitoring_deployments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_code = Column(String(60), nullable=False)
    environment = Column(String(20), nullable=False, default="prod")
    service_name = Column(String(160), nullable=True)
    external_deploy_id = Column(String(160), nullable=False)
    commit_sha = Column(String(80), nullable=True, index=True)
    commit_message = Column(Text, nullable=True)
    branch = Column(String(120), nullable=True)
    release_tag = Column(String(120), nullable=True, index=True)
    status = Column(String(30), nullable=False, default="unknown")
    url = Column(String(500), nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    deployed_at = Column(DateTime, nullable=False, default=_utcnow, index=True)
    raw_source_url = Column(String(500), nullable=True)
    metadata_json = Column(JSON, nullable=False, default=dict)

    __table_args__ = (
        UniqueConstraint("connection_id", "external_deploy_id", name="uq_mon_deploy_conn_ext"),
        Index("idx_mon_deploy_proj_env_ts", project_id, environment, deployed_at),
    )


class MonitoringIncident(Base):
    __tablename__ = "monitoring_incidents"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_code = Column(String(60), nullable=False)
    environment = Column(String(20), nullable=False, default="prod")
    service_name = Column(String(160), nullable=True)
    external_id = Column(String(160), nullable=False)
    incident_type = Column(String(30), nullable=False, default="error")
    severity = Column(String(20), nullable=False, default="warning")
    status = Column(String(20), nullable=False, default="open", index=True)
    title = Column(String(250), nullable=False)
    message = Column(Text, nullable=True)
    affected_users = Column(Integer, nullable=True)
    event_count = Column(Integer, nullable=True)
    release_tag = Column(String(120), nullable=True)
    first_seen_at = Column(DateTime, nullable=False, default=_utcnow)
    last_seen_at = Column(DateTime, nullable=False, default=_utcnow, index=True)
    resolved_at = Column(DateTime, nullable=True)
    linked_task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    source_url = Column(String(500), nullable=True)

    __table_args__ = (
        UniqueConstraint("connection_id", "external_id", name="uq_mon_incident_conn_ext"),
        Index("idx_mon_inc_proj_env_status", project_id, environment, status),
    )


class MonitoringLogEntry(Base):
    """Bounded recent log excerpt cache — never mirrors full Loki streams."""

    __tablename__ = "monitoring_log_entries"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_code = Column(String(60), nullable=False)
    environment = Column(String(20), nullable=False, default="prod")
    service_name = Column(String(160), nullable=True)
    level = Column(String(20), nullable=False, default="info", index=True)
    message = Column(Text, nullable=False)
    trace_id = Column(String(100), nullable=True, index=True)
    attributes_json = Column(JSON, nullable=False, default=dict)
    logged_at = Column(DateTime, nullable=False, default=_utcnow, index=True)

    __table_args__ = (
        Index("idx_mon_logs_proj_env_ts", project_id, environment, logged_at),
    )


class MonitoringTrace(Base):
    """Bounded distributed trace summaries — never mirrors full Tempo storage."""

    __tablename__ = "monitoring_traces"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider_code = Column(String(60), nullable=False)
    environment = Column(String(20), nullable=False, default="prod")
    service_name = Column(String(160), nullable=True)
    trace_id = Column(String(100), nullable=False, index=True)
    root_span_name = Column(String(200), nullable=True)
    http_method = Column(String(16), nullable=True)
    http_route = Column(String(250), nullable=True)
    http_status = Column(Integer, nullable=True)
    duration_ms = Column(Numeric(12, 2), nullable=True)
    db_duration_ms = Column(Numeric(12, 2), nullable=True)
    span_count = Column(Integer, nullable=False, default=1)
    is_error = Column(Boolean, nullable=False, default=False)
    is_sampled = Column(Boolean, nullable=False, default=True)
    sample_rate = Column(Numeric(6, 4), nullable=True)
    spans_json = Column(JSON, nullable=False, default=list)
    started_at = Column(DateTime, nullable=False, default=_utcnow, index=True)

    __table_args__ = (
        UniqueConstraint("connection_id", "trace_id", name="uq_mon_trace_conn_tid"),
        Index("idx_mon_traces_proj_env_ts", project_id, environment, started_at),
    )


class MonitoringProductAnalytics(Base):
    __tablename__ = "monitoring_product_analytics"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    connection_id = Column(
        Integer,
        ForeignKey("project_monitoring_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    environment = Column(String(20), nullable=False, default="prod")
    window_label = Column(String(20), nullable=False, default="24h")
    visitors = Column(Integer, nullable=True)
    active_users = Column(Integer, nullable=True)
    sessions = Column(Integer, nullable=True)
    total_events = Column(Integer, nullable=True)
    top_events_json = Column(JSON, nullable=False, default=list)
    retention_json = Column(JSON, nullable=False, default=dict)
    fetched_at = Column(DateTime, nullable=False, default=_utcnow, index=True)


class MonitoringCorrelation(Base):
    __tablename__ = "monitoring_correlations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    environment = Column(String(20), nullable=False, default="prod")
    correlation_type = Column(String(50), nullable=False)
    confidence = Column(String(20), nullable=False, default="weak")
    title = Column(String(250), nullable=False)
    evidence_summary = Column(Text, nullable=False)
    evidence_json = Column(JSON, nullable=False, default=dict)
    clock_skew_tolerance_seconds = Column(Integer, nullable=False, default=120)
    sampling_note = Column(Text, nullable=True)
    window_start = Column(DateTime, nullable=False)
    window_end = Column(DateTime, nullable=False)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    __table_args__ = (
        Index("idx_mon_corr_proj_env_ts", project_id, environment, window_start),
    )

