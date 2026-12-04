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
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useResource } from '@/lib/useResource';
import { localTime, message, type AnalyticsQueryResult, type Provider } from '@/lib/types';
import { DemoBadge, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { useProfile } from '@/components/ConsoleShell';
import { DynamicNeuralCore } from '@/components/three/DynamicThree';
import type { CorePipelineState } from '@/components/three/NeuralCore';

export default function OverviewPage() {
  const profile = useProfile();
  const { data, error, loading, reload } = useResource(api.dashboard.getMetrics);
  const [checkedProvider, setCheckedProvider] = useState<Provider | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [actionError, setActionError] = useState('');
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [nlQuestion, setNlQuestion] = useState('How many approvals are pending?');
  const [nlResult, setNlResult] = useState<AnalyticsQueryResult | null>(null);
  const [nlLoading, setNlLoading] = useState(false);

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

  const runAnalyticsQuery = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!nlQuestion.trim()) return;
      try {
        setNlLoading(true);
        setActionError('');
        setNlResult(await api.intelligence.queryAnalytics(nlQuestion.trim()));
      } catch (err) {
        setActionError(message(err));
      } finally {
        setNlLoading(false);
      }
    },
    [nlQuestion]
  );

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

  const coreState: CorePipelineState =
    (m.workflows_running || 0) > 0
      ? 'executing'
      : (m.pending_approvals || 0) > 0
      ? 'paused_for_approval'
      : (m.verified_operations || 0) > 0
      ? 'verified'
      : 'idle';

  return (
    <div className="stack">
      <PageTitle
        title="Overview"
        description="NVIDIA Arctic Intelligence Command Center across document intelligence, human approvals, CRM leads, and verified AI execution."
      >
        {data?.generated_at ? <span className="muted">Updated {localTime(data.generated_at)}</span> : null}
        <button className="secondary" onClick={reload} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
        <Link href="/workspace" className="primary">
          <WorkflowIcon size={15} />
          Run AI Agent
        </Link>
      </PageTitle>

      {/* Hero Bento Card with 3D Neural Intelligence Core */}
      <section className="hero-bento">
        <div className="stack hero-copy">
          <span className="hero-eyebrow">
            <Sparkles size={13} />
            DocuFlow AI Agent OS · Arctic Intelligence
          </span>
          <h2>Intelligence into Action.</h2>
          <p>
            Orchestrate, automate and verify enterprise workflows through intelligent agents with SHA-256 human
            approval binding and atomic CRM execution receipts.
          </p>
          <div className="actions">
            <Link href="/workspace" className="primary">
              <WorkflowIcon size={15} />
              Run AI Agent
            </Link>
            <Link href="/documents" className="secondary">
              <Upload size={15} />
              Upload Document
            </Link>
            <Link href="/automations" className="secondary">
              <History size={15} />
              Explore Workflows
            </Link>
          </div>
        </div>

        <DynamicNeuralCore
          state={coreState}
          activeWorkflows={m.agent_runs ?? 0}
          pendingApprovals={m.pending_approvals ?? 0}
          verifiedReceipts={m.verified_operations ?? 0}
        />
      </section>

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
                  <div style={{ fontSize: 13 }}>
                    Showing {demoSummary.demo_leads} labeled synthetic demo leads and {demoSummary.real_leads} real CRM leads
                    inside your isolated tenant workspace.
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
              <span>CRM leads ({m.new_leads ?? m.new_inquiries ?? 0} new)</span>
            </div>
            <div className="metric">
              <FileText size={18} />
              <strong>{m.documents_processed ?? 0}</strong>
              <span>Documents processed ({m.total_documents ?? 0} total)</span>
            </div>
            <div className="metric">
              <WorkflowIcon size={18} />
              <strong>{m.agent_runs ?? 0}</strong>
              <span>Active & persisted workflows ({m.workflows_running ?? 0} running)</span>
            </div>
            <div className="metric">
              <ClipboardCheck size={18} />
              <strong>{m.pending_approvals ?? 0}</strong>
              <span>Pending approvals</span>
            </div>
            <div className="metric">
              <ShieldCheck size={18} />
              <strong>{m.verified_operations ?? 0}</strong>
              <span>Verified execution receipts</span>
            </div>
            <div className="metric">
              <Sparkles size={18} />
              <strong>{m.qualified_leads ?? 0}</strong>
              <span>Qualified leads</span>
            </div>
            <div className="metric">
              <Activity size={18} />
              <strong>{m.completed_workflows ?? 0}</strong>
              <span>Completed workflows ({m.failed_workflows ?? 0} failed)</span>
            </div>
            <div className="metric">
              <Cpu size={18} />
              <strong style={{ fontSize: 18 }}>{provider?.name || 'unconfigured'}</strong>
              <span>Model connectivity ({provider?.status || 'unverified'})</span>
            </div>
          </section>

          {/* Natural Language Analytics Bar */}
          <section className="panel panel-sage stack">
            <div className="section-head">
              <div>
                <h2>Natural Language Analytics</h2>
                <small className="muted">
                  Ask parameterized questions mapped strictly to tenant-scoped database queries (no raw generated SQL).
                </small>
              </div>
              <span className="tag ai">Parameterized Analytics</span>
            </div>
            <form onSubmit={runAnalyticsQuery} className="actions">
              <input
                value={nlQuestion}
                onChange={(e) => setNlQuestion(e.target.value)}
                placeholder="Ask e.g. How many approvals are pending? / Find leads above 50 lakh"
                style={{ flex: 1, minWidth: 240 }}
              />
              <button type="submit" className="primary" disabled={nlLoading}>
                <Search size={14} />
                {nlLoading ? 'Querying…' : 'Run analytics'}
              </button>
            </form>
            <div className="actions">
              {[
                'How many approvals are pending?',
                'Find leads with a budget above 50 lakh',
                'How many workflows completed?',
                'Which documents failed processing?',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="tag"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setNlQuestion(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            {nlResult ? (
              <div className="panel stack" style={{ padding: 14 }}>
                <div className="section-head">
                  <strong>{nlResult.answer}</strong>
                  <span className="tag mono">Source: {nlResult.data_source}</span>
                </div>
                {nlResult.series.length > 0 ? (
                  <div className="stack" style={{ gap: 8 }}>
                    {nlResult.series.slice(0, 6).map((item, idx) => (
                      <div key={`${item.label}-${idx}`} className="bar-row">
                        <div className="bar-head">
                          <span>{item.label}</span>
                          <strong className="mono">{item.value.toLocaleString()}</strong>
                        </div>
                        <div className="bar-track">
                          <div
                            className="bar-fill"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  6,
                                  Math.round(
                                    (item.value / Math.max(1, ...nlResult.series.map((s) => s.value))) * 100
                                  )
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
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
