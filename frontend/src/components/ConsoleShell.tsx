"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { api, getAuthToken } from '@/lib/api';
import { message, type Profile, type ReadinessStatus } from '@/lib/types';
import Sidebar from './Sidebar';
import Header from './Header';
import { Brand } from './ConsoleUI';

const ProfileContext = createContext<Profile | null>(null);
export function useProfile() {
  return useContext(ProfileContext)!;
}

export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checking, setChecking] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [readiness, setReadiness] = useState<ReadinessStatus | null>(null);
  const [readinessError, setReadinessError] = useState('');
  const [checkingConn, setCheckingConn] = useState(true);

  const menu = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  const checkConnectivity = useCallback(async () => {
    setCheckingConn(true);
    setReadinessError('');
    try {
      const status = await api.health.checkReady();
      setReadiness(status);
      if (!status.ready) {
        setReadinessError(status.database?.reason || 'Backend database is not ready.');
      }
    } catch (reason) {
      setReadiness(null);
      setReadinessError(message(reason));
    } finally {
      setCheckingConn(false);
    }
  }, []);

  useEffect(() => {
    let current = true;
    localStorage.removeItem('docuflow_token');
    localStorage.removeItem('docuflow_org_id');

    const reset = () => {
      setProfile(null);
      setError('');
      setCreating(false);
      setShowPassword(false);
      setShowConfirmPassword(false);
      menu.current?.close();
      checkConnectivity();
    };

    window.addEventListener('docuflow-signout', reset);
    if (getAuthToken()) {
      api.auth
        .getMe()
        .then((p) => {
          if (current) setProfile(p);
        })
        .catch((e) => {
          if (current) setError(message(e));
        })
        .finally(() => {
          if (current) setChecking(false);
        });
    } else {
      setChecking(false);
      checkConnectivity();
    }

    return () => {
      current = false;
      window.removeEventListener('docuflow-signout', reset);
    };
  }, [checkConnectivity]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const val = (key: string) => String(values.get(key) || '');
    const password = val('password');

    if (creating) {
      const confirmPassword = val('confirm_password');
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    setError('');
    try {
      if (creating) {
        await api.auth.register(val('email').trim(), val('name').trim(), password, val('org').trim());
      } else {
        await api.auth.login(val('email').trim(), password);
      }
      setProfile(await api.auth.getMe());
      if (pathname !== '/') router.push('/');
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function enterDemo() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.auth.enterDemo();
      setProfile(await api.auth.getMe());
      if (pathname !== '/') router.push('/');
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <main className="status-box" role="status">Opening workspace…</main>;

  if (!profile) {
    const connState = checkingConn
      ? 'checking'
      : readiness?.ready
      ? 'ready'
      : readiness
      ? 'degraded'
      : 'offline';

    return (
      <main className="auth">
        <div className="auth-intro">
          <Brand />
          <div className="stack">
            <h1>From Documents to Verified Decisions.</h1>
            <p>
              Enterprise AI Agent OS converting unstructured property inquiries into human-approved CRM records with
              cryptographic Proof of Execution.
            </p>
          </div>
          <div className="auth-stages" aria-label="Execution lifecycle">
            <div className="auth-stage pulse">
              <FileText size={16} />
              <span>Document Intelligence</span>
            </div>
            <div className="auth-stage">
              <Bot size={16} />
              <span>Agent Orchestration</span>
            </div>
            <div className="auth-stage">
              <ShieldCheck size={16} />
              <span>Human Approval</span>
            </div>
            <div className="auth-stage">
              <CheckCircle2 size={16} />
              <span>Verified Execution</span>
            </div>
          </div>
        </div>

        <section className="auth-form">
          <div className="conn-bar" aria-live="polite">
            <span>
              <span
                className={`conn-dot ${
                  connState === 'ready' ? 'ok' : connState === 'degraded' || connState === 'checking' ? 'warn' : 'err'
                }`}
              />
              {connState === 'checking'
                ? 'Checking service connectivity…'
                : connState === 'ready'
                ? `Backend ready (${readiness?.database?.dialect || 'connected'})`
                : connState === 'degraded'
                ? 'Backend reachable — database unready'
                : 'Backend service unreachable'}
            </span>
            <button
              type="button"
              className="text-button"
              style={{ padding: 0, fontSize: 12 }}
              onClick={checkConnectivity}
              disabled={checkingConn}
            >
              <RefreshCw size={12} />
              Retry connection
            </button>
          </div>

          {readinessError && !error ? (
            <p className="error" role="alert" style={{ fontSize: 12 }}>
              {readinessError}
            </p>
          ) : null}

          <h2>{creating ? 'Create your workspace' : 'Sign in to DocuFlow'}</h2>

          <form onSubmit={submit} key={String(creating)}>
            {creating ? (
              <>
                <div className="field">
                  <label htmlFor="auth-name">Full name</label>
                  <input id="auth-name" name="name" autoComplete="name" required maxLength={150} />
                </div>
                <div className="field">
                  <label htmlFor="auth-org">Organization</label>
                  <input id="auth-org" name="org" autoComplete="organization" required maxLength={150} />
                </div>
              </>
            ) : null}

            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input id="auth-email" name="email" type="email" autoComplete="email" required />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="pw-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  required
                  minLength={creating ? 8 : 1}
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
            </div>

            {creating ? (
              <div className="field">
                <label htmlFor="auth-confirm-password">Confirm password</label>
                <div className="pw-wrap">
                  <input
                    id="auth-confirm-password"
                    name="confirm_password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    className="pw-toggle"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="error" role="alert">
                {error}
              </p>
            ) : null}

            <button className="primary" disabled={busy}>
              {busy ? 'Opening workspace…' : creating ? 'Create account' : 'Sign in'}
              <ArrowRight size={16} />
            </button>
          </form>

          <div className="actions" style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                setCreating(!creating);
                setError('');
              }}
            >
              {creating ? 'Sign in to an existing account' : 'Create account'}
            </button>

            <button
              type="button"
              className="secondary"
              disabled={busy || readiness?.guest_demo_enabled === false}
              onClick={enterDemo}
            >
              <Sparkles size={14} />
              Launch Judge Demo
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <ProfileContext.Provider value={profile}>
      <div className="shell">
        <a className="skip" href="#content">
          Skip to content
        </a>
        <aside className="desktop-sidebar">
          <Sidebar />
        </aside>
        <dialog ref={menu} className="nav-dialog" aria-label="Navigation">
          <button className="icon close-nav" onClick={() => menu.current?.close()} aria-label="Close navigation">
            <X size={18} />
          </button>
          <Sidebar close={() => menu.current?.close()} />
        </dialog>
        <div className="content">
          <Header profile={profile} openMenu={() => menu.current?.showModal()} />
          <main id="content" className="canvas">
            {children}
          </main>
        </div>
      </div>
    </ProfileContext.Provider>
  );
}
