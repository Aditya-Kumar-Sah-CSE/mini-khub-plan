import React from 'react';
import {
  Activity,
  BarChart3,
  Bug,
  Cloud,
  Database,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  Radar,
  Server,
  TrainFront,
  Triangle,
  Waypoints,
} from 'lucide-react';

interface IconSpec {
  icon: React.ComponentType<{ className?: string }>;
  cls: string;
}

const PROVIDER_ICON_MAP: Record<string, IconSpec> = {
  github: { icon: GitBranch, cls: 'bg-primary text-on-primary' },
  vercel: { icon: Triangle, cls: 'bg-primary text-on-primary' },
  render: { icon: Server, cls: 'bg-secondary-container text-on-secondary-container' },
  railway: { icon: TrainFront, cls: 'bg-surface-container-high text-on-surface' },
  sentry: { icon: Bug, cls: 'bg-error-container text-on-error-container' },
  opentelemetry: { icon: Waypoints, cls: 'bg-secondary-container text-on-secondary-container' },
  grafana_cloud: { icon: Gauge, cls: 'bg-warning-container text-on-warning-container' },
  prometheus: { icon: Activity, cls: 'bg-error-container/70 text-on-error-container' },
  loki: { icon: FileText, cls: 'bg-warning-container/70 text-on-warning-container' },
  tempo: { icon: Radar, cls: 'bg-secondary-container text-on-secondary-container' },
  posthog: { icon: BarChart3, cls: 'bg-surface-container-high text-on-surface' },
  uptime_kuma: { icon: Globe, cls: 'bg-success-container text-on-success-container' },
  aws_ec2: { icon: Cloud, cls: 'bg-warning-container text-on-warning-container' },
  gcp_cloud_run: { icon: Cloud, cls: 'bg-secondary-container text-on-secondary-container' },
  azure_app_service: { icon: Database, cls: 'bg-secondary-container text-on-secondary-container' },
};

export const ProviderIcon: React.FC<{ code: string; size?: 'sm' | 'md' }> = ({
  code,
  size = 'md',
}) => {
  const spec = PROVIDER_ICON_MAP[code] ?? {
    icon: Server,
    cls: 'bg-surface-container-high text-on-surface-variant',
  };
  const Icon = spec.icon;
  const boxCls = size === 'sm' ? 'w-7 h-7 rounded' : 'w-9 h-9 rounded-lg';
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <span className={`${boxCls} ${spec.cls} inline-flex items-center justify-center shrink-0`}>
      <Icon className={iconCls} aria-hidden="true" />
    </span>
  );
};

