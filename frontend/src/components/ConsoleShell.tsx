"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, ShieldAlert, X } from 'lucide-react';
import {
  api,
  disableSandboxMode,
  enableSandboxMode,
  ensureGuestOrSession,
  getLastReadiness,
  getSandboxReason,
  isGuestFlagSet,
  isSandboxMode,
  signOutToGuest,
} from '@/lib/api';
import type { Profile, ReadinessStatus, SessionMode } from '@/lib/types';
import { usePreferences } from '@/lib/preferences';
import Sidebar from './Sidebar';
import Header from './Header';
import CommandPalette from './CommandPalette';
import CopilotDrawer from './CopilotDrawer';
import VoiceCommander from './VoiceCommander';

const FALLBACK_PROFILE: Profile = {
  user: { full_name: 'Guest Operator', email: 'guest@docuflow.local' },
  current_organization: {
    id: 'initializing',
    name: 'DocuFlow Guest Workspace',
    role: 'owner',
    is_demo_guest: true,
  },
};

export interface SessionContextValue {
  profile: Profile;
  mode: SessionMode;
  readiness: ReadinessStatus | null;
  sandboxReason: string;
  refreshSession: () => Promise<void>;
  retryLiveBackend: () => Promise<void>;
  resetToFreshGuest: () => Promise<void>;
}

const ProfileContext = createContext<Profile>(FALLBACK_PROFILE);
const SessionContext = createContext<SessionContextValue>({
  profile: FALLBACK_PROFILE,
  mode: 'initializing',
  readiness: null,
  sandboxReason: '',
  refreshSession: async () => {},
  retryLiveBackend: async () => {},
  resetToFreshGuest: async () => {},
});

export function useProfile(): Profile {
  return useContext(ProfileContext);
}

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}

export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  const { sidebarCollapsed } = usePreferences();
  const [profile, setProfile] = useState<Profile>(FALLBACK_PROFILE);
  const [mode, setMode] = useState<SessionMode>('initializing');
  const [readiness, setReadiness] = useState<ReadinessStatus | null>(null);
  const [sandboxReason, setSandboxReason] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const menu = useRef<HTMLDialogElement>(null);

  const syncSession = useCallback(async () => {
    try {
      await ensureGuestOrSession();
      const me = await api.auth.getMe();
      setProfile(me);
      if (isSandboxMode()) {
        setMode('sandbox');
        setSandboxReason(getSandboxReason());
      } else if (me.current_organization.is_demo_guest || isGuestFlagSet()) {
        setMode('guest');
        setSandboxReason('');
      } else {
        setMode('authenticated');
        setSandboxReason('');
      }
      api.approvals
        .list('pending')
        .then((rows) => setPendingApprovals(rows.length))
        .catch(() => {});
    } catch (err) {
      const reason =
        err instanceof Error && err.message
          ? err.message
          : 'Session initialization fell back to local browser sandbox.';
      enableSandboxMode(reason);
      setMode('sandbox');
      setSandboxReason(reason);
    }

    const cached = getLastReadiness();
    if (cached) {
      setReadiness(cached);
    } else {
      try {
        const r = await api.health.checkReady();
        setReadiness(r);
      } catch {
        setReadiness(null);
      }
    }
  }, []);

  const retryLiveBackend = useCallback(async () => {
    setRetrying(true);
    try {
      const r = await api.health.checkReady();
      setReadiness(r);
      if (r.ready) {
        disableSandboxMode();
        // signOutToGuest already re-bootstraps and dispatches docuflow-session-changed -> syncSession
        await signOutToGuest();
      } else {
        const reason = r.database?.reason || 'Backend database is still unready.';
        enableSandboxMode(reason);
        setMode('sandbox');
        setSandboxReason(reason);
      }
    } catch {
      setReadiness(null);
    } finally {
      setRetrying(false);
    }
  }, []);

  const resetToFreshGuest = useCallback(async () => {
    setRetrying(true);
    try {
      await signOutToGuest();
      await syncSession();
    } finally {
      setRetrying(false);
    }
  }, [syncSession]);

  useEffect(() => {
    localStorage.removeItem('docuflow_token');
    localStorage.removeItem('docuflow_org_id');
    void syncSession();

    const handleSessionChange = () => {
      menu.current?.close();
      void syncSession();
    };
    const handleDataUpdated = () => {
      api.approvals
        .list('pending')
        .then((rows) => setPendingApprovals(rows.length))
        .catch(() => {});
    };
    const handleKeys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setCopilotOpen((v) => !v);
      }
    };

    window.addEventListener('docuflow-session-changed', handleSessionChange);
    window.addEventListener('docuflow-data-updated', handleDataUpdated);
    window.addEventListener('keydown', handleKeys);
    return () => {
      window.removeEventListener('docuflow-session-changed', handleSessionChange);
      window.removeEventListener('docuflow-data-updated', handleDataUpdated);
      window.removeEventListener('keydown', handleKeys);
    };
  }, [syncSession]);

  return (
    <SessionContext.Provider
      value={{
        profile,
        mode,
        readiness,
        sandboxReason,
        refreshSession: syncSession,
        retryLiveBackend,
        resetToFreshGuest,
      }}
    >
      <ProfileContext.Provider value={profile}>
        <div className="shell">
          <a className="skip" href="#content">
            Skip to content
          </a>
          <aside className={`desktop-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
            <Sidebar />
          </aside>
          <dialog ref={menu} className="nav-dialog" aria-label="Navigation">
            <button className="icon close-nav" onClick={() => menu.current?.close()} aria-label="Close navigation">
              <X size={18} />
            </button>
            <Sidebar close={() => menu.current?.close()} />
          </dialog>
          <div className="content">
            <Header
              profile={profile}
              mode={mode}
              readiness={readiness}
              pendingApprovalsCount={pendingApprovals}
              openMenu={() => menu.current?.showModal()}
              onResetGuest={resetToFreshGuest}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              onOpenCopilot={() => setCopilotOpen(true)}
              onOpenVoice={() => setVoiceOpen(true)}
            />
            {mode === 'sandbox' ? (
              <div className="sandbox-strip" role="status">
                <div className="actions">
                  <ShieldAlert size={15} />
                  <strong>LOCAL SANDBOX MODE</strong>
                  <span>
                    {sandboxReason || 'Backend database unavailable — running deterministic browser workspace.'}
                  </span>
                </div>
                <div className="actions">
                  <button type="button" className="secondary" onClick={retryLiveBackend} disabled={retrying}>
                    <RefreshCw size={13} />
                    {retrying ? 'Checking…' : 'Retry backend'}
                  </button>
                  <Link href="/settings" className="text-button" style={{ padding: '4px 8px' }}>
                    Diagnostics
                  </Link>
                </div>
              </div>
            ) : null}
            <main id="content" className="canvas">
              {children}
            </main>
          </div>
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <CopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
          <VoiceCommander open={voiceOpen} onClose={() => setVoiceOpen(false)} />
        </div>
      </ProfileContext.Provider>
    </SessionContext.Provider>
  );
}
