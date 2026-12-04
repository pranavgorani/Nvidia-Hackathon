import type {
  Approval,
  AuditEvent,
  Dashboard,
  DemoStatus,
  DocumentRow,
  Extraction,
  Fields,
  Lead,
  LeadView,
  PagedResponse,
  Profile,
  Provider,
  ReadinessStatus,
  Receipt,
  ReceiptVerification,
  Skill,
  Workflow,
  WorkflowView,
} from './types';

const TOKEN = 'docuflow_token';
const ORG = 'docuflow_org_id';
const REQUEST_TIMEOUT_MS = 25_000;

export function getAuthToken() {
  return typeof window === 'undefined' ? null : sessionStorage.getItem(TOKEN);
}

export function signOut() {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem(TOKEN);
    sessionStorage.removeItem(ORG);
    window.dispatchEvent(new Event('docuflow-signout'));
  }
}

interface Session {
  access_token: string;
  active_organization_id: string;
}

function buildHeaders(authenticated: boolean, extra?: HeadersInit, body?: BodyInit | null): Headers {
  const headers = new Headers(extra);
  if (authenticated && getAuthToken()) {
    headers.set('Authorization', 'Bearer ' + getAuthToken());
    const org = sessionStorage.getItem(ORG);
    if (org) headers.set('X-Organization-Id', org);
  }
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

function apiUrl(endpoint: string): string {
  return (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '') + endpoint;
}

async function request<T>(endpoint: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = buildHeaders(authenticated, options.headers, options.body);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(apiUrl(endpoint), {
      ...options,
      headers,
      cache: 'no-store',
      signal: options.signal ?? controller.signal,
    });
  } catch {
    throw new Error("We couldn't connect to the DocuFlow service. Please try again.");
  } finally {
    clearTimeout(timer);
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
  const reqId = (data && typeof data.request_id === 'string' && data.request_id) || res.headers.get('X-Request-ID');
  const refSuffix = reqId ? ` (Ref: ${reqId.slice(0, 8)})` : '';

  if (!res.ok) {
    if (res.status === 401 && authenticated) {
      signOut();
      throw new Error('Your session has expired. Please sign in again.');
    }
    if (res.status >= 500 || data === null) {
      const detail = typeof data?.detail === 'string' ? data.detail : '';
      if (res.status === 503 && detail) {
        throw new Error(`${detail}${refSuffix}`);
      }
      throw new Error(`We couldn't connect to the DocuFlow service. Please try again.${refSuffix}`);
    }
    const detail = data?.detail;
    const formatted =
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
        ? detail.map((x: { msg?: string }) => x.msg || '').filter(Boolean).join('. ')
        : `API request failed (${res.status}).`;
    throw new Error(`${formatted}${refSuffix}`);
  }

  if (data === null) {
    throw new Error(`We couldn't connect to the DocuFlow service. Please try again.${refSuffix}`);
  }
  return data;
}

async function downloadText(endpoint: string, filename: string) {
  const headers = buildHeaders(true);
  const res = await fetch(apiUrl(endpoint), { headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`Export failed (${res.status}).`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function authenticate(path: string, body: Fields) {
  const session = await request<Session>(
    '/api/auth/' + path,
    { method: 'POST', body: JSON.stringify(body) },
    false
  );
  sessionStorage.setItem(TOKEN, session.access_token);
  sessionStorage.setItem(ORG, session.active_organization_id);
}

export const api = {
  health: {
    checkReady: async (): Promise<ReadinessStatus> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(apiUrl('/api/ready'), { cache: 'no-store', signal: controller.signal });
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
        if (data && typeof data.ready === 'boolean') return data as ReadinessStatus;
        throw new Error("We couldn't connect to the DocuFlow service. Please try again.");
      } catch {
        throw new Error("We couldn't connect to the DocuFlow service. Please try again.");
      } finally {
        clearTimeout(timer);
      }
    },
  },
  auth: {
    login: (email: string, password: string) => authenticate('login', { email, password }),
    register: (email: string, full_name: string, password: string, organization_name: string) =>
      authenticate('register', { email, full_name, password, organization_name }),
    enterDemo: async () => {
      const session = await request<Session>('/api/demo/session', { method: 'POST' }, false);
      sessionStorage.setItem(TOKEN, session.access_token);
      sessionStorage.setItem(ORG, session.active_organization_id);
    },
    getMe: () => request<Profile>('/api/auth/me'),
  },
  dashboard: {
    getMetrics: () => request<Dashboard>('/api/dashboard/metrics'),
    checkProvider: () => request<Provider>('/api/dashboard/provider/check', { method: 'POST' }),
  },
  crm: {
    getLeads: (status?: string, search?: string) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (search) params.set('search', search);
      return request<Lead[]>('/api/crm/leads?' + params);
    },
    getLeadsPaged: (opts: {
      page?: number;
      page_size?: number;
      status?: string;
      priority?: string;
      search?: string;
      is_demo?: string;
      sort_by?: string;
      sort_dir?: string;
    }) => {
      const params = new URLSearchParams();
      if (opts.page) params.set('page', String(opts.page));
      if (opts.page_size) params.set('page_size', String(opts.page_size));
      if (opts.status) params.set('status', opts.status);
      if (opts.priority) params.set('priority', opts.priority);
      if (opts.search) params.set('search', opts.search);
      if (opts.is_demo === 'true' || opts.is_demo === 'false') params.set('is_demo', opts.is_demo);
      if (opts.sort_by) params.set('sort_by', opts.sort_by);
      if (opts.sort_dir) params.set('sort_dir', opts.sort_dir);
      return request<PagedResponse<Lead>>('/api/crm/leads/paged?' + params);
    },
    getLead: (id: string) => request<LeadView>('/api/crm/leads/' + encodeURIComponent(id)),
    createLead: (data: Fields) => request<Lead>('/api/crm/leads', { method: 'POST', body: JSON.stringify(data) }),
    updateLead: (id: string, data: Fields) =>
      request<Lead>('/api/crm/leads/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(data) }),
    addLeadNote: (id: string, content: string) =>
      request('/api/crm/leads/' + encodeURIComponent(id) + '/notes', {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
    exportCsv: () => downloadText('/api/crm/leads/export', 'docuflow-leads.csv'),
  },
  documents: {
    upload: (file: File) => {
      const data = new FormData();
      data.append('file', file);
      return request<DocumentRow>('/api/documents/upload', { method: 'POST', body: data });
    },
    list: (status?: string) =>
      request<DocumentRow[]>('/api/documents' + (status ? '?status=' + encodeURIComponent(status) : '')),
    get: (id: string) =>
      request<{ document: DocumentRow; extraction: Extraction | null }>('/api/documents/' + encodeURIComponent(id)),
    process: (id: string) =>
      request<Extraction>('/api/documents/' + encodeURIComponent(id) + '/process', { method: 'POST' }),
    reviewExtraction: (id: string, updated_fields: Fields, change_reason: string) =>
      request<Extraction>('/api/documents/extractions/' + encodeURIComponent(id) + '/review', {
        method: 'PUT',
        body: JSON.stringify({ updated_fields, change_reason }),
      }),
  },
  agent: {
    run: (instruction: string, document_id?: string) =>
      request<{
        workflow_id: string;
        status: string;
        approval_id?: string;
        proposed_action?: string;
        proposed_payload?: Fields;
        risk_flags?: string[];
        error?: string;
      }>('/api/agent/run', {
        method: 'POST',
        body: JSON.stringify({ instruction, skill_id: 'property_intake_agent', document_id: document_id || null }),
      }),
    getWorkflows: (status?: string) =>
      request<Workflow[]>('/api/agent/workflows' + (status ? '?status=' + encodeURIComponent(status) : '')),
    getWorkflow: (id: string) => request<WorkflowView>('/api/agent/workflows/' + encodeURIComponent(id)),
    cancel: (id: string) =>
      request<{ status: string; workflow_id: string }>('/api/agent/workflows/' + encodeURIComponent(id) + '/cancel', {
        method: 'POST',
      }),
    getReceipt: (id: string) => request<Receipt>('/api/agent/workflows/' + encodeURIComponent(id) + '/receipt'),
    verifyReceipt: (id: string) =>
      request<ReceiptVerification>('/api/agent/workflows/' + encodeURIComponent(id) + '/receipt/verify'),
  },
  approvals: {
    list: (status?: string) =>
      request<Approval[]>('/api/approvals' + (status ? '?status=' + encodeURIComponent(status) : '')),
    get: (id: string) => request<Approval>('/api/approvals/' + encodeURIComponent(id)),
    decide: (id: string, decision: 'approve' | 'reject', notes?: string) =>
      request('/api/approvals/' + encodeURIComponent(id) + '/decide', {
        method: 'POST',
        body: JSON.stringify({ decision, notes }),
      }),
  },
  skills: {
    list: () => request<Skill[]>('/api/skills'),
  },
  audit: {
    getLogs: () => request<AuditEvent[]>('/api/audit/logs'),
    getLogsPaged: (opts: { page?: number; page_size?: number; action_type?: string; outcome?: string; search?: string }) => {
      const params = new URLSearchParams();
      if (opts.page) params.set('page', String(opts.page));
      if (opts.page_size) params.set('page_size', String(opts.page_size));
      if (opts.action_type) params.set('action_type', opts.action_type);
      if (opts.outcome) params.set('outcome', opts.outcome);
      if (opts.search) params.set('search', opts.search);
      return request<PagedResponse<AuditEvent>>('/api/audit/logs/paged?' + params);
    },
    exportAudit: (format: 'json' | 'csv') => downloadText('/api/audit/export?format=' + format, 'docuflow-audit.' + format),
  },
  demo: {
    status: () => request<DemoStatus>('/api/demo/status'),
    seed: (count = 100) => request('/api/demo/seed', { method: 'POST', body: JSON.stringify({ count }) }),
    reset: () => request('/api/demo/reset', { method: 'POST' }),
  },
};
