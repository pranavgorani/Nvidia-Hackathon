"use client";

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Play, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { useResource } from '@/lib/useResource';
import { human, localTime } from '@/lib/types';
import { DemoBadge, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

export default function WorkflowHistoryPage() {
  const [statusFilter, setStatusFilter] = useState('');
  const fetchWorkflows = useCallback(
    () => api.agent.getWorkflows(statusFilter || undefined),
    [statusFilter]
  );
  const { data: workflows, error, loading, reload } = useResource(fetchWorkflows);

  return (
    <div className="stack">
      <PageTitle
        title="Workflow History"
        description="Persisted state-machine executions and explicit trigger infrastructure status."
      >
        <button className="secondary" onClick={reload} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
        <Link href="/workspace" className="primary">
          <Play size={14} />
          Run workflow
        </Link>
      </PageTitle>

      <LoadState loading={loading} error={error} reload={reload} />

      <section className="panel stack">
        <div className="section-head">
          <h2>Execution triggers</h2>
          <Tag value="manual_only" />
        </div>
        <p className="muted">
          Workflows execute synchronously from Agent Workspace or authenticated POST /api/agent/run API calls.
          Background cron or queue-driven scheduled triggers are not configured in this deployment.
        </p>
      </section>

      <div className="actions">
        {(['', 'paused_for_approval', 'completed', 'failed', 'cancelled'] as const).map((st) => (
          <button
            key={st || 'all'}
            type="button"
            className={statusFilter === st ? 'primary' : 'secondary'}
            onClick={() => setStatusFilter(st)}
          >
            <span className="caps">{st ? human(st) : 'All runs'}</span>
          </button>
        ))}
      </div>

      {workflows ? (
        <section className="panel stack">
          <h2>Persisted runs ({workflows.length})</h2>
          {workflows.length === 0 ? (
            <p className="empty">No workflow executions match the selected filter.</p>
          ) : (
            <div className="data-list">
              {workflows.map((wf) => (
                <div key={wf.id} className="data-row">
                  <div>
                    <strong>
                      {human(wf.skill_id)} {wf.is_demo ? <DemoBadge /> : null}
                    </strong>
                    <small className="break">
                      {wf.is_demo
                        ? 'Simulated demo run — no real action executed.'
                        : wf.initial_instruction}
                    </small>
                    <small>{localTime(wf.created_at)}</small>
                  </div>
                  <div className="actions">
                    <Tag value={wf.status} />
                    <Link
                      href={`/workspace?workflow=${encodeURIComponent(wf.id)}`}
                      className="secondary"
                    >
                      Open
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
