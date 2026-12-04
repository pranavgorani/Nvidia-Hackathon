"use client";

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { human, localTime, message, type AuditEvent, type PagedResponse } from '@/lib/types';
import { DemoBadge, Json, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

export default function AuditPage() {
  const [paged, setPaged] = useState<PagedResponse<AuditEvent> | null>(null);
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

  useEffect(() => {
    loadLogs();
    const onRefresh = () => {
      void loadLogs();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, [loadLogs]);

  const logs = paged?.items || [];
  const total = paged?.total || 0;
  const totalPages = paged?.total_pages || 1;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  return (
    <div className="stack">
      <PageTitle
        title="Audit Trail"
        description="Append-only record of workflow decisions, tool invocations, approval authorizations, and security rejections."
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

      <LoadState loading={loading} error={loadError} reload={loadLogs} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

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
    </div>
  );
}
