import type {
  AnalyticsQueryResult,
  Approval,
  AuditEvent,
  Contact,
  CopilotResponse,
  Dashboard,
  DemoStatus,
  DigitalTwinPreview,
  DocumentRow,
  Extraction,
  Fields,
  KnowledgeGraph,
  Lead,
  LeadView,
  ModelCatalogResponse,
  PagedResponse,
  Profile,
  PropertyItem,
  Provider,
  ReadinessStatus,
  Receipt,
  ReceiptVerification,
  SecurityTelemetry,
  Skill,
  TaskItem,
  Workflow,
  WorkflowView,
} from './types';
import { resetSandboxWorkspace, sandboxApi } from './sandbox';

const TOKEN = 'docuflow_token';
const ORG = 'docuflow_org_id';
const GUEST_FLAG = 'docuflow_is_guest';
const SANDBOX_FLAG = 'docuflow_sandbox_mode';
const SANDBOX_REASON = 'docuflow_sandbox_reason';
const SANDBOX_AT = 'docuflow_sandbox_at';
const RECENT_CMDS = 'docuflow_recent_cmds';
const REQUEST_TIMEOUT_MS = 30_000;
const READY_TIMEOUT_MS = 18_000;
const SANDBOX_RETRY_TTL_MS = 60_000;

let bootstrapPromise: Promise<void> | null = null;
let lastReadiness: ReadinessStatus | null = null;

function safeGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // ignore storage quota/privacy errors
  }
}

function safeRemove(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function clearExpandedDemoFlags(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('docuflow_demo_expanded_')) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export function getAuthToken() {
  return safeGet(TOKEN);
}

export function getLastReadiness(): ReadinessStatus | null {
  return lastReadiness;
}

export function isSandboxMode() {
  return safeGet(SANDBOX_FLAG) === '1';
}

export function getSandboxReason() {
  return safeGet(SANDBOX_REASON) || '';
}

export function isGuestFlagSet() {
  return safeGet(GUEST_FLAG) === '1';
}

export function enableSandboxMode(reason = 'Live backend unavailable; running local deterministic sandbox.') {
  if (typeof window === 'undefined') return;
  safeRemove(TOKEN);
  safeRemove(ORG);
  safeRemove(GUEST_FLAG);
  safeSet(SANDBOX_FLAG, '1');
  safeSet(SANDBOX_REASON, reason);
  safeSet(SANDBOX_AT, String(Date.now()));
}

export function disableSandboxMode() {
  if (typeof window === 'undefined') return;
  safeRemove(SANDBOX_FLAG);
  safeRemove(SANDBOX_REASON);
  safeRemove(SANDBOX_AT);
}

export function notifySessionChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('docuflow-session-changed'));
    window.dispatchEvent(new Event('docuflow-data-updated'));
  }
}

interface Session {
  access_token: string;
  active_organization_id: string;
}

function buildHeaders(authenticated: boolean, extra?: HeadersInit, body?: BodyInit | null): Headers {
  const headers = new Headers(extra);
  if (authenticated) {
    const token = getAuthToken();
    if (token) {
      headers.set('Authorization', 'Bearer ' + token);
      const org = safeGet(ORG);
      if (org) headers.set('X-Organization-Id', org);
    }
  }
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

function apiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const rawBase = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/$/, '');
  if (!rawBase) return cleanEndpoint;
  try {
    const parsed = new URL(rawBase);
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && isLoopback)) {
      return `${parsed.origin}${cleanEndpoint}`;
    }
  } catch {
    // Fall back to relative same-origin path if NEXT_PUBLIC_API_URL is invalid
  }
  return cleanEndpoint;
}

function combineSignals(callerSignal: AbortSignal | null | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (callerSignal) callerSignal.removeEventListener('abort', onAbort);
    },
  };
}

function qs(params: URLSearchParams): string {
  const s = params.toString();
  return s ? '?' + s : '';
}

