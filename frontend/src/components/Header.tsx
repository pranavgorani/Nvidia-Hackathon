"use client";

import Link from 'next/link';
import { Building2, LogOut, Menu, RotateCcw, UserCheck } from 'lucide-react';
import type { Profile, SessionMode } from '@/lib/types';

export default function Header({
  profile,
  mode,
  openMenu,
  onResetGuest,
}: {
  profile: Profile;
  mode: SessionMode;
  openMenu: () => void;
  onResetGuest: () => Promise<void>;
}) {
  return (
    <header className="topbar">
      <button className="icon mobile-menu" aria-label="Open navigation" onClick={openMenu}>
        <Menu size={20} />
      </button>
      <Building2 size={17} className="org-icon" />
      <div className="org">{profile.current_organization.name}</div>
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
      <div className="account">
        <span>{profile.user.full_name}</span>
        <small>{profile.current_organization.role}</small>
      </div>
      <Link href="/settings#account" className="icon" title="Account & Settings" aria-label="Account and Settings">
        <UserCheck size={17} />
      </Link>
      {mode === 'authenticated' ? (
        <button
          className="icon"
          title="Sign out to isolated guest workspace"
          aria-label="Sign out"
          onClick={() => void onResetGuest()}
        >
          <LogOut size={17} />
        </button>
      ) : (
        <button
          className="icon"
          title="Reset to a fresh isolated guest session"
          aria-label="New guest workspace"
          onClick={() => void onResetGuest()}
        >
          <RotateCcw size={16} />
        </button>
      )}
    </header>
  );
}
