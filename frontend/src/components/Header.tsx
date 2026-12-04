"use client";

import { useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Bot,
  Building2,
  LogOut,
  Menu,
  Mic,
  Monitor,
  Moon,
  RotateCcw,
  Search,
  Sun,
  UserCheck,
} from 'lucide-react';
import type { Profile, ReadinessStatus, SessionMode } from '@/lib/types';
import { usePreferences } from '@/lib/preferences';

export default function Header({
  profile,
  mode,
  readiness,
  pendingApprovalsCount,
  openMenu,
  onResetGuest,
  onOpenCommandPalette,
  onOpenCopilot,
  onOpenVoice,
}: {
  profile: Profile;
  mode: SessionMode;
  readiness: ReadinessStatus | null;
  pendingApprovalsCount: number;
  openMenu: () => void;
  onResetGuest: () => Promise<void>;
  onOpenCommandPalette: () => void;
  onOpenCopilot: () => void;
  onOpenVoice: () => void;
}) {
  const { theme, cycleTheme } = usePreferences();
  const [notifOpen, setNotifOpen] = useState(false);

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'system' ? Monitor : Sun;
  const providerLabel = readiness?.ai_provider?.name || (mode === 'sandbox' ? 'sandbox' : 'configured');

  return (
    <header className="topbar">
      <button className="icon mobile-menu" aria-label="Open navigation" onClick={openMenu}>
        <Menu size={19} />
      </button>

      <Building2 size={16} className="org-icon" />
      <div className="org" title={profile.current_organization.name}>
        {profile.current_organization.name}
      </div>

      <span
        className={`tag ${
          mode === 'sandbox' ? 'waiting' : mode === 'authenticated' ? 'positive' : 'demo'
        }`}
      >
        {mode === 'sandbox'
          ? 'Local Sandbox'
          : mode === 'authenticated'
          ? 'Signed In'
          : mode === 'initializing'
          ? 'Connecting'
          : 'Isolated Guest'}
      </span>

      <button
        type="button"
        className="cmd-trigger"
        onClick={onOpenCommandPalette}
        aria-label="Open global search and command palette"
      >
        <span className="actions" style={{ gap: 6 }}>
          <Search size={14} />
          <span className="cmd-hint">Search & commands…</span>
        </span>
        <span className="kbd">Ctrl+K</span>
      </button>

      <div className="header-actions">
        <span className="tag ai-provider-chip" title="Configured AI model provider">
          AI: {providerLabel}
        </span>

        <button
          type="button"
          className="secondary"
          style={{ padding: '6px 10px', minHeight: 36 }}
          onClick={onOpenCopilot}
          title="Open Global AI Copilot (Ctrl+J)"
        >
          <Bot size={15} />
          <span className="cmd-hint">Copilot</span>
        </button>

        <button
          type="button"
          className="icon"
          onClick={onOpenVoice}
          title="AI Voice Commander"
          aria-label="Open Voice Commander"
        >
          <Mic size={16} />
        </button>

        <div className="icon-badge-wrap">
          <button
            type="button"
            className="icon"
            onClick={() => setNotifOpen((v) => !v)}
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell size={16} />
          </button>
          {pendingApprovalsCount > 0 ? (
            <span className="notif-count">{pendingApprovalsCount}</span>
          ) : null}
          {notifOpen ? (
            <div
              className="panel stack"
              style={{
                position: 'absolute',
                right: 0,
                top: 44,
                width: 270,
                zIndex: 50,
                padding: 14,
              }}
            >
              <div className="section-head">
                <strong style={{ fontSize: 13 }}>Governance Alerts</strong>
                <button type="button" className="text-button" style={{ fontSize: 12 }} onClick={() => setNotifOpen(false)}>
                  Close
                </button>
              </div>
              <small className="muted">
                {pendingApprovalsCount > 0
                  ? `${pendingApprovalsCount} action(s) await human approval before CRM writes execute.`
                  : 'All workflow approvals are currently settled.'}
              </small>
              <Link href="/approvals" className="primary" onClick={() => setNotifOpen(false)}>
                Open Approvals Center
              </Link>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="icon"
          onClick={cycleTheme}
          title={`Theme: ${theme} (click to cycle Light / Dark / System)`}
          aria-label={`Switch theme (current ${theme})`}
        >
          <ThemeIcon size={16} />
        </button>

        <div className="account">
          <span>{profile.user.full_name}</span>
          <small>{profile.current_organization.role}</small>
        </div>

        <Link href="/settings#account" className="icon" title="Account & Settings" aria-label="Account and Settings">
          <UserCheck size={16} />
        </Link>

        {mode === 'authenticated' ? (
          <button
            type="button"
            className="icon"
            title="Sign out to isolated guest workspace"
            aria-label="Sign out"
            onClick={() => void onResetGuest()}
          >
            <LogOut size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="icon"
            title="New isolated guest session"
            aria-label="New guest workspace"
            onClick={() => void onResetGuest()}
          >
            <RotateCcw size={15} />
          </button>
        )}
      </div>
    </header>
  );
}
