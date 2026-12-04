"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  human,
  localTime,
  message,
  type DigitalTwinPreview,
  type DocumentRow,
  type Receipt,
  type ReceiptVerification,
  type Workflow,
  type WorkflowView,
} from '@/lib/types';
import { DemoBadge, Json, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { DynamicWorkflowUniverse } from '@/components/three/DynamicThree';

export default function AgentWorkspacePage() {
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [instruction, setInstruction] = useState(
    'Prepare the property inquiry for human approval and verified CRM intake.'
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [running, setRunning] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [notes, setNotes] = useState('');
  const [workflowView, setWorkflowView] = useState<WorkflowView | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [verification, setVerification] = useState<ReceiptVerification | null>(null);
  const [verifyingReceipt, setVerifyingReceipt] = useState(false);
  const [twinPreview, setTwinPreview] = useState<DigitalTwinPreview | null>(null);
  const [simulatingTwin, setSimulatingTwin] = useState(false);

  const loadWorkflowDetail = useCallback(async (workflowId: string) => {
    if (!workflowId) return;
    try {
      const detail = await api.agent.getWorkflow(workflowId);
      setWorkflowView(detail);
      setVerification(null);
      setTwinPreview(null);
      if (detail.receipt_available) {
        const rec = await api.agent.getReceipt(workflowId).catch(() => null);
        setReceipt(rec);
      } else {
        setReceipt(null);
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('workflow', workflowId);
        window.history.replaceState({}, '', url.toString());
      }
    } catch (err) {
      setActionError(message(err));
    }
  }, []);

  const loadInitial = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const [docs, wfs] = await Promise.all([api.documents.list(), api.agent.getWorkflows()]);
      setDocuments(docs);
      setWorkflows(wfs);
      const realDoc = docs.find((d) => !d.is_demo) || docs[0];
      if (realDoc) setSelectedDocId((prev) => prev || realDoc.id);

      const paramId =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('workflow')
          : null;
      const targetId = paramId || wfs[0]?.id;
      if (targetId) {
        await loadWorkflowDetail(targetId);
      }
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, [loadWorkflowDetail]);

  useEffect(() => {
    loadInitial();
    const onRefresh = () => {
      void loadInitial();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, [loadInitial]);

  async function handleRun(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!instruction.trim()) return;
    try {
      setRunning(true);
      setActionError('');
      setReceipt(null);
      setVerification(null);
      const res = await api.agent.run(instruction.trim(), selectedDocId || undefined);
      const updatedWfs = await api.agent.getWorkflows();
      setWorkflows(updatedWfs);
      if (res.workflow_id) {
        await loadWorkflowDetail(res.workflow_id);
      }
    } catch (err) {
      setActionError(message(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleDecide(decision: 'approve' | 'reject') {
    const approval = workflowView?.approval;
    if (!approval) return;
    try {
      setDeciding(true);
      setActionError('');
      await api.approvals.decide(
        approval.id,
        decision,
        notes.trim() || `${decision === 'approve' ? 'Approved' : 'Rejected'} in Agent Workspace`
      );
      setNotes('');
      await loadWorkflowDetail(approval.workflow_id);
      setWorkflows(await api.agent.getWorkflows());
    } catch (err) {
      setActionError(message(err));
    } finally {
      setDeciding(false);
    }
  }

  async function handleCancel() {
    if (!workflowView?.workflow.id) return;
    try {
      setCancelling(true);
      setActionError('');
      await api.agent.cancel(workflowView.workflow.id);
      await loadWorkflowDetail(workflowView.workflow.id);
      setWorkflows(await api.agent.getWorkflows());
    } catch (err) {
      setActionError(message(err));
    } finally {
      setCancelling(false);
    }
  }

  async function handleSimulateTwin() {
    if (!workflowView?.approval) return;
    try {
      setSimulatingTwin(true);
      setActionError('');
      const preview = await api.intelligence.previewDigitalTwin({
        approval_id: workflowView.approval.id,
        workflow_id: workflowView.workflow.id,
      });
      setTwinPreview(preview);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSimulatingTwin(false);
    }
  }

  async function handleVerifyReceipt() {
    if (!workflowView?.workflow.id) return;
    try {
      setVerifyingReceipt(true);
      setActionError('');
      const res = await api.agent.verifyReceipt(workflowView.workflow.id);
      setVerification(res);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setVerifyingReceipt(false);
    }
  }

  function downloadReceipt() {
    if (!receipt) return;
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `docuflow-receipt-${receipt.workflow_id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const wf = workflowView?.workflow;
  const steps = workflowView?.steps || [];
  const approval = workflowView?.approval;
  const ctx = (wf?.context_data_json || {}) as Record<string, unknown>;
  const providerIdentity = (ctx.provider_identity || {}) as { name?: string; model?: string };
  const sourceEvidence = (ctx.source_evidence || {}) as Record<string, { snippet?: string; page?: number }>;
  const riskFlags = Array.isArray(ctx.risk_flags) ? (ctx.risk_flags as string[]) : [];

  return (
    <div className="stack">
      <PageTitle
        title="Agent Workspace"
        description="Execute the Property Intake Agent, inspect source citations and risk flags, approve CRM mutations, and verify Proof of Execution."
      >
        <button className="secondary" onClick={loadInitial} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </PageTitle>

      <LoadState loading={loading} error={loadError} reload={loadInitial} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

      <div className="workspace-grid">
        {/* LEFT PANEL: Input and Context */}
        <section className="panel stack">
          <h2>Input & Context</h2>
          <form onSubmit={handleRun} className="stack">
            <div className="field">
              <label htmlFor="workspace-skill">Skill</label>
              <input id="workspace-skill" value="Property Intake Agent (v1.0.0)" readOnly />
            </div>
            <div className="field">
              <label htmlFor="workspace-document">Document</label>
              <select
                id="workspace-document"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
              >
                <option value="">No document (instruction-only agent turn)</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.original_name} ({human(doc.processing_status)}){doc.is_demo ? ' [DEMO]' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="workspace-instruction">Instruction</label>
              <textarea
                id="workspace-instruction"
                rows={4}
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                required
              />
            </div>
            <div className="actions">
              <button type="submit" className="primary" disabled={running}>
                <Play size={14} />
                {running ? 'Running workflow…' : 'Run workflow'}
              </button>
              {wf && (wf.status === 'running' || wf.status === 'paused_for_approval') ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={handleCancel}
                  disabled={cancelling}
                >
                  <XCircle size={14} />
                  {cancelling ? 'Cancelling…' : 'Cancel execution'}
                </button>
              ) : null}
            </div>
          </form>

          <div className="stack">
            <div className="section-head">
              <h3>Recent executions</h3>
              <Link href="/documents" className="text-button">
                Upload document
              </Link>
            </div>
            {workflows.length === 0 ? (
              <p className="muted">No workflows executed yet.</p>
            ) : (
              <div className="data-list">
                {workflows.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="data-row"
                    style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => loadWorkflowDetail(item.id)}
                  >
                    <div>
                      <strong className="break">
                        {item.initial_instruction.slice(0, 48)}
                        {item.initial_instruction.length > 48 ? '…' : ''}
                      </strong>
                      <small>{localTime(item.created_at)}</small>
                    </div>
                    <div className="actions">
                      {item.is_demo ? <DemoBadge /> : null}
                      <Tag value={item.status} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* CENTER PANEL: Execution Graph & Steps */}
        <section className="panel stack">
          <div className="section-head">
          <h2>Execution Timeline</h2>
          {wf ? (
            <div className="actions">
              {wf.is_demo ? <DemoBadge /> : null}
              <Tag value={wf.status} />
            </div>
          ) : null}
        </div>

        <DynamicWorkflowUniverse
          workflowStatus={wf?.status || 'idle'}
          providerName={providerIdentity.name || 'unconfigured'}
        />

          {!wf ? (
            <p className="empty">
              Select a document and run Property Intake to inspect step-by-step execution checkpoints.
            </p>
          ) : (
            <>
              {wf.is_demo ? (
                <div className="banner banner-demo">
                  Simulated demo run — no real action executed.
                </div>
              ) : null}

              <div className="data-list">
                <div className="data-row">
                  <div>
                    <strong>Workflow ID</strong>
                    <small className="mono break">{wf.id}</small>
                  </div>
                  <span className="mono">{providerIdentity.name || 'unrecorded'}</span>
                </div>
                {providerIdentity.model ? (
                  <div className="data-row">
                    <div>
                      <strong>Model used</strong>
                    </div>
                    <span className="mono break">{providerIdentity.model}</span>
                  </div>
                ) : null}
              </div>

              {wf.error_message ? (
                <div role="alert" className="error">
                  {wf.error_message}
                </div>
              ) : null}

              {wf.final_summary ? (
                <div className="panel" style={{ padding: 14 }}>
                  <small className="muted">Summary</small>
                  <p style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{wf.final_summary}</p>
                </div>
              ) : null}

              <div className="stack">
                {steps.map((step) => (
                  <div
                    key={step.id}
                    className="panel"
                    style={{ padding: 14, background: 'var(--deep)' }}
                  >
                    <div className="section-head">
                      <strong>
                        Step {step.step_number}: {human(step.step_type)}
                      </strong>
                      <Tag value={step.status} />
                    </div>
                    <small className="muted">{localTime(step.created_at)}</small>
                    {step.output_data_json ? (
                      <details style={{ marginTop: 8 }}>
                        <summary>Step output</summary>
                        <Json value={step.output_data_json} />
                      </details>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* RIGHT PANEL: Evidence, Approval & Proof of Execution */}
        <section className="panel stack">
          <h2>Evidence & Control</h2>

          {riskFlags.length > 0 ? (
            <div role="alert" className="banner banner-warn">
              <div className="actions">
                <AlertTriangle size={16} />
                <strong>Prompt-injection / Risk signals detected</strong>
              </div>
              <ul style={{ margin: '6px 0 0 18px', fontSize: 12 }}>
                {riskFlags.map((flag, idx) => (
                  <li key={idx}>{flag}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {Object.keys(sourceEvidence).length > 0 ? (
            <div className="stack">
              <h3>Document citations</h3>
              <div className="data-list">
                {Object.entries(sourceEvidence).map(([field, ev]) => (
                  <div key={field} className="data-row">
                    <div>
                      <strong className="caps">{human(field)}</strong>
                      <small className="break">{ev.snippet}</small>
                    </div>
                    {ev.page ? <span className="tag">Page {ev.page}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {approval ? (
            <div className="panel signature stack" style={{ padding: 16 }}>
              <div className="section-head">
                <h3>Human approval gate</h3>
                <div className="actions">
                  <Tag value={approval.risk_category} />
                  <Tag value={approval.status} />
                </div>
              </div>
              <div className="data-list">
                <div className="data-row">
                  <div>
                    <strong>Proposed action</strong>
                    <small className="mono">{approval.proposed_action}</small>
                  </div>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Payload SHA-256 hash</strong>
                    <small className="mono break">{approval.payload_hash}</small>
                  </div>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Expires</strong>
                    <small>{localTime(approval.expires_at)}</small>
                  </div>
                </div>
              </div>
              <Json value={approval.proposed_payload_json} />

              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={handleSimulateTwin}
                  disabled={simulatingTwin}
                >
                  <Cpu size={14} />
                  {simulatingTwin ? 'Simulating Digital Twin…' : 'Simulate Digital Twin'}
                </button>
              </div>

              {twinPreview ? (
                <div className="panel panel-sage stack" style={{ padding: 14 }}>
                  <div className="section-head">
                    <strong>Digital Twin Impact Preview (Non-Mutating)</strong>
                    <span className="tag ai">mutated: {String(twinPreview.mutated)}</span>
                  </div>
                  <div className="grid-two">
                    <div>
                      <small className="muted">Before (Existing Match)</small>
                      <Json value={twinPreview.before_record || { note: 'No existing lead conflict found' }} />
                    </div>
                    <div>
                      <small className="muted">Projected After Record</small>
                      <Json value={twinPreview.projected_after_record} />
                    </div>
                  </div>
                  <div className="data-list">
                    {twinPreview.policy_checks.map((chk) => (
                      <div key={chk.rule} className="data-row">
                        <div>
                          <strong className="mono">{chk.rule}</strong>
                          <small>{chk.note}</small>
                        </div>
                        <Tag value={chk.passed ? 'approved' : 'pending'} />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {approval.status === 'pending' && !approval.is_demo ? (
                <div className="stack">
                  <label>
                    Reviewer notes
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional justification for audit log"
                    />
                  </label>
                  <div className="actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => handleDecide('approve')}
                      disabled={deciding}
                    >
                      <CheckCircle2 size={15} />
                      Approve & execute
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => handleDecide('reject')}
                      disabled={deciding}
                    >
                      <XCircle size={15} />
                      Reject action
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {receipt ? (
            <div className="panel stack" style={{ padding: 16 }}>
              <div className="section-head">
                <h3>Proof of Execution</h3>
                <Tag value="completed" />
              </div>
              <div className="data-list">
                <div className="data-row">
                  <div>
                    <strong>Receipt SHA-256</strong>
                    <small className="mono break">{receipt.receipt_hash}</small>
                  </div>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Provider & model</strong>
                    <small className="mono">
                      {receipt.provider || 'unknown'} / {receipt.model || 'unknown'}
                    </small>
                  </div>
                </div>
                <div className="data-row">
                  <div>
                    <strong>Executed at</strong>
                    <small>{localTime(receipt.executed_at)}</small>
                  </div>
                </div>
              </div>

              <div className="actions">
                <button type="button" className="primary" onClick={downloadReceipt}>
                  <Download size={14} />
                  Download receipt
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={handleVerifyReceipt}
                  disabled={verifyingReceipt}
                >
                  <ShieldCheck size={14} />
                  {verifyingReceipt ? 'Verifying…' : 'Verify integrity'}
                </button>
              </div>

              {verification ? (
                <div className={verification.verified ? 'banner banner-demo' : 'error'}>
                  <strong>
                    {verification.verified
                      ? 'Integrity verified against database read-back'
                      : 'Receipt integrity verification failed'}
                  </strong>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    Hash matches: {String(verification.hash_matches)} · Approval verified:{' '}
                    {String(verification.approval_verified)} · DB read-back:{' '}
                    {String(verification.database_verified)} · Audit events:{' '}
                    {verification.audit_event_count ?? 0}
                  </div>
                </div>
              ) : null}

              <details>
                <summary>Inspect canonical receipt JSON</summary>
                <Json value={receipt} />
              </details>
            </div>
          ) : null}

          {!approval && !receipt && Object.keys(sourceEvidence).length === 0 ? (
            <div className="muted actions">
              <FileText size={16} />
              <span>Evidence citations, approval requests, and verified receipts appear here.</span>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
