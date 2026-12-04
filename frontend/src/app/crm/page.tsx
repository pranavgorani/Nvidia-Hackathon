"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  human,
  localTime,
  message,
  type Lead,
  type LeadView,
  type PagedResponse,
} from '@/lib/types';
import { DemoBadge, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';

const STATUSES = [
  'new',
  'contacted',
  'qualified',
  'site_visit_scheduled',
  'negotiation',
  'won',
  'lost',
];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

export default function CRMPage() {
  const [paged, setPaged] = useState<PagedResponse<Lead> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [demoFilter, setDemoFilter] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');

  const [selectedLead, setSelectedLead] = useState<LeadView | null>(null);
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const createModal = useRef<HTMLDialogElement>(null);
  const [creating, setCreating] = useState(false);
  const [newLead, setNewLead] = useState({
    contact_name: '',
    email: '',
    phone: '',
    preferred_location: '',
    property_type: '',
    budget_range: '',
    priority: 'medium',
  });

  const loadLeads = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await api.crm.getLeadsPaged({
        page,
        page_size: pageSize,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        search: search.trim() || undefined,
        is_demo: demoFilter || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setPaged(res);
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, priorityFilter, search, demoFilter, sortBy, sortDir]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  async function selectLead(leadId: string) {
    try {
      setActionError('');
      const detail = await api.crm.getLead(leadId);
      setSelectedLead(detail);
    } catch (err) {
      setActionError(message(err));
    }
  }

  async function handleStatusUpdate(leadId: string, status: string) {
    try {
      setActionError('');
      await api.crm.updateLead(leadId, { status });
      await loadLeads();
      await selectLead(leadId);
    } catch (err) {
      setActionError(message(err));
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead || !newNote.trim()) return;
    try {
      setSavingNote(true);
      setActionError('');
      await api.crm.addLeadNote(selectedLead.lead.id, newNote.trim());
      setNewNote('');
      await selectLead(selectedLead.lead.id);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSavingNote(false);
    }
  }

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    try {
      setCreating(true);
      setActionError('');
      const created = await api.crm.createLead({
        contact_name: newLead.contact_name,
        email: newLead.email || undefined,
        phone: newLead.phone || undefined,
        preferred_location: newLead.preferred_location || undefined,
        property_type: newLead.property_type || undefined,
        budget_range: newLead.budget_range || undefined,
        priority: newLead.priority,
      });
      createModal.current?.close();
      setNewLead({
        contact_name: '',
        email: '',
        phone: '',
        preferred_location: '',
        property_type: '',
        budget_range: '',
        priority: 'medium',
      });
      await loadLeads();
      await selectLead(created.id);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setCreating(false);
    }
  }

  const leads = paged?.items || [];
  const total = paged?.total || 0;
  const totalPages = paged?.total_pages || 1;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  return (
    <div className="stack">
      <PageTitle
        title="CRM Leads"
        description="Search, filter, paginate, and audit tenant-scoped property leads across real and labeled synthetic records."
      >
        <button className="secondary" onClick={() => setViewMode(viewMode === 'table' ? 'kanban' : 'table')}>
          {viewMode === 'table' ? 'Pipeline view' : 'Table view'}
        </button>
        <button className="secondary" onClick={() => api.crm.exportCsv().catch((e) => setActionError(message(e)))}>
          <Download size={14} />
          Export CSV
        </button>
        <button className="primary" onClick={() => createModal.current?.showModal()}>
          <Plus size={15} />
          New lead
        </button>
      </PageTitle>

      <LoadState loading={loading} error={loadError} reload={loadLeads} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}

      <section className="panel filters">
        <label>
          Search
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Name, email, phone, city…"
          />
        </label>
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {human(st)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {human(p)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Dataset
          <select
            value={demoFilter}
            onChange={(e) => {
              setDemoFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All records</option>
            <option value="false">Real records only</option>
            <option value="true">Demo records only</option>
          </select>
        </label>
        <label>
          Sort by
          <select
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              setSortBy(field);
              setSortDir(dir);
              setPage(1);
            }}
          >
            <option value="created_at:desc">Newest first</option>
            <option value="created_at:asc">Oldest first</option>
            <option value="contact_name:asc">Name (A-Z)</option>
            <option value="status:asc">Status</option>
            <option value="priority:desc">Priority</option>
          </select>
        </label>
        <label>
          Page size
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={10}>10 / page</option>
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>
        </label>
        <button className="secondary" onClick={loadLeads} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </section>

      {paged ? (
        <section className="panel stack">
          {leads.length === 0 ? (
            <p className="empty">No leads found matching your current filters.</p>
          ) : viewMode === 'table' ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Location & Interest</th>
                    <th>Budget</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => (
                    <tr
                      key={lead.id}
                      className={selectedLead?.lead.id === lead.id ? 'selected' : ''}
                      onClick={() => selectLead(lead.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <strong>
                          {lead.contact_name} {lead.is_demo ? <DemoBadge /> : null}
                        </strong>
                        <small className="muted break">
                          {lead.email || 'No email'} {lead.phone ? `· ${lead.phone}` : ''}
                        </small>
                      </td>
                      <td>
                        <div>{lead.preferred_location || 'Unspecified'}</div>
                        <small className="muted">{lead.property_type || 'Any type'}</small>
                      </td>
                      <td className="mono">{lead.budget_range || 'TBD'}</td>
                      <td>
                        <Tag value={lead.status} />
                      </td>
                      <td>
                        <Tag value={lead.priority} />
                      </td>
                      <td>
                        <small className="muted">{localTime(lead.created_at)}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="kanban">
              {STATUSES.map((st) => {
                const colLeads = leads.filter((l) => l.status === st);
                return (
                  <div key={st} className="kanban-col">
                    <div className="section-head">
                      <strong className="caps">{human(st)}</strong>
                      <span className="tag">{colLeads.length}</span>
                    </div>
                    {colLeads.map((lead) => (
                      <button
                        key={lead.id}
                        type="button"
                        className="kanban-card"
                        onClick={() => selectLead(lead.id)}
                      >
                        <strong>
                          {lead.contact_name} {lead.is_demo ? <DemoBadge /> : null}
                        </strong>
                        <small className="muted">{lead.preferred_location || 'Unspecified'}</small>
                        <small className="mono">{lead.budget_range || 'TBD'}</small>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          <div className="pagination">
            <span>
              Showing {rangeStart}–{rangeEnd} of {total} leads (Page {page} of {totalPages})
            </span>
            <div className="actions">
              <button
                className="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} />
                Previous
              </button>
              <button
                className="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {selectedLead ? (
        <section className="panel stack">
          <div className="section-head">
            <div>
              <h2>
                {selectedLead.lead.contact_name}{' '}
                {selectedLead.lead.is_demo ? <DemoBadge /> : null}
              </h2>
              <small className="muted">
                {selectedLead.lead.email || 'No email'} · {selectedLead.lead.phone || 'No phone'} · Source:{' '}
                {selectedLead.lead.source || 'Direct'}
              </small>
            </div>
            <div className="actions">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="muted">Status</span>
                <select
                  value={selectedLead.lead.status}
                  onChange={(e) => handleStatusUpdate(selectedLead.lead.id, e.target.value)}
                >
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {human(st)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="icon" aria-label="Close detail" onClick={() => setSelectedLead(null)}>
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="grid-two">
            <div className="stack">
              <h3>Notes</h3>
              <form onSubmit={handleAddNote} className="actions">
                <input
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Add an internal note…"
                  style={{ flex: 1 }}
                />
                <button type="submit" className="primary" disabled={savingNote}>
                  <Send size={14} />
                  Add note
                </button>
              </form>
              {selectedLead.notes.length === 0 ? (
                <p className="muted">No notes yet.</p>
              ) : (
                <div className="data-list">
                  {selectedLead.notes.map((n) => (
                    <div key={n.id} className="data-row">
                      <div>
                        <p>{n.content}</p>
                        <small>{localTime(n.created_at)}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="stack">
              <h3>Activity history</h3>
              {selectedLead.activities.length === 0 ? (
                <p className="muted">No activities logged.</p>
              ) : (
                <div className="data-list">
                  {selectedLead.activities.map((a) => (
                    <div key={a.id} className="data-row">
                      <div>
                        <strong className="caps">{human(a.activity_type)}</strong>
                        <small>{a.summary || a.details || ''}</small>
                      </div>
                      <small className="muted">{localTime(a.created_at)}</small>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : null}

      <dialog ref={createModal} className="modal" aria-label="Create new lead">
        <div className="section-head" style={{ marginBottom: 14 }}>
          <h2>New CRM Lead</h2>
          <button className="icon" aria-label="Close modal" onClick={() => createModal.current?.close()}>
            <X size={16} />
          </button>
        </div>
        <form onSubmit={handleCreateLead} className="stack">
          <label>
            Contact name
            <input
              required
              value={newLead.contact_name}
              onChange={(e) => setNewLead({ ...newLead, contact_name: e.target.value })}
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={newLead.email}
              onChange={(e) => setNewLead({ ...newLead, email: e.target.value })}
            />
          </label>
          <label>
            Phone
            <input
              value={newLead.phone}
              onChange={(e) => setNewLead({ ...newLead, phone: e.target.value })}
            />
          </label>
          <label>
            Preferred location
            <input
              value={newLead.preferred_location}
              onChange={(e) => setNewLead({ ...newLead, preferred_location: e.target.value })}
            />
          </label>
          <label>
            Property type
            <input
              value={newLead.property_type}
              onChange={(e) => setNewLead({ ...newLead, property_type: e.target.value })}
            />
          </label>
          <label>
            Budget range
            <input
              value={newLead.budget_range}
              onChange={(e) => setNewLead({ ...newLead, budget_range: e.target.value })}
            />
          </label>
          <label>
            Priority
            <select
              value={newLead.priority}
              onChange={(e) => setNewLead({ ...newLead, priority: e.target.value })}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {human(p)}
                </option>
              ))}
            </select>
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={creating}>
              {creating ? 'Creating…' : 'Create lead'}
            </button>
            <button type="button" className="secondary" onClick={() => createModal.current?.close()}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
