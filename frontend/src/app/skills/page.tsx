"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Cpu, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { api } from '@/lib/api';
import { useResource } from '@/lib/useResource';
import { message, type ModelCatalogResponse, type Provider } from '@/lib/types';
import { LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

export default function SkillsPage() {
  const { data: skills, error, loading, reload } = useResource(api.skills.list);
  const [catalog, setCatalog] = useState<ModelCatalogResponse | null>(null);
  const [probed, setProbed] = useState<Provider | null>(null);
  const [probing, setProbing] = useState(false);
  const [arenaError, setArenaError] = useState('');

  const loadModels = useCallback(async () => {
    try {
      setCatalog(await api.intelligence.getModels());
    } catch {
      // ignore initial optional error
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  async function probeActive() {
    try {
      setProbing(true);
      setArenaError('');
      setProbed(await api.dashboard.checkProvider());
      await loadModels();
    } catch (err) {
      setArenaError(message(err));
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="stack">
      <PageTitle
        title="Skills Registry"
        description="Runnable agent capabilities enforced by server-side tool allowlists alongside NVIDIA, Nebius, and Gemini model intelligence."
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

      {/* NVIDIA Model Intelligence Arena */}
      <section className="panel panel-sage stack">
        <div className="section-head">
          <div>
            <h2>NVIDIA Model Intelligence Arena</h2>
            <small className="muted">
              Verified configuration & connectivity status across NVIDIA NIM, Nebius Token Factory, Google Gemini, and
              deterministic adapters. Unconfigured credentials are never fabricated as connected.
            </small>
          </div>
          <button type="button" className="primary" onClick={() => void probeActive()} disabled={probing}>
            <Cpu size={14} />
            {probing ? 'Probing active adapter…' : 'Run live connectivity check'}
          </button>
        </div>

        {arenaError ? <div className="error">{arenaError}</div> : null}

        {probed ? (
          <div className="banner banner-demo">
            <strong>Active probe result ({probed.name}):</strong> status={probed.status} · verified=
            {String(probed.verified)} {probed.error ? `· ${probed.error}` : ''}
          </div>
        ) : null}

        {catalog ? (
          <div className="grid-two">
            {catalog.providers.map((item) => (
              <div key={item.id} className="panel stack" style={{ padding: 16 }}>
                <div className="section-head">
                  <strong>{item.label}</strong>
                  <div className="actions">
                    {item.active ? <span className="tag ai">Active Adapter</span> : null}
                    <Tag value={item.configured ? 'completed' : 'unconfigured'} />
                  </div>
                </div>
                <div className="data-list">
                  <div className="data-row">
                    <span>Configured model</span>
                    <span className="mono break">{item.model || 'Not configured'}</span>
                  </div>
                  <div className="data-row">
                    <span>Endpoint</span>
                    <span className="mono break">{item.base_url}</span>
                  </div>
                </div>
                <small className="muted">{item.notes}</small>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
