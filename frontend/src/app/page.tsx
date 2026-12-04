"use client";

import { useCallback, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Database,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useResource } from '@/lib/useResource';
import { localTime, message, type Provider } from '@/lib/types';
import { DemoBadge, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { useProfile } from '@/components/ConsoleShell';

export default function OverviewPage() {
  const profile = useProfile();
  const { data, error, loading, reload } = useResource(api.dashboard.getMetrics);
  const [checkedProvider, setCheckedProvider] = useState<Provider | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [actionError, setActionError] = useState('');
  const [seedingDemo, setSeedingDemo] = useState(false);

  const runProviderCheck = useCallback(async () => {
    try {
      setCheckingProvider(true);
      setActionError('');
      const res = await api.dashboard.checkProvider();
      setCheckedProvider(res);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setCheckingProvider(false);
    }
  }, []);

  const loadDemoRecords = useCallback(async () => {
    try {
      setSeedingDemo(true);
      setActionError('');
      await api.demo.seed(100);
      reload();
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSeedingDemo(false);
    }
  }, [reload]);

  const m = data?.metrics || {};
  const provider = checkedProvider || data?.ai_provider;
  const demoSummary = data?.demo_summary;
  const isEmpty =
    Boolean(data) &&
    (m.total_leads || 0) === 0 &&
    (m.total_documents || 0) === 0 &&
    (m.agent_runs || 0) === 0;
  const canManageDemo = ['owner', 'admin'].includes(profile.current_organization.role);

  const statusBreakdown = data?.lead_status_breakdown || {};
  const statusEntries = Object.entries(statusBreakdown);
  const maxStatusCount = Math.max(1, ...statusEntries.map(([, c]) => c));

  return (
    <div className="stack">
      <PageTitle
        title="Overview"
        description="Live operational posture across document intelligence, human approvals, CRM leads, and verified AI execution."
      >
        {data?.generated_at ? (
          <span className="muted">Updated {localTime(data.generated_at)}</span>
        ) : null}
        <button className="secondary" onClick={reload} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
        <Link href="/workspace" className="primary">
          <WorkflowIcon size={15} />
          Open workspace
        </Link>
      </PageTitle>

      <LoadState loading={loading} error={error} reload={reload} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

      {data ? (
        <>
          {demoSummary?.has_demo_records ? (
            <div className="banner banner-demo">
              <div className="section-head">
                <div>
                  <strong>
                    {demoSummary.all_demo_records
                      ? 'DEMO DATA — SYNTHETIC RECORDS'
                      : 'MIXED WORKSPACE — SYNTHETIC DEMO & REAL RECORDS'}
                  </strong>
                  <div className="muted">
                    Showing {demoSummary.demo_leads} labeled synthetic demo leads and {demoSummary.real_leads} real CRM leads.
                    Simulated demo runs never execute external actions.
                  </div>
                </div>
                <Link href="/settings" className="secondary">
                  Manage demo data
                </Link>
              </div>
            </div>
          ) : null}

          {isEmpty ? (
            <section className="panel signature stack">
              <div className="section-head">
                <div>
                  <h2>Workspace ready for first intake</h2>
                  <p>
                    No leads, documents, or workflows exist in {profile.current_organization.name} yet.
                    Upload a property inquiry document or load the isolated synthetic demo dataset to explore at scale.
                  </p>
                </div>
                <div className="actions">
                  <Link href="/documents" className="primary">
                    <FileText size={15} />
                    Upload inquiry
                  </Link>
                  {canManageDemo ? (
                    <button className="secondary" onClick={loadDemoRecords} disabled={seedingDemo}>
                      <Database size={15} />
                      {seedingDemo ? 'Loading 100 sample records…' : 'Load 100 synthetic leads'}
                    </button>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          <section className="metrics" aria-label="Dashboard metrics">
            <div className="metric">
              <Users size={18} />
              <strong>{m.total_leads ?? 0}</strong>
              <span>Total leads</span>
            </div>
            <div className="metric">
              <Sparkles size={18} />
              <strong>{m.new_leads ?? m.new_inquiries ?? 0}</strong>
              <span>New inquiries</span>
            </div>
            <div className="metric">
              <CheckCircle2 size={18} />
              <strong>{m.qualified_leads ?? 0}</strong>
              <span>Qualified leads</span>
            </div>
            <div className="metric">
              <FileText size={18} />
              <strong>{m.documents_processed ?? 0}</strong>
              <span>Documents processed ({m.total_documents ?? 0} total)</span>
            </div>
            <div className="metric">
              <ClipboardCheck size={18} />
              <strong>{m.pending_approvals ?? 0}</strong>
              <span>Pending approvals</span>
            </div>
            <div className="metric">
              <WorkflowIcon size={18} />
              <strong>{m.agent_runs ?? 0}</strong>
              <span>Agent runs ({m.workflows_running ?? 0} running)</span>
            </div>
            <div className="metric">
              <Activity size={18} />
              <strong>{m.completed_workflows ?? 0}</strong>
              <span>Completed runs ({m.failed_workflows ?? 0} failed)</span>
            </div>
            <div className="metric">
              <ShieldCheck size={18} />
              <strong>{m.verified_operations ?? 0}</strong>
              <span>Verified execution receipts</span>
            </div>
          </section>

          <div className="grid-two">
            <section className="panel stack">
              <div className="section-head">
                <h2>Active AI provider</h2>
                {provider ? <Tag value={provider.status || 'unverified'} /> : null}
              </div>
              <div className="data-list">
                <div className="data-row">
                  <div>
                    <strong>Provider adapter</strong>
                    <small>{provider?.infrastructure || 'Server-side inference boundary'}</small>
                  </div>
                  <span className="mono">{provider?.name || 'unavailable'}</span>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Configured model</strong>
                    <small>Checked: {provider?.checked_at ? localTime(provider.checked_at) : 'Not probed yet'}</small>
                  </div>
                  <span className="mono break">{provider?.model || 'Not configured'}</span>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Live verification</strong>
                    <small>{provider?.error || 'Credentials stay strictly server-side.'}</small>
                  </div>
                  <Tag value={provider?.verified ? 'approved' : provider?.status || 'unverified'} />
                </div>
              </div>
              <div className="actions">
                <button className="secondary" onClick={runProviderCheck} disabled={checkingProvider}>
                  <Cpu size={14} />
                  {checkingProvider ? 'Checking provider…' : 'Test provider connectivity'}
                </button>
                <Link href="/settings" className="text-button">
                  Provider settings <ArrowRight size={14} />
                </Link>
              </div>
            </section>

            <section className="panel stack">
              <div className="section-head">
                <h2>Lead status breakdown</h2>
                <Link href="/crm" className="text-button">
                  View CRM leads <ArrowRight size={14} />
                </Link>
              </div>
              {statusEntries.length === 0 ? (
                <p className="empty">No persisted leads in this organization yet.</p>
              ) : (
                <div className="stack">
                  {statusEntries.map(([status, count]) => (
                    <div key={status} className="bar-row">
                      <div className="bar-head">
                        <span>{status.replace(/_/g, ' ')}</span>
                        <strong className="mono">{count}</strong>
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: `${Math.max(4, Math.round((count / maxStatusCount) * 100))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid-two">
            <section className="panel stack">
              <div className="section-head">
                <h2>Recent CRM leads</h2>
                <Link href="/crm" className="text-button">
                  Open CRM <ArrowRight size={14} />
                </Link>
              </div>
              {(data.recent_leads || []).length === 0 ? (
                <p className="empty">No CRM leads recorded yet.</p>
              ) : (
                <div className="data-list">
                  {(data.recent_leads || []).map((lead) => (
                    <div key={lead.id} className="data-row">
                      <div>
                        <strong>
                          {lead.contact_name} {lead.is_demo ? <DemoBadge /> : null}
                        </strong>
                        <small>
                          {lead.preferred_location || 'Location unspecified'} · {lead.budget_range || 'Budget TBD'}
                        </small>
                      </div>
                      <Tag value={lead.status} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel stack">
              <div className="section-head">
                <h2>Recent audit trail</h2>
                <Link href="/audit" className="text-button">
                  Audit explorer <ArrowRight size={14} />
                </Link>
              </div>
              {(data.recent_activities || []).length === 0 ? (
                <p className="empty">No audit events recorded yet.</p>
              ) : (
                <div className="data-list">
                  {(data.recent_activities || []).slice(0, 6).map((ev) => (
                    <div key={ev.id} className="data-row">
                      <div>
                        <strong className="caps">
                          {ev.action_type.replace(/_/g, ' ')} {ev.is_demo ? <DemoBadge /> : null}
                        </strong>
                        <small>{localTime(ev.timestamp)}</small>
                      </div>
                      <Tag value={ev.outcome} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
