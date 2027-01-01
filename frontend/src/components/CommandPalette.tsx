"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ClipboardCheck,
  FileText,
  History,
  Layers,
  LayoutDashboard,
  ScrollText,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { message, type AnalyticsQueryResult } from '@/lib/types';

const ROUTES = [
  { href: '/', label: 'Overview — Command Center', keywords: 'dashboard home metrics bento', icon: LayoutDashboard },
  { href: '/workspace', label: 'AI Agent Workspace', keywords: 'agent run orchestrate intake', icon: Workflow },
  { href: '/documents', label: 'Document Intelligence Studio', keywords: 'upload pdf txt extract review', icon: FileText },
  { href: '/crm', label: 'CRM Intelligence', keywords: 'leads contacts properties tasks kanban', icon: Users },
  { href: '/approvals', label: 'Approval Center', keywords: 'approve reject governance hitsl', icon: ClipboardCheck },
  { href: '/automations', label: 'Workflow Automation & History', keywords: 'runs timeline automations', icon: History },
  { href: '/skills', label: 'AI Skills & NVIDIA Model Arena', keywords: 'skills models nim nebius gemini', icon: Layers },
  { href: '/audit', label: 'Audit & Security Explorer', keywords: 'audit graph security logs export', icon: ScrollText },
  { href: '/settings', label: 'Settings & Theme Controls', keywords: 'theme light dark 3d diagnostics account', icon: SlidersHorizontal },
];

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [nlResult, setNlResult] = useState<AnalyticsQueryResult | null>(null);
  const [nlBusy, setNlBusy] = useState(false);
  const [nlError, setNlError] = useState('');
  const [quickItems, setQuickItems] = useState<{ label: string; sub: string; href: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNlResult(null);
    setNlError('');
    try {
      const saved = JSON.parse(sessionStorage.getItem('docuflow_recent_cmds') || '[]');
      if (Array.isArray(saved)) {
        setRecent(saved.filter((x): x is string => typeof x === 'string').slice(0, 4));
      }
    } catch {
      setRecent([]);
    }
    setTimeout(() => inputRef.current?.focus(), 30);

    Promise.all([api.crm.getLeads(), api.documents.list()])
      .then(([leads, docs]) => {
        const mapped = [
          ...leads.slice(0, 5).map((l) => ({
            label: `Lead: ${l.contact_name}`,
            sub: `${l.preferred_location || 'Location TBD'} · ${l.status}`,
            href: '/crm',
          })),
          ...docs.slice(0, 4).map((d) => ({
            label: `Doc: ${d.original_name}`,
            sub: d.processing_status,
            href: '/documents',
          })),
        ];
        setQuickItems(mapped);
      })
      .catch(() => {});
  }, [open]);

  const recordRecent = useCallback((text: string) => {
    try {
      const prev = JSON.parse(sessionStorage.getItem('docuflow_recent_cmds') || '[]');
      const next = [text, ...(Array.isArray(prev) ? prev.filter((x) => x !== text) : [])].slice(0, 5);
      sessionStorage.setItem('docuflow_recent_cmds', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const navigateTo = useCallback(
    (href: string, label: string) => {
      recordRecent(label);
      onClose();
      router.push(href);
    },
    [onClose, recordRecent, router]
  );

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ROUTES;
    return ROUTES.filter(
      (r) => r.label.toLowerCase().includes(q) || r.keywords.toLowerCase().includes(q) || r.href.includes(q)
    );
  }, [query]);

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quickItems.slice(0, 5);
    return quickItems.filter((item) => item.label.toLowerCase().includes(q) || item.sub.toLowerCase().includes(q));
  }, [query, quickItems]);

  async function runAnalytics() {
    if (!query.trim()) return;
    try {
      setNlBusy(true);
      setNlError('');
      recordRecent(query.trim());
      setNlResult(await api.intelligence.queryAnalytics(query.trim()));
    } catch (err) {
      setNlError(message(err));
    } finally {
      setNlBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'flex-start', paddingTop: '8vh' }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="modal stack"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-head">
          <div className="actions" style={{ flex: 1 }}>
            <Search size={16} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'Enter' && query.trim().length > 4) void runAnalytics();
              }}
              placeholder="Jump to page, search records, or ask analytics (e.g. pending approvals)…"
            />
          </div>
          <button type="button" className="icon" onClick={onClose} aria-label="Close command palette">
            <X size={16} />
          </button>
        </div>

        {query.trim().length >= 3 ? (
          <div className="actions">
            <button type="button" className="primary" onClick={() => void runAnalytics()} disabled={nlBusy}>
              <Sparkles size={14} />
              {nlBusy ? 'Running analytics query…' : `Run NL Analytics: "${query.trim()}"`}
            </button>
          </div>
        ) : null}

        {nlError ? <div className="error">{nlError}</div> : null}

        {nlResult ? (
          <div className="panel panel-sage stack">
            <div className="section-head">
              <strong>{nlResult.answer}</strong>
              <span className="tag ai mono">{nlResult.data_source}</span>
            </div>
            {nlResult.series.length > 0 ? (
              <div className="data-list">
                {nlResult.series.slice(0, 5).map((s, idx) => (
                  <div key={`${s.label}-${idx}`} className="data-row">
                    <span>{s.label}</span>
                    <span className="mono">{s.value}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="stack" style={{ gap: 8 }}>
          <small className="sidebar-label" style={{ padding: 0 }}>Navigation</small>
          <div className="data-list">
            {filteredRoutes.map(({ href, label, icon: Icon }) => (
              <button
                key={href}
                type="button"
                className="data-row"
                style={{ width: '100%', background: 'transparent', borderLeft: 0, borderRight: 0, borderTop: 0, cursor: 'pointer', textAlign: 'left' }}
                onClick={() => navigateTo(href, label)}
              >
                <span className="actions">
                  <Icon size={15} />
                  <strong>{label}</strong>
                </span>
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
        </div>

        {filteredRecords.length > 0 ? (
          <div className="stack" style={{ gap: 8 }}>
            <small className="sidebar-label" style={{ padding: 0 }}>Workspace Records</small>
            <div className="data-list">
              {filteredRecords.map((rec, idx) => (
                <button
                  key={`${rec.label}-${idx}`}
                  type="button"
                  className="data-row"
                  style={{ width: '100%', background: 'transparent', borderLeft: 0, borderRight: 0, borderTop: 0, cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => navigateTo(rec.href, rec.label)}
                >
                  <div>
                    <strong>{rec.label}</strong>
                    <small>{rec.sub}</small>
                  </div>
                  <ArrowRight size={14} />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {recent.length > 0 ? (
          <div className="actions">
            <small className="muted">Recent:</small>
            {recent.map((r) => (
              <button key={r} type="button" className="tag" onClick={() => setQuery(r)} style={{ cursor: 'pointer' }}>
                {r}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
