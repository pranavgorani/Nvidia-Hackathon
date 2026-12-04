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
  type Contact,
  type Lead,
  type LeadView,
  type PagedResponse,
  type PropertyItem,
  type TaskItem,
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
  const [sectionTab, setSectionTab] = useState<'leads' | 'contacts' | 'properties' | 'tasks'>('leads');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [properties, setProperties] = useState<PropertyItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [secondaryLoading, setSecondaryLoading] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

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

  const loadSecondary = useCallback(async () => {
    try {
      setSecondaryLoading(true);
      const [c, p, t] = await Promise.all([
        api.crm.getContacts(search.trim() || undefined),
        api.crm.getProperties(),
        api.crm.getTasks(),
      ]);
      setContacts(c);
      setProperties(p);
      setTasks(t);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSecondaryLoading(false);
    }
  }, [search]);

  useEffect(() => {
    if (sectionTab === 'leads') {
      loadLeads();
    } else {
      void loadSecondary();
    }
    const onRefresh = () => {
      void loadLeads();
      if (sectionTab !== 'leads') void loadSecondary();
    };
    const onSessionChange = () => {
      setSelectedLead(null);
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    window.addEventListener('docuflow-session-changed', onSessionChange);
    return () => {
      window.removeEventListener('docuflow-data-updated', onRefresh);
      window.removeEventListener('docuflow-session-changed', onSessionChange);
    };
  }, [loadLeads, loadSecondary, sectionTab]);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    try {
      setCreatingTask(true);
      setActionError('');
      await api.crm.createTask({ title: newTaskTitle.trim(), priority: 'medium' });
      setNewTaskTitle('');
      await loadSecondary();
    } catch (err) {
      setActionError(message(err));
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleToggleTask(task: TaskItem) {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    try {
      setActionError('');
      await api.crm.updateTaskStatus(task.id, nextStatus);
      await loadSecondary();
    } catch (err) {
      setActionError(message(err));
    }
  }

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

      <div className="actions">
        {(
          [
            ['leads', 'Leads Pipeline'],
            ['contacts', 'Contacts'],
            ['properties', 'Properties'],
            ['tasks', 'Follow-up Tasks'],
          ] as const
        ).map(([tabId, label]) => (
          <button
            key={tabId}
            type="button"
            className={sectionTab === tabId ? 'primary' : 'secondary'}
            onClick={() => setSectionTab(tabId)}
          >
            {label}
          </button>
        ))}
      </div>

      {sectionTab === 'leads' ? (
        <>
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
        </>
      ) : null}

      {sectionTab === 'contacts' ? (
        <section className="panel stack">
          <div className="section-head">
            <h2>Contacts Directory ({contacts.length})</h2>
            <button className="secondary" onClick={() => void loadSecondary()}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
          {secondaryLoading ? (
            <LoadState loading={true} error="" reload={loadSecondary} />
          ) : contacts.length === 0 ? (
            <p className="empty">No contacts recorded in this workspace.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Company</th>
                    <th>Dataset</th>
                  </tr>
                </thead>
                <tbody>
                  {contacts.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.first_name} {c.last_name}</strong></td>
                      <td>{c.email || '—'}</td>
                      <td className="mono">{c.phone || '—'}</td>
                      <td>{c.company || '—'}</td>
                      <td>{c.is_demo ? <DemoBadge /> : <Tag value="real" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {sectionTab === 'properties' ? (
        <section className="panel stack">
          <div className="section-head">
            <h2>Property Inventory ({properties.length})</h2>
            <button className="secondary" onClick={() => void loadSecondary()}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
          {secondaryLoading ? (
            <LoadState loading={true} error="" reload={loadSecondary} />
          ) : properties.length === 0 ? (
            <p className="empty">No property inventory records in this workspace.</p>
          ) : (
            <div className="data-list">
              {properties.map((p) => (
                <div key={p.id} className="data-row">
                  <div>
                    <strong>{p.title} {p.is_demo ? <DemoBadge /> : null}</strong>
                    <small>{p.address} · {p.city} · {p.bedrooms} BHK · {p.square_feet} sq ft</small>
                  </div>
                  <div className="actions">
                    <span className="mono">₹{Math.round(p.price).toLocaleString()}</span>
                    <Tag value={p.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {sectionTab === 'tasks' ? (
        <section className="panel stack">
          <div className="section-head">
            <h2>Follow-up Tasks ({tasks.length})</h2>
            <button className="secondary" onClick={() => void loadSecondary()}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
          <form onSubmit={handleCreateTask} className="actions">
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add follow-up task…"
              style={{ flex: 1, minWidth: 220 }}
            />
            <button className="primary" disabled={creatingTask}>
              <Plus size={14} />
              {creatingTask ? 'Adding…' : 'Add task'}
            </button>
          </form>
          {secondaryLoading ? (
            <LoadState loading={true} error="" reload={loadSecondary} />
          ) : tasks.length === 0 ? (
            <p className="empty">No follow-up tasks scheduled yet.</p>
          ) : (
            <div className="data-list">
              {tasks.map((t) => (
                <div key={t.id} className="data-row">
                  <div>
                    <strong>{t.title} {t.is_demo ? <DemoBadge /> : null}</strong>
                    <small>{t.description || 'Follow-up reminder'}</small>
                  </div>
                  <div className="actions">
                    <Tag value={t.priority} />
                    <Tag value={t.status} />
                    <button type="button" className="secondary" onClick={() => void handleToggleTask(t)}>
                      {t.status === 'completed' ? 'Reopen' : 'Complete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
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

          <div className="panel panel-sage stack" style={{ padding: 14 }}>
            <div className="section-head">
              <strong>Predictive Lead Intelligence (Heuristic)</strong>
              <span className="tag ai">
                Completeness{' '}
                {Math.round(
                  ([
                    selectedLead.lead.email,
                    selectedLead.lead.phone,
                    selectedLead.lead.preferred_location,
                    selectedLead.lead.budget_range,
                    selectedLead.lead.property_type,
                  ].filter(Boolean).length /
                    5) *
                    100
                )}
                %
              </span>
            </div>
            <small className="muted">
              Heuristic check only (not a calibrated probability):{' '}
              {[
                !selectedLead.lead.email && 'missing email',
                !selectedLead.lead.phone && 'missing phone',
                !selectedLead.lead.budget_range && 'missing budget band',
                !selectedLead.lead.preferred_location && 'missing city',
              ]
                .filter(Boolean)
                .join(', ') || 'all key intake fields populated'}.
              Priority is {human(selectedLead.lead.priority)}.
            </small>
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
