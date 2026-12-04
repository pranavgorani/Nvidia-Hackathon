"use client";

import { useCallback, useEffect, useState } from 'react';
import { Cpu, Database, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { localTime, message, type DemoStatus, type Provider } from '@/lib/types';
import { LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { useProfile } from '@/components/ConsoleShell';

export default function SettingsPage() {
  const profile = useProfile();
  const [provider, setProvider] = useState<Provider | null>(null);
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [checking, setChecking] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const [metrics, demo] = await Promise.all([api.dashboard.getMetrics(), api.demo.status()]);
      setProvider(metrics.ai_provider);
      setDemoStatus(demo);
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleCheckProvider() {
    try {
      setChecking(true);
      setActionError('');
      setActionNote('');
      const res = await api.dashboard.checkProvider();
      setProvider(res);
      setActionNote(
        res.verified
          ? `Verified live model response from ${res.name} (${res.response_model || res.model}).`
          : `Provider check completed with status: ${res.status}.`
      );
    } catch (err) {
      setActionError(message(err));
    } finally {
      setChecking(false);
    }
  }

  async function handleSeedDemo() {
    try {
      setSeeding(true);
      setActionError('');
      setActionNote('');
      await api.demo.seed(100);
      await loadSettings();
      setActionNote('Synthetic demo dataset (100 leads + related records) is loaded.');
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSeeding(false);
    }
  }

  async function handleResetDemo() {
    try {
      setResetting(true);
      setActionError('');
      setActionNote('');
      await api.demo.reset();
      await loadSettings();
      setActionNote('Removed synthetic demo records while preserving all real customer records.');
    } catch (err) {
      setActionError(message(err));
    } finally {
      setResetting(false);
    }
  }

  const canManageDemo = ['owner', 'admin'].includes(profile.current_organization.role);

  return (
    <div className="stack">
      <PageTitle
        title="Settings"
        description="Tenant boundary, active server-side AI provider configuration, and isolated demo dataset controls."
      >
        <button className="secondary" onClick={loadSettings} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </PageTitle>

      <LoadState loading={loading} error={loadError} reload={loadSettings} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}
      {actionNote ? <div className="banner banner-demo">{actionNote}</div> : null}

      <div className="grid-two">
        <section className="panel stack">
          <h2>Tenant & Identity</h2>
          <div className="data-list">
            <div className="data-row">
              <div>
                <strong>Organization</strong>
                <small className="mono">{profile.current_organization.id}</small>
              </div>
              <span>{profile.current_organization.name}</span>
            </div>
            <div className="data-row">
              <div>
                <strong>Operator</strong>
                <small>{profile.user.email}</small>
              </div>
              <span>{profile.user.full_name}</span>
            </div>
            <div className="data-row">
              <div>
                <strong>Assigned Role</strong>
                <small>CRM writes and approvals are role-enforced on the backend</small>
              </div>
              <Tag value={profile.current_organization.role} />
            </div>
          </div>
        </section>

        <section className="panel stack">
          <div className="section-head">
            <h2>Active AI Provider</h2>
            {provider ? <Tag value={provider.status || 'unverified'} /> : null}
          </div>
          <div className="data-list">
            <div className="data-row">
              <div>
                <strong>Provider</strong>
                <small>{provider?.infrastructure || 'Server-side inference adapter'}</small>
              </div>
              <span className="mono">{provider?.name || 'unconfigured'}</span>
            </div>
            <div className="data-row">
              <div>
                <strong>Model identifier</strong>
                <small>Checked: {provider?.checked_at ? localTime(provider.checked_at) : 'Not checked'}</small>
              </div>
              <span className="mono break">{provider?.model || 'Not configured'}</span>
            </div>
            <div className="data-row">
              <div>
                <strong>Live verification</strong>
                <small>{provider?.error || 'Live inference is only marked verified after a matching response.'}</small>
              </div>
              <Tag value={provider?.verified ? 'approved' : provider?.status || 'unverified'} />
            </div>
          </div>
          <button className="primary" onClick={handleCheckProvider} disabled={checking}>
            <Cpu size={14} />
            {checking ? 'Probing active provider…' : 'Check provider connectivity'}
          </button>
        </section>
      </div>

      <section className="panel stack">
        <div className="section-head">
          <div>
            <h2>Isolated Synthetic Demo Dataset</h2>
            <p className="muted">
              Populate up to 100 synthetic real estate leads and related records marked with DEMO labels. Real records are never modified or deleted.
            </p>
          </div>
          {demoStatus ? (
            <Tag value={demoStatus.demo_leads > 0 ? 'demo' : 'approved'} />
          ) : null}
        </div>

        {demoStatus ? (
          <div className="metrics">
            <div className="metric">
              <Database size={16} />
              <strong>{demoStatus.demo_leads}</strong>
              <span>Synthetic demo leads</span>
            </div>
            <div className="metric">
              <ShieldCheck size={16} />
              <strong>{demoStatus.real_leads}</strong>
              <span>Real business leads</span>
            </div>
            <div className="metric">
              <Database size={16} />
              <strong>{demoStatus.demo_documents}</strong>
              <span>Synthetic demo documents</span>
            </div>
            <div className="metric">
              <Database size={16} />
              <strong>{demoStatus.demo_audit_events}</strong>
              <span>Synthetic audit events</span>
            </div>
          </div>
        ) : null}

        {canManageDemo && demoStatus?.allowed ? (
          <div className="actions">
            <button className="primary" onClick={handleSeedDemo} disabled={seeding}>
              <Database size={14} />
              {seeding ? 'Seeding 100 demo records…' : 'Seed 100 synthetic leads'}
            </button>
            <button
              className="secondary"
              onClick={handleResetDemo}
              disabled={resetting || (demoStatus?.demo_leads || 0) === 0}
            >
              <Trash2 size={14} />
              {resetting ? 'Resetting demo records…' : 'Reset demo records only'}
            </button>
          </div>
        ) : (
          <p className="muted">
            Demo seeding requires Owner or Admin role and non-production or explicitly enabled demo mode.
          </p>
        )}
      </section>
    </div>
  );
}
