"use client";

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ClipboardCheck,
  FileText,
  History,
  Layers,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  SlidersHorizontal,
  Users,
  Workflow,
} from 'lucide-react';
import { Brand } from './ConsoleUI';
import { usePreferences } from '@/lib/preferences';

const GROUPS = [
  {
    label: 'Command Center',
    items: [
      { href: '/', name: 'Overview', icon: LayoutDashboard },
      { href: '/workspace', name: 'Agent Workspace', icon: Workflow },
      { href: '/documents', name: 'Documents', icon: FileText },
    ],
  },
  {
    label: 'Operations & CRM',
    items: [
      { href: '/crm', name: 'CRM Leads', icon: Users },
      { href: '/approvals', name: 'Approvals', icon: ClipboardCheck },
      { href: '/automations', name: 'Workflow History', icon: History },
    ],
  },
  {
    label: 'Intelligence & System',
    items: [
      { href: '/skills', name: 'Skills Registry', icon: Layers },
      { href: '/audit', name: 'Audit Trail', icon: ScrollText },
      { href: '/settings', name: 'Settings', icon: SlidersHorizontal },
    ],
  },
];

export default function Sidebar({ close }: { close?: () => void }) {
  const path = usePathname();
  const { sidebarCollapsed, setSidebarCollapsed } = usePreferences();

  return (
    <div className="sidebar">
      <div className="sidebar-top">
        <Brand />
        {!close ? (
          <button
            type="button"
            className="icon"
            style={{ minWidth: 30, minHeight: 30 }}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        ) : null}
      </div>

      <nav aria-label="Main navigation">
        {GROUPS.map((group) => (
          <div key={group.label} className="sidebar-group">
            <span className="sidebar-label">{group.label}</span>
            {group.items.map(({ href, name, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={path === href ? 'page' : undefined}
                onClick={close}
                title={name}
              >
                <Icon size={17} style={{ flexShrink: 0 }} />
                <span className="nav-text">{name}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
    </div>
  );
}
