"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Cpu, RefreshCw, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { human, localTime, message, type Approval, type DigitalTwinPreview } from '@/lib/types';
import { DemoBadge, Json, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [filterStatus, setFilterStatus] = useState('pending');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [twinById, setTwinById] = useState<Record<string, DigitalTwinPreview>>({});
  const [simulatingId, setSimulatingId] = useState<string | null>(null);

  const loadApprovals = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.approvals.list(filterStatus === 'all' ? undefined : filterStatus);
      setApprovals(res);
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    loadApprovals();
    const onRefresh = () => {
      void loadApprovals();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, [loadApprovals]);

  async function handleSimulateTwin(appr: Approval) {
    try {
      setSimulatingId(appr.id);
      setActionError('');
      const preview = await api.intelligence.previewDigitalTwin({
        approval_id: appr.id,
        workflow_id: appr.workflow_id,
      });
      setTwinById((prev) => ({ ...prev, [appr.id]: preview }));
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSimulatingId(null);
    }
  }

  async function handleDecide(id: string, decision: 'approve' | 'reject') {
    try {
      setDecidingId(id);
      setActionError('');
      const note = notesById[id]?.trim() || `Action ${decision}d via Approval Center`;
      await api.approvals.decide(id, decision, note);
      await loadApprovals();
    } catch (err) {
      setActionError(message(err));
    } finally {
      setDecidingId(null);
    }
  }

  return (
    <div className="stack">
      <PageTitle
        title="Approvals"
        description="Cryptographically bound human-in-the-loop review for proposed CRM writes with SHA-256 payload verification."
      >
        <button className="secondary" onClick={loadApprovals} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </PageTitle>

      <LoadState loading={loading} error={loadError} reload={loadApprovals} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

      <div className="actions">
        {(['pending', 'completed', 'rejected', 'all'] as const).map((st) => (
          <button
            key={st}
            type="button"
            className={filterStatus === st ? 'primary' : 'secondary'}
            onClick={() => setFilterStatus(st)}
          >
            <span className="caps">{st}</span>
          </button>
        ))}
      </div>

      {!loading && !loadError ? (
        approvals.length === 0 ? (
          <section className="panel">
            <p className="empty">No approval requests found for status {filterStatus}.</p>
          </section>
        ) : (
          <div className="stack">
            {approvals.map((appr) => {
              const isPending = appr.status === 'pending';
              const twin = twinById[appr.id];
              const accentBorder =
                appr.status === 'completed'
                  ? 'var(--success)'
                  : appr.status === 'rejected'
                  ? 'var(--error)'
                  : 'var(--warning)';
              return (
                <section key={appr.id} className="panel stack" style={{ borderLeft: `4px solid ${accentBorder}` }}>
                  <div className="section-head">
                    <div className="actions">
                      <Tag value={appr.status} />
                      <Tag value={appr.risk_category} />
                      {appr.is_demo ? <DemoBadge /> : null}
                      <strong className="mono">{appr.proposed_action}</strong>
                    </div>
                    <Link href={`/workspace?workflow=${encodeURIComponent(appr.workflow_id)}`} className="text-button">
                      Inspect workflow {appr.workflow_id.slice(0, 8)}…
                    </Link>
                  </div>

                  {appr.is_demo ? (
                    <div className="banner banner-demo">
                      Simulated historical demo approval record — no external CRM mutation will run.
                    </div>
                  ) : null}

                  <div className="data-list">
                    <div className="data-row">
                      <div>
                        <strong>Payload integrity SHA-256</strong>
                        <small className="mono break">{appr.payload_hash}</small>
                      </div>
                      <small className="muted">Expires {localTime(appr.expires_at)}</small>
                    </div>
                  </div>

                  <Json value={appr.proposed_payload_json} />

                  <div className="actions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={simulatingId === appr.id}
                      onClick={() => handleSimulateTwin(appr)}
                    >
                      <Cpu size={14} />
                      {simulatingId === appr.id ? 'Simulating Digital Twin…' : 'Preview Before & After (Digital Twin)'}
                    </button>
                  </div>

                  {twin ? (
                    <div className="panel panel-sage stack" style={{ padding: 14 }}>
                      <div className="section-head">
                        <strong>Digital Twin Impact Comparison</strong>
                        <span className="tag ai">mutated: {String(twin.mutated)}</span>
                      </div>
                      <div className="grid-two">
                        <div>
                          <small className="muted">Before State</small>
                          <Json value={twin.before_record || { note: 'No matching lead in CRM' }} />
                        </div>
                        <div>
                          <small className="muted">Projected After State</small>
                          <Json value={twin.projected_after_record} />
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {appr.approver_notes ? (
                    <p className="muted">Reviewer notes: {appr.approver_notes}</p>
                  ) : null}

                  {isPending && !appr.is_demo ? (
                    <div className="stack">
                      <label>
                        Reviewer notes
                        <input
                          value={notesById[appr.id] || ''}
                          onChange={(e) => setNotesById((prev) => ({ ...prev, [appr.id]: e.target.value }))}
                          placeholder="Optional reviewer justification…"
                        />
                      </label>
                      <div className="actions">
                        <button
                          type="button"
                          className="primary"
                          disabled={decidingId === appr.id}
                          onClick={() => handleDecide(appr.id, 'approve')}
                        >
                          <CheckCircle2 size={15} />
                          Approve & execute
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={decidingId === appr.id}
                          onClick={() => handleDecide(appr.id, 'reject')}
                        >
                          <XCircle size={15} />
                          Reject action
                        </button>
                      </div>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )
      ) : null}
    </div>
  );
}