async function rawFetchJson<T>(endpoint: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = buildHeaders(authenticated, options.headers, options.body);
  const { signal, cleanup } = combineSignals(options.signal, REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(apiUrl(endpoint), {
      ...options,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
  } catch {
    throw new Error("We couldn't connect to the DocuFlow service. Please try again.");
  } finally {
    cleanup();
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
  const reqId = (data && typeof data.request_id === 'string' && data.request_id) || res.headers.get('X-Request-ID');
  const refSuffix = reqId ? ` (Ref: ${reqId.slice(0, 8)})` : '';

  if (!res.ok) {
    if (res.status === 401 && authenticated) {
      const wasGuest = isGuestFlagSet();
      safeRemove(TOKEN);
      safeRemove(ORG);
      safeRemove(GUEST_FLAG);
      throw new Error(wasGuest ? 'GUEST_SESSION_EXPIRED' : 'SESSION_EXPIRED');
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

function scheduleBackgroundDemoExpansion(orgId: string) {
  if (typeof window === 'undefined' || !orgId || isSandboxMode()) return;
  const expandedKey = `docuflow_demo_expanded_${orgId}`;
  if (safeGet(expandedKey) === '1') return;
  safeSet(expandedKey, '1');
  rawFetchJson('/api/demo/seed', { method: 'POST', body: JSON.stringify({ count: 100 }) }, true)
    .then(() => {
      window.dispatchEvent(new Event('docuflow-data-updated'));
    })
    .catch(() => {
      safeRemove(expandedKey);
    });
}

function isSandboxExpired(): boolean {
  if (!isSandboxMode()) return false;
  const ts = Number(safeGet(SANDBOX_AT) || '0');
  return !ts || Date.now() - ts > SANDBOX_RETRY_TTL_MS;
}

export async function ensureGuestOrSession(forceReprobe = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (getAuthToken() && !forceReprobe) return;
  if (isSandboxMode() && !forceReprobe && !isSandboxExpired()) return;
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      try {
        const readiness = await api.health.checkReady();
        lastReadiness = readiness;
        if (!readiness.ready) {
          enableSandboxMode(readiness.database?.reason || 'Backend database is not ready — running local sandbox.');
          return;
        }
        const session = await rawFetchJson<Session>('/api/demo/session', { method: 'POST' }, false);
        disableSandboxMode();
        safeSet(TOKEN, session.access_token);
        safeSet(ORG, session.active_organization_id);
        safeSet(GUEST_FLAG, '1');
        scheduleBackgroundDemoExpansion(session.active_organization_id);
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Backend service unreachable.';
        enableSandboxMode(reason);
      } finally {
        bootstrapPromise = null;
      }
    })();
  }
  await bootstrapPromise;
}

async function request<T>(endpoint: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  if (authenticated) {
    await ensureGuestOrSession();
    if (isSandboxMode()) {
      throw new Error('SANDBOX_ACTIVE');
    }
  }
  const method = (options.method || 'GET').toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD';
  try {
    return await rawFetchJson<T>(endpoint, options, authenticated);
  } catch (err) {
    if (err instanceof Error && err.message === 'GUEST_SESSION_EXPIRED' && authenticated && isSafeMethod) {
      await ensureGuestOrSession(true);
      if (!isSandboxMode()) {
        return rawFetchJson<T>(endpoint, options, true);
      }
    }
    if (err instanceof Error && err.message === 'SESSION_EXPIRED' && authenticated) {
      notifySessionChanged();
      throw new Error('Your session has expired. Please sign in again.');
    }
    throw err;
  }
}

async function downloadText(endpoint: string, filename: string) {
  await ensureGuestOrSession();
  if (isSandboxMode()) {
    throw new Error('SANDBOX_ACTIVE');
  }
  const headers = buildHeaders(true);
  const { signal, cleanup } = combineSignals(undefined, REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(apiUrl(endpoint), { headers, cache: 'no-store', credentials: 'same-origin', signal });
  } finally {
    cleanup();
  }
  if (res.status === 401) {
    const wasGuest = isGuestFlagSet();
    safeRemove(TOKEN);
    safeRemove(ORG);
    safeRemove(GUEST_FLAG);
    notifySessionChanged();
    throw new Error(wasGuest ? 'Guest session expired. Refresh to continue.' : 'Your session has expired. Please sign in again.');
  }
  if (!res.ok) throw new Error(`Export failed (${res.status}).`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function authenticate(path: string, body: Fields) {
  const session = await rawFetchJson<Session>(
    '/api/auth/' + path,
    { method: 'POST', body: JSON.stringify(body) },
    false
  );
  disableSandboxMode();
  safeSet(TOKEN, session.access_token);
  safeSet(ORG, session.active_organization_id);
  safeRemove(GUEST_FLAG);
  notifySessionChanged();
}

export async function signOutToGuest() {
  if (typeof window === 'undefined') return;
  safeRemove(TOKEN);
  safeRemove(ORG);
  safeRemove(GUEST_FLAG);
  safeRemove(RECENT_CMDS);
  clearExpandedDemoFlags();
  disableSandboxMode();
  resetSandboxWorkspace();
  bootstrapPromise = null;
  lastReadiness = null;
  await ensureGuestOrSession(true);
  notifySessionChanged();
}

export function signOut() {
  void signOutToGuest();
}

async function withSandbox<T>(liveCall: () => Promise<T>, sandboxCall: () => Promise<T>): Promise<T> {
  await ensureGuestOrSession();
  if (isSandboxMode()) return sandboxCall();
  try {
    return await liveCall();
  } catch (err) {
    if (err instanceof Error && err.message === 'SANDBOX_ACTIVE') {
      return sandboxCall();
    }
    throw err;
  }
}

export const api = {
  health: {
    checkReady: async (): Promise<ReadinessStatus> => {
      const { signal, cleanup } = combineSignals(undefined, READY_TIMEOUT_MS);
      try {
        const res = await fetch(apiUrl('/api/ready'), {
          cache: 'no-store',
          credentials: 'same-origin',
          signal,
        });
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
        if (data && typeof data.ready === 'boolean') {
          lastReadiness = data as ReadinessStatus;
          return lastReadiness;
        }
        throw new Error(`Backend readiness check failed (HTTP ${res.status}).`);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('Backend readiness')) throw err;
        throw new Error("We couldn't connect to the DocuFlow service. Please try again.");
      } finally {
        cleanup();
      }
    },
  },
  auth: {
    login: (email: string, password: string) => authenticate('login', { email, password }),
    register: (email: string, full_name: string, password: string, organization_name: string) =>
      authenticate('register', { email, full_name, password, organization_name }),
    enterDemo: async () => {
      const session = await rawFetchJson<Session>('/api/demo/session', { method: 'POST' }, false);
      disableSandboxMode();
      safeSet(TOKEN, session.access_token);
      safeSet(ORG, session.active_organization_id);
      safeSet(GUEST_FLAG, '1');
      scheduleBackgroundDemoExpansion(session.active_organization_id);
      notifySessionChanged();
    },
    getMe: () => withSandbox(() => request<Profile>('/api/auth/me'), sandboxApi.auth.getMe),
  },
  dashboard: {
    getMetrics: () => withSandbox(() => request<Dashboard>('/api/dashboard/metrics'), sandboxApi.dashboard.getMetrics),
    checkProvider: () =>
      withSandbox(
        () => request<Provider>('/api/dashboard/provider/check', { method: 'POST' }),
        sandboxApi.dashboard.checkProvider
      ),
  },
  crm: {
    getLeads: (status?: string, search?: string) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (search) params.set('search', search);
      return withSandbox(
        () => request<Lead[]>('/api/crm/leads' + qs(params)),
        () => sandboxApi.crm.getLeads(status, search)
      );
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
      return withSandbox(
        () => request<PagedResponse<Lead>>('/api/crm/leads/paged' + qs(params)),
        () => sandboxApi.crm.getLeadsPaged(opts)
      );
    },
    getLead: (id: string) =>
      withSandbox(
        () => request<LeadView>('/api/crm/leads/' + encodeURIComponent(id)),
        () => sandboxApi.crm.getLead(id)
      ),
    createLead: (data: Fields) =>
      withSandbox(
        () => request<Lead>('/api/crm/leads', { method: 'POST', body: JSON.stringify(data) }),
        () => sandboxApi.crm.createLead(data)
      ),
    updateLead: (id: string, data: Fields) =>
      withSandbox(
        () => request<Lead>('/api/crm/leads/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(data) }),
        () => sandboxApi.crm.updateLead(id, data)
      ),
    addLeadNote: (id: string, content: string) =>
      withSandbox(
        () =>
          request('/api/crm/leads/' + encodeURIComponent(id) + '/notes', {
            method: 'POST',
            body: JSON.stringify({ content }),
          }),
        () => sandboxApi.crm.addLeadNote(id, content)
      ),
    getContacts: (search?: string) => {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      return withSandbox(
        () => request<Contact[]>('/api/crm/contacts' + qs(params)),
        () => sandboxApi.crm.getContacts(search)
      );
    },
    getProperties: (city?: string, propertyType?: string) => {
      const params = new URLSearchParams();
      if (city) params.set('city', city);
      if (propertyType) params.set('property_type', propertyType);
      return withSandbox(
        () => request<PropertyItem[]>('/api/crm/properties' + qs(params)),
        () => sandboxApi.crm.getProperties(city, propertyType)
      );
    },
    getTasks: (status?: string, leadId?: string) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (leadId) params.set('lead_id', leadId);
      return withSandbox(
        () => request<TaskItem[]>('/api/crm/tasks' + qs(params)),
        () => sandboxApi.crm.getTasks(status, leadId)
      );
    },
    createTask: (data: Fields) =>
      withSandbox(
        () => request<TaskItem>('/api/crm/tasks', { method: 'POST', body: JSON.stringify(data) }),
        () => sandboxApi.crm.createTask(data)
      ),
    updateTaskStatus: (taskId: string, status: string) =>
      withSandbox(
        () =>
          request<TaskItem>(
            '/api/crm/tasks/' + encodeURIComponent(taskId) + '/status?status=' + encodeURIComponent(status),
            { method: 'PUT' }
          ),
        () => sandboxApi.crm.updateTaskStatus(taskId, status)
      ),
    exportCsv: () => withSandbox(() => downloadText('/api/crm/leads/export', 'docuflow-leads.csv'), sandboxApi.crm.exportCsv),
  },
  documents: {
    upload: (file: File) =>
      withSandbox(
        () => {
          const data = new FormData();
          data.append('file', file);
          return request<DocumentRow>('/api/documents/upload', { method: 'POST', body: data });
        },
        () => sandboxApi.documents.upload(file)
      ),
    list: (status?: string) =>
      withSandbox(
        () => request<DocumentRow[]>('/api/documents' + (status ? '?status=' + encodeURIComponent(status) : '')),
        () => sandboxApi.documents.list(status)
      ),
    get: (id: string) =>
      withSandbox(
        () => request<{ document: DocumentRow; extraction: Extraction | null }>('/api/documents/' + encodeURIComponent(id)),
        () => sandboxApi.documents.get(id)
      ),
    process: (id: string) =>
      withSandbox(
        () => request<Extraction>('/api/documents/' + encodeURIComponent(id) + '/process', { method: 'POST' }),
        () => sandboxApi.documents.process(id)
      ),
    reviewExtraction: (id: string, updated_fields: Fields, change_reason: string) =>
      withSandbox(
        () =>
          request<Extraction>('/api/documents/extractions/' + encodeURIComponent(id) + '/review', {
            method: 'PUT',
            body: JSON.stringify({ updated_fields, change_reason }),
          }),
        () => sandboxApi.documents.reviewExtraction(id, updated_fields, change_reason)
      ),
  },
  agent: {
    run: (instruction: string, document_id?: string) =>
      withSandbox(
        () =>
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
        () => sandboxApi.agent.run(instruction, document_id)
      ),
    getWorkflows: (status?: string) =>
      withSandbox(
        () => request<Workflow[]>('/api/agent/workflows' + (status ? '?status=' + encodeURIComponent(status) : '')),
        () => sandboxApi.agent.getWorkflows(status)
      ),
    getWorkflow: (id: string) =>
      withSandbox(
        () => request<WorkflowView>('/api/agent/workflows/' + encodeURIComponent(id)),
        () => sandboxApi.agent.getWorkflow(id)
      ),
    cancel: (id: string) =>
      withSandbox(
        () => request<{ status: string; workflow_id: string }>('/api/agent/workflows/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }),
        () => sandboxApi.agent.cancel(id)
      ),
    getReceipt: (id: string) =>
      withSandbox(
        () => request<Receipt>('/api/agent/workflows/' + encodeURIComponent(id) + '/receipt'),
        () => sandboxApi.agent.getReceipt(id)
      ),
    verifyReceipt: (id: string) =>
      withSandbox(
        () => request<ReceiptVerification>('/api/agent/workflows/' + encodeURIComponent(id) + '/receipt/verify'),
        () => sandboxApi.agent.verifyReceipt(id)
      ),
  },
  approvals: {
    list: (status?: string) =>
      withSandbox(
        () => request<Approval[]>('/api/approvals' + (status ? '?status=' + encodeURIComponent(status) : '')),
        () => sandboxApi.approvals.list(status)
      ),
    get: (id: string) =>
      withSandbox(
        () => request<Approval>('/api/approvals/' + encodeURIComponent(id)),
        () => sandboxApi.approvals.get(id)
      ),
    decide: (id: string, decision: 'approve' | 'reject', notes?: string) =>
      withSandbox(
        () =>
          request('/api/approvals/' + encodeURIComponent(id) + '/decide', {
            method: 'POST',
            body: JSON.stringify({ decision, notes }),
          }),
        () => sandboxApi.approvals.decide(id, decision, notes)
      ),
  },
  skills: {
    list: () => withSandbox(() => request<Skill[]>('/api/skills'), sandboxApi.skills.list),
  },
  audit: {
    getLogs: () => withSandbox(() => request<AuditEvent[]>('/api/audit/logs'), sandboxApi.audit.getLogs),
    getLogsPaged: (opts: { page?: number; page_size?: number; action_type?: string; outcome?: string; search?: string }) => {
      const params = new URLSearchParams();
      if (opts.page) params.set('page', String(opts.page));
      if (opts.page_size) params.set('page_size', String(opts.page_size));
      if (opts.action_type) params.set('action_type', opts.action_type);
      if (opts.outcome) params.set('outcome', opts.outcome);
      if (opts.search) params.set('search', opts.search);
      return withSandbox(
        () => request<PagedResponse<AuditEvent>>('/api/audit/logs/paged' + qs(params)),
        () => sandboxApi.audit.getLogsPaged(opts)
      );
    },
    exportAudit: (format: 'json' | 'csv') =>
      withSandbox(
        () => downloadText('/api/audit/export?format=' + encodeURIComponent(format), 'docuflow-audit.' + format),
        () => sandboxApi.audit.exportAudit(format)
      ),
  },
  demo: {
    status: () => withSandbox(() => request<DemoStatus>('/api/demo/status'), sandboxApi.demo.status),
    seed: (count = 100) =>
      withSandbox(
        () => request('/api/demo/seed', { method: 'POST', body: JSON.stringify({ count }) }),
        () => sandboxApi.demo.seed(count)
      ),
    reset: () => withSandbox(() => request('/api/demo/reset', { method: 'POST' }), sandboxApi.demo.reset),
  },
  intelligence: {
    getGraph: (limit = 24) =>
      withSandbox(
        () => request<KnowledgeGraph>('/api/intelligence/graph' + qs(new URLSearchParams({ limit: String(limit) }))),
        () => sandboxApi.intelligence.getGraph(limit)
      ),
    queryAnalytics: (question: string) =>
      withSandbox(
        () => request<AnalyticsQueryResult>('/api/intelligence/analytics/query', { method: 'POST', body: JSON.stringify({ question }) }),
        () => sandboxApi.intelligence.queryAnalytics(question)
      ),
    previewDigitalTwin: (params: { approval_id?: string; workflow_id?: string; proposed_payload?: Fields }) =>
      withSandbox(
        () => request<DigitalTwinPreview>('/api/intelligence/digital-twin/preview', { method: 'POST', body: JSON.stringify(params) }),
        () => sandboxApi.intelligence.previewDigitalTwin(params)
      ),
    getSecurityEvents: () =>
      withSandbox(() => request<SecurityTelemetry>('/api/intelligence/security-events'), sandboxApi.intelligence.getSecurityEvents),
    getModels: () =>
      withSandbox(() => request<ModelCatalogResponse>('/api/intelligence/models'), sandboxApi.intelligence.getModels),
    askCopilot: (params: {
      prompt: string;
      current_route: string;
      document_id?: string;
      lead_id?: string;
      workflow_id?: string;
    }) =>
      withSandbox(
        () => request<CopilotResponse>('/api/intelligence/copilot', { method: 'POST', body: JSON.stringify(params) }),
        () => sandboxApi.intelligence.askCopilot(params)
      ),
  },
};
