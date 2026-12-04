"use client";

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Database,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api, signOutToGuest } from '@/lib/api';
import { localTime, message, type DemoStatus, type Provider } from '@/lib/types';
import { LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import { useProfile, useSession } from '@/components/ConsoleShell';
import { usePreferences, type Quality3D, type ThemePreference } from '@/lib/preferences';

export default function SettingsPage() {
  const profile = useProfile();
  const { mode, readiness, sandboxReason, retryLiveBackend, resetToFreshGuest } = useSession();
  const {
    theme,
    resolvedTheme,
    setTheme,
    quality3d,
    setQuality3d,
    enable3d,
    setEnable3d,
    pauseAnimations,
    setPauseAnimations,
  } = usePreferences();

  const [provider, setProvider] = useState<Provider | null>(null);
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [checking, setChecking] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [authCreating, setAuthCreating] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNote, setAuthNote] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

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
    const onRefresh = () => {
      void loadSettings();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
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

  async function handleAccountSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (authBusy) return;
    const values = new FormData(e.currentTarget);
    const val = (key: string) => String(values.get(key) || '');
    const password = val('password');

    if (authCreating && password !== val('confirm_password')) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthBusy(true);
    setAuthError('');
    setAuthNote('');
    try {
      if (authCreating) {
        await api.auth.register(val('email').trim(), val('name').trim(), password, val('org').trim());
        setAuthNote('Account created and switched into your private tenant workspace.');
      } else {
        await api.auth.login(val('email').trim(), password);
        setAuthNote('Signed in and switched into your registered workspace.');
      }
      await loadSettings();
    } catch (err) {
      setAuthError(message(err));
    } finally {
      setAuthBusy(false);
    }
  }

  const canManageDemo = ['owner', 'admin'].includes(profile.current_organization.role);
  const liveAuthAvailable = mode !== 'sandbox' && readiness?.ready !== false;

  return (
    <div className="stack">
      <PageTitle
        title="Settings"
        description="Tenant boundary, runtime readiness diagnostics, optional account login, and isolated demo dataset controls."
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
          <div className="section-head">
            <h2>Tenant & Runtime Session</h2>
            <Tag value={mode === 'sandbox' ? 'waiting' : mode === 'authenticated' ? 'positive' : 'demo'} />
          </div>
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
                <strong>Session & Database</strong>
                <small>
                  {mode === 'sandbox'
                    ? sandboxReason || 'Backend DB unavailable — running browser deterministic sandbox'
                    : readiness?.ready
                    ? `Live backend connected (${readiness.database?.dialect || 'ready'})`
                    : 'Checking backend readiness'}
                </small>
              </div>
              <Tag value={mode} />
            </div>
            <div className="data-row">
              <div>
                <strong>Assigned Role</strong>
                <small>CRM writes and approvals are role-enforced on the backend</small>
              </div>
              <Tag value={profile.current_organization.role} />
            </div>
          </div>
          <div className="actions">
            {mode === 'sandbox' ? (
              <button type="button" className="primary" onClick={() => void retryLiveBackend()}>
                <RefreshCw size={14} />
                Retry live backend
              </button>
            ) : null}
            <button type="button" className="secondary" onClick={() => void resetToFreshGuest()}>
              <RotateCcw size={14} />
              New isolated guest session
            </button>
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

      <section className="panel panel-sage stack">
        <div className="section-head">
          <div>
            <h2>Appearance & 3D Neural Engine</h2>
            <p className="muted">
              NVIDIA Arctic Intelligence light theme is the default. Theme, 3D rendering quality, and motion controls
              persist locally across refreshes.
            </p>
          </div>
          <Tag value={`Active: ${resolvedTheme}`} />
        </div>

        <div className="grid-two">
          <div className="stack" style={{ gap: 10 }}>
            <strong>Theme Mode</strong>
            <div className="actions">
              {(
                [
                  ['light', 'Light (Default)'],
                  ['dark', 'Dark (Optional)'],
                  ['system', 'System'],
                ] as [ThemePreference, string][]
              ).map(([opt, label]) => (
                <button
                  key={opt}
                  type="button"
                  className={theme === opt ? 'primary' : 'secondary'}
                  onClick={() => setTheme(opt)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="stack" style={{ gap: 10 }}>
            <strong>3D Visualization Quality</strong>
            <div className="actions">
              {(['low', 'balanced', 'ultra'] as Quality3D[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  className={quality3d === q ? 'primary' : 'secondary'}
                  onClick={() => setQuality3d(q)}
                >
                  <span className="caps">{q}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="actions">
          <button type="button" className={enable3d ? 'primary' : 'secondary'} onClick={() => setEnable3d(!enable3d)}>
            3D WebGL Scenes: {enable3d ? 'Enabled' : 'Disabled (SVG fallback)'}
          </button>
          <button
            type="button"
            className={pauseAnimations ? 'primary' : 'secondary'}
            onClick={() => setPauseAnimations(!pauseAnimations)}
          >
            Reduced Motion / Pause Animation: {pauseAnimations ? 'Paused' : 'Active'}
          </button>
        </div>
      </section>

      <section id="account" className="panel stack">
        <div className="section-head">
          <div>
            <h2>Optional Account Access</h2>
            <p className="muted">
              No login is required to explore DocuFlow. Registered operators can optionally sign in or create a private
              persistent organization here.
            </p>
          </div>
          <Tag value={mode === 'authenticated' ? 'positive' : 'demo'} />
        </div>

        {authError ? (
          <div role="alert" className="error">
            {authError}
          </div>
        ) : null}
        {authNote ? <div className="banner banner-demo">{authNote}</div> : null}

        {!liveAuthAvailable ? (
          <div className="banner banner-warn">
            Account sign-in and registration require a connected backend database. Currently running in explicitly
            labeled local sandbox mode.
          </div>
        ) : mode === 'authenticated' ? (
          <div className="actions">
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                await signOutToGuest();
                await loadSettings();
                setAuthNote('Signed out and transitioned into a fresh isolated guest workspace.');
              }}
            >
              <LogOut size={14} />
              Sign out to guest workspace
            </button>
          </div>
        ) : (
          <form onSubmit={handleAccountSubmit} key={String(authCreating)} className="stack">
            <div className="grid-two">
              {authCreating ? (
                <>
                  <label>
                    Full name
                    <input name="name" autoComplete="name" required maxLength={150} />
                  </label>
                  <label>
                    Organization
                    <input name="org" autoComplete="organization" required maxLength={150} />
                  </label>
                </>
              ) : null}
              <label>
                Email
                <input name="email" type="email" autoComplete="email" required />
              </label>
              <label>
                Password
                <div className="pw-wrap">
                  <input
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authCreating ? 'new-password' : 'current-password'}
                    required
                    minLength={authCreating ? 8 : 1}
                  />
                  <button
                    type="button"
                    className="pw-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
              {authCreating ? (
                <label>
                  Confirm password
                  <div className="pw-wrap">
                    <input
                      name="confirm_password"
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                    />
                    <button
                      type="button"
                      className="pw-toggle"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>
              ) : null}
            </div>
            <div className="actions">
              <button className="primary" disabled={authBusy}>
                {authBusy ? 'Authenticating…' : authCreating ? 'Create workspace account' : 'Sign in'}
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                className="text-button"
                disabled={authBusy}
                onClick={() => {
                  setAuthCreating(!authCreating);
                  setAuthError('');
                }}
              >
                {authCreating ? 'Sign in to an existing account' : 'Create private workspace account'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="panel stack">
        <div className="section-head">
          <div>
            <h2>Isolated Synthetic Demo Dataset</h2>
            <p className="muted">
              Populate up to 100 synthetic real estate leads and related records marked with DEMO labels. Real records
              are never modified or deleted.
            </p>
          </div>
          {demoStatus ? <Tag value={demoStatus.demo_leads > 0 ? 'demo' : 'approved'} /> : null}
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
