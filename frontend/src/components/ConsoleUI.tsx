import { AlertCircle, Layers3, RefreshCw } from 'lucide-react';
import { human } from '@/lib/types';

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <Layers3 size={22} />
      </span>
      <span>
        DocuFlow <small>Agent OS</small>
      </span>
    </div>
  );
}

export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children ? <div className="actions">{children}</div> : null}
    </div>
  );
}

export function LoadState({
  loading,
  error,
  reload,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
}) {
  if (error) {
    return (
      <div role="alert" className="status-box error">
        <AlertCircle size={18} />
        <span>{error}</span>
        <button className="secondary" onClick={reload}>
          <RefreshCw size={14} />
          Retry
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div role="status" aria-label="Loading records…" className="skeleton-stack">
        <div className="skeleton-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      </div>
    );
  }
  return null;
}

export function Tag({ value }: { value: string }) {
  const tone = /^(success|completed|reviewed|healthy|approved|qualified|won|true)$/i.test(value)
    ? 'positive'
    : /^(pending|paused|paused_for_approval|unverified|review_required|contacted|site_visit_scheduled|negotiation|deterministic|demo|simulated)$/i.test(
        value
      )
    ? 'waiting'
    : /^(failed|failure|rejected|expired|unhealthy|cancelled|lost|unconfigured|high|urgent)$/i.test(value)
    ? 'negative'
    : '';
  return <span className={'tag ' + tone}>{human(value)}</span>;
}

export function DemoBadge() {
  return <span className="tag demo">DEMO</span>;
}

export function Json({ value }: { value: unknown }) {
  return <pre className="code">{JSON.stringify(value, null, 2)}</pre>;
}
