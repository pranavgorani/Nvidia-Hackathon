"use client";

import Link from 'next/link';
import { ArrowRight, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { api } from '@/lib/api';
import { useResource } from '@/lib/useResource';
import { LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

export default function SkillsPage() {
  const { data: skills, error, loading, reload } = useResource(api.skills.list);

  return (
    <div className="stack">
      <PageTitle
        title="Skills Registry"
        description="Runnable agent capabilities enforced by server-side tool allowlists and human approval policies."
      >
        <button className="secondary" onClick={reload} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </PageTitle>

      <LoadState loading={loading} error={error} reload={reload} />

      {skills ? (
        skills.length === 0 ? (
          <section className="panel">
            <p className="empty">No runnable skills registered.</p>
          </section>
        ) : (
          <div className="grid-two">
            {skills.map((skill) => (
              <section key={skill.skill_id} className="panel signature stack">
                <div className="section-head">
                  <div>
                    <h2>{skill.name}</h2>
                    <small className="mono muted">
                      {skill.skill_id} · v{skill.version}
                    </small>
                  </div>
                  <Tag value={skill.is_enabled ? 'completed' : 'cancelled'} />
                </div>

                <p>{skill.description}</p>

                <div className="stack">
                  <div className="actions muted">
                    <Wrench size={14} />
                    <span>Tool allowlist</span>
                  </div>
                  <div className="actions">
                    {(skill.allowed_tools_json || []).map((tool) => (
                      <span key={tool} className="tag mono">
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="section-head">
                  <span className="actions muted">
                    <ShieldCheck size={14} />
                    Requires human approval for CRM writes
                  </span>
                  <Link href="/workspace" className="primary">
                    Launch in workspace
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </section>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
