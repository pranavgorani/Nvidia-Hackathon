"use client";

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Network, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import {
  human,
  localTime,
  message,
  type AuditEvent,
  type KnowledgeGraph,
  type PagedResponse,
  type SecurityTelemetry,
} from '@/lib/types';
import { DemoBadge, Json, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { DynamicKnowledgeGraph } from '@/components/three/DynamicThree';

export default function AuditPage() {
  const [tab, setTab] = useState<'logs' | 'graph' | 'security'>('logs');
  const [paged, setPaged] = useState<PagedResponse<AuditEvent> | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [security, setSecurity] = useState<SecurityTelemetry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [outcome, setOutcome] = useState('');
  const [search, setSearch] = useState('');

  const loadLogs = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.audit.getLogsPaged({
        page,
        page_size: pageSize,
        outcome: outcome || undefined,
        search: search.trim() || undefined,
      });
      setPaged(res);
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, outcome, search]);

  const loadIntelligence = useCallback(async () => {
    try {
      setActionError('');
      const [g, s] = await Promise.all([api.intelligence.getGraph(24), api.intelligence.getSecurityEvents()]);
      setGraph(g);
      setSecurity(s);
    } catch (err) {
      setActionError(message(err));
    }
  }, []);

  useEffect(() => {
    void loadLogs();
    if (tab !== 'logs') void loadIntelligence();
    const onRefresh = () => {
      void loadLogs();
      if (tab !== 'logs') void loadIntelligence();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, [loadLogs, loadIntelligence, tab]);

  const logs = paged?.items || [];
  const total = paged?.total || 0;
  const totalPages = paged?.total_pages || 1;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  return (
    <div className="stack">
      <PageTitle
        title="Audit Trail"
        description="Chronological audit trail, verified tenant Knowledge Graph, and AI Security Sentinel telemetry."
      >
        <button
          className="secondary"
          onClick={() => api.audit.exportAudit('json').catch((e) => setActionError(message(e)))}
        >
          <Download size={14} />
          Export JSON
        </button>
        <button
          className="secondary"
          onClick={() => api.audit.exportAudit('csv').catch((e) => setActionError(message(e)))}
        >
          <Download size={14} />
          Export CSV
        </button>
      </PageTitle>

      <div className="actions">
        <button type="button" className={tab === 'logs' ? 'primary' : 'secondary'} onClick={() => setTab('logs')}>
          Audit Log Table
        </button>
        <button type="button" className={tab === 'graph' ? 'primary' : 'secondary'} onClick={() => setTab('graph')}>
          <Network size={14} />
          Knowledge Graph
        </button>
        <button type="button" className={tab === 'security' ? 'primary' : 'secondary'} onClick={() => setTab('security')}>
          <ShieldAlert size={14} />
          Security Sentinel
        </button>
      </div>

      <LoadState loading={loading && tab === 'logs'} error={loadError} reload={loadLogs} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

      {tab === 'logs' ? (
        <>
          <section className="panel filters">
            <label>
              Search action, tool, correlation ID
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search audit events…"
              />
            </label>
            <label>
              Outcome
              <select
                value={outcome}
                onChange={(e) => {
                  setOutcome(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All outcomes</option>
                <option value="success">Success</option>
                <option value="paused">Paused</option>
                <option value="failure">Failure</option>
              </select>
            </label>
            <label>
              Page size
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </label>
            <button className="secondary" onClick={loadLogs} disabled={loading}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </section>

          {paged ? (
            <section className="panel stack">
              {logs.length === 0 ? (
                <p className="empty">No audit events recorded for these filters.</p>
              ) : (
                <div className="data-list">
                  {logs.map((ev) => (
                    <div key={ev.id} className="data-row" style={{ alignItems: 'flex-start' }}>
                      <div style={{ flex: 1 }}>
                        <div className="actions">
                          <Tag value={ev.outcome} />
                          {ev.is_demo ? <DemoBadge /> : null}
                          <strong className="caps">{human(ev.action_type)}</strong>
                        </div>
                        <small className="mono break">
                          Tool: {ev.tool_name || 'none'} · Resource: {ev.resource_type || 'none'}:
                          {ev.resource_id || '-'} · Correlation: {ev.correlation_id}
                        </small>
                        {ev.details_json && Object.keys(ev.details_json).length > 0 ? (
                          <details style={{ marginTop: 6 }}>
                            <summary>Event details</summary>
                            <Json value={ev.details_json} />
                          </details>
                        ) : null}
                      </div>
                      <small className="muted">{localTime(ev.timestamp)}</small>
                    </div>
                  ))}
                </div>
              )}

              <div className="pagination">
                <span>
                  Showing {rangeStart}–{rangeEnd} of {total} events (Page {page} of {totalPages})
                </span>
                <div className="actions">
                  <button
                    className="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} />
                    Previous
                  </button>
                  <button
                    className="secondary"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === 'graph' ? (
        <section className="panel stack">
          <div className="section-head">
            <div>
              <h2>Tenant Knowledge Graph</h2>
              <small className="muted">
                Constructed strictly from verified database records and linked foreign keys (never invented).
              </small>
            </div>
            <button className="secondary" onClick={() => void loadIntelligence()}>
              <RefreshCw size={14} />
              Refresh Graph
            </button>
          </div>
          {graph ? <DynamicKnowledgeGraph graph={graph} /> : <LoadState loading={true} error="" reload={loadIntelligence} />}
        </section>
      ) : null}

      {tab === 'security' ? (
        <section className="panel stack">
          <div className="section-head">
            <div>
              <h2>AI Security Sentinel</h2>
              <small className="muted">
                Real governance rejections, cancelled workflows, tamper detections, and prompt-injection detections.
              </small>
            </div>
            <span className="tag waiting">
              {security?.total_security_events ?? 0} Security Events
            </span>
          </div>
          {security ? (
            security.events.length === 0 && security.document_risk_detections.length === 0 ? (
              <p className="empty">No security failures, tamper blocks, or risk detections recorded in this workspace.</p>
            ) : (
              <div className="data-list">
                {security.events.map((ev) => (
                  <div key={ev.id} className="data-row">
                    <div>
                      <strong className="caps">{human(ev.action_type)}</strong>
                      <small className="mono">{ev.tool_name || 'governance'} · {localTime(ev.timestamp)}</small>
                    </div>
                    <Tag value={ev.outcome} />
                  </div>
                ))}
                {security.document_risk_detections.map((risk) => (
                  <div key={risk.extraction_id} className="data-row">
                    <div>
                      <strong>Document Risk Flag</strong>
                      <small className="mono">{risk.flags.join(' · ')}</small>
                    </div>
                    <Tag value="waiting" />
                  </div>
                ))}
              </div>
            )
          ) : (
            <LoadState loading={true} error="" reload={loadIntelligence} />
          )}
        </section>
      ) : null}
    </div>
  );
}
