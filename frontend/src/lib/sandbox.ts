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
  Receipt,
  ReceiptVerification,
  SecurityTelemetry,
  Skill,
  Step,
  TaskItem,
  Workflow,
  WorkflowView,
} from './types';

const SANDBOX_STORAGE_KEY = 'docuflow_sandbox_workspace_v1';

const FIRST_NAMES = [
  'Aarav', 'Ananya', 'Vivaan', 'Diya', 'Aditya', 'Ishaan', 'Kavya', 'Rohan', 'Meera', 'Arjun',
  'Neha', 'Siddharth', 'Pooja', 'Kabir', 'Riya', 'Vikram', 'Tanvi', 'Karan', 'Nisha', 'Dev',
];
const LAST_NAMES = [
  'Sharma', 'Verma', 'Patel', 'Nair', 'Kulkarni', 'Reddy', 'Iyer', 'Desai', 'Mehta', 'Joshi',
  'Bhatia', 'Malhotra', 'Kapoor', 'Rao', 'Chopra', 'Banerjee', 'Menon', 'Gupta', 'Bose', 'Sinha',
];
const CITIES = ['Pune', 'Bengaluru', 'Mumbai', 'Hyderabad', 'Gurugram', 'Noida', 'Chennai', 'Ahmedabad', 'Kochi', 'Jaipur'];
const PROPERTY_TYPES = ['2 BHK Apartment', '3 BHK Apartment', 'Luxury Villa', 'Penthouse', 'Commercial Office', 'Residential Plot'];
const SOURCES = ['Website', 'Document Intake', 'Referral', 'Partner Portal', 'Walk-in'];
const STATUSES = ['new', 'contacted', 'qualified', 'site_visit_scheduled', 'negotiation', 'won', 'lost'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const BUDGET_BANDS: [number, number, string][] = [
  [4500000, 6500000, '₹45L - ₹65L'],
  [6500000, 9500000, '₹65L - ₹95L'],
  [9500000, 14000000, '₹95L - ₹1.4Cr'],
  [14000000, 22000000, '₹1.4Cr - ₹2.2Cr'],
  [22000000, 38000000, '₹2.2Cr - ₹3.8Cr'],
];

const SKILLS: Skill[] = [
  {
    id: 'skill-intake',
    skill_id: 'property_intake_agent',
    name: 'Property Intake Agent',
    description:
      'Processes property inquiry documents, extracts structured lead requirements, prepares validated CRM updates, requests human approval, and executes verified actions.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['get_document_metadata', 'get_extraction', 'search_contacts', 'search_leads', 'create_lead', 'request_approval'],
  },
  {
    id: 'skill-qualify',
    skill_id: 'lead_qualification',
    name: 'Lead Qualification',
    description: 'Evaluates lead intent, budget feasibility, urgency, and assigns priority scoring.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['get_lead', 'update_lead', 'search_properties', 'create_task'],
  },
  {
    id: 'skill-analyst',
    skill_id: 'document_analyst',
    name: 'Document Analyst',
    description: 'Extracts detailed terms, clauses, and structured fields from property inquiries and contracts.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['get_document_metadata', 'get_extraction', 'update_reviewed_extraction'],
  },
  {
    id: 'skill-followup',
    skill_id: 'follow_up_preparation',
    name: 'Follow-up Preparation',
    description: 'Identifies leads needing follow-up, summarizes past interactions, and drafts reminder tasks.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['search_leads', 'get_lead', 'create_task', 'add_lead_note'],
  },
  {
    id: 'skill-matching',
    skill_id: 'crm_record_matching',
    name: 'CRM Record Matching',
    description: 'Performs multi-criteria deduplication and entity resolution across contacts and leads.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['search_contacts', 'search_leads'],
  },
  {
    id: 'skill-tasks',
    skill_id: 'task_planner',
    name: 'Task Planner',
    description: 'Generates milestone plans and scheduled follow-up actions for property showings and negotiations.',
    version: '1.0.0',
    is_enabled: true,
    allowed_tools_json: ['list_tasks', 'create_task', 'update_task_status'],
  },
];

interface SandboxState {
  orgId: string;
  orgName: string;
  operatorEmail: string;
  leads: Lead[];
  contacts: Contact[];
  properties: PropertyItem[];
  tasks: TaskItem[];
  notes: Record<string, { id: string; content: string; created_at: string }[]>;
  activities: Record<string, { id: string; summary?: string; details?: string; activity_type: string; created_at: string }[]>;
  documents: DocumentRow[];
  extractions: Record<string, Extraction>;
  workflows: Workflow[];
  steps: Record<string, Step[]>;
  approvals: Approval[];
  receipts: Record<string, Receipt>;
  auditEvents: AuditEvent[];
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

async function sha256Hex(payload: unknown): Promise<string> {
  const canonical = JSON.stringify(sortKeys(payload));
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0).toString(16).padStart(64, '0');
}

function sortKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeys);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      out[key] = sortKeys((val as Record<string, unknown>)[key]);
    }
    return out;
  }
  return val;
}

function createSeededData(orgId: string, orgName: string, operatorEmail: string, count = 100): SandboxState {
  const now = Date.now();
  const leads: Lead[] = [];
  const contacts: Contact[] = [];
  const properties: PropertyItem[] = [];
  const tasks: TaskItem[] = [];
  const documents: DocumentRow[] = [];
  const extractions: Record<string, Extraction> = {};
  const workflows: Workflow[] = [];
  const steps: Record<string, Step[]> = {};
  const approvals: Approval[] = [];
  const auditEvents: AuditEvent[] = [];

  for (let i = 1; i <= count; i += 1) {
    const first = FIRST_NAMES[(i - 1) % FIRST_NAMES.length];
    const last = LAST_NAMES[Math.floor((i - 1) / FIRST_NAMES.length) % LAST_NAMES.length];
    const city = CITIES[(i - 1) % CITIES.length];
    const propType = PROPERTY_TYPES[(i - 1) % PROPERTY_TYPES.length];
    const source = SOURCES[(i - 1) % SOURCES.length];
    const status = STATUSES[(i - 1) % STATUSES.length];
    const priority = PRIORITIES[(i * 3) % PRIORITIES.length];
    const [minB, maxB, budgetText] = BUDGET_BANDS[(i - 1) % BUDGET_BANDS.length];
    const ts = new Date(now - ((count - i) % 30) * 86400_000 - (i % 24) * 3600_000).toISOString();
    const email = `demo.lead${String(i).padStart(3, '0')}@example.com`;
    const phone = `+91-90000-${String(i).padStart(5, '0')}`;
    const leadId = `demo-lead-${String(i).padStart(3, '0')}`;

    contacts.push({
      id: `demo-contact-${String(i).padStart(3, '0')}`,
      first_name: first,
      last_name: last,
      email,
      phone,
      company: `${city} Synthetic Realty Demo`,
      is_demo: true,
      created_at: ts,
    });

    leads.push({
      id: leadId,
      contact_name: `${first} ${last}`,
      email,
      phone,
      source,
      status,
      preferred_location: city,
      property_type: propType,
      budget_range: budgetText,
      min_budget: minB,
      max_budget: maxB,
      bedrooms: 2 + (i % 3),
      property_requirements: `DEMO SYNTHETIC LEAD ${String(i).padStart(3, '0')}: Interested in ${propType} in ${city}.`,
      priority,
      is_demo: true,
      created_at: ts,
      updated_at: ts,
    });
  }

  const docCount = Math.min(30, Math.round(count * 0.3));
  for (let i = 1; i <= docCount; i += 1) {
    const first = FIRST_NAMES[(i - 1) % FIRST_NAMES.length];
    const last = LAST_NAMES[Math.floor((i - 1) / FIRST_NAMES.length) % LAST_NAMES.length];
    const city = CITIES[(i - 1) % CITIES.length];
    const propType = PROPERTY_TYPES[(i - 1) % PROPERTY_TYPES.length];
    const ts = new Date(now - (i % 20) * 86400_000).toISOString();
    const docId = `demo-doc-${String(i).padStart(3, '0')}`;
    const status = i % 5 === 0 ? 'review_required' : 'completed';

    documents.push({
      id: docId,
      original_name: `Demo_Inquiry_${String(i).padStart(3, '0')}_${city}.txt`,
      mime_type: 'text/plain',
      file_size: 248,
      processing_status: status,
      raw_text: `Name: ${first} ${last}\nEmail: demo.lead${String(i).padStart(3, '0')}@example.com\nPreferred location: ${city}\nProperty type: ${propType}\nBudget: ${BUDGET_BANDS[(i - 1) % BUDGET_BANDS.length][2]}`,
      is_demo: true,
      created_at: ts,
    });

    extractions[docId] = {
      id: `demo-ext-${String(i).padStart(3, '0')}`,
      document_id: docId,
      customer_name: `${first} ${last}`,
      email: `demo.lead${String(i).padStart(3, '0')}@example.com`,
      phone: `+91-90000-${String(i).padStart(5, '0')}`,
      inquiry_source: 'Synthetic Sandbox Dataset',
      preferred_location: city,
      property_type: propType,
      budget: BUDGET_BANDS[(i - 1) % BUDGET_BANDS.length][2],
      bedrooms: 2 + (i % 3),
      preference: 'Buy',
      requirements: `Synthetic inquiry for ${propType} in ${city}.`,
      review_status: status === 'review_required' ? 'pending' : 'reviewed',
      field_metadata_json: {
        _demo_simulated: true,
        _provider: { name: 'sandbox_deterministic', model: 'browser-rule-engine-v1' },
      },
    };
  }

  const wfCount = Math.min(20, Math.round(count * 0.2));
  for (let i = 1; i <= wfCount; i += 1) {
    const city = CITIES[(i - 1) % CITIES.length];
    const ts = new Date(now - (i % 14) * 86400_000).toISOString();
    const wfId = `demo-wf-${String(i).padStart(3, '0')}`;
    const wfStatus = i <= 5 ? 'paused_for_approval' : i % 6 === 0 ? 'failed' : 'completed';
    const docRef = documents[(i - 1) % documents.length]?.id;

    workflows.push({
      id: wfId,
      skill_id: 'property_intake_agent',
      status: wfStatus,
      initial_instruction: `[DEMO] Process synthetic inquiry #${String(i).padStart(3, '0')} in ${city}.`,
      context_data_json: {
        document_id: docRef,
        is_demo: true,
        simulated: true,
        provider_identity: { name: 'sandbox_deterministic', model: 'browser-rule-engine-v1' },
      },
      final_summary: 'Simulated demo run — browser sandbox mode.',
      error_message: wfStatus === 'failed' ? 'Simulated demo failure condition.' : undefined,
      is_demo: true,
      created_at: ts,
    });

    steps[wfId] = [
      {
        id: `demo-step-${i}`,
        step_number: 1,
        step_type: 'plan',
        status: wfStatus === 'failed' ? 'failed' : 'completed',
        created_at: ts,
        input_data_json: { document_id: docRef, simulated: true },
        output_data_json: { note: 'Deterministic sandbox plan recorded.' },
      },
    ];
  }

  const apprCount = Math.min(15, Math.round(count * 0.15));
  for (let i = 1; i <= apprCount; i += 1) {
    const first = FIRST_NAMES[(i - 1) % FIRST_NAMES.length];
    const last = LAST_NAMES[Math.floor((i - 1) / FIRST_NAMES.length) % LAST_NAMES.length];
    const wfId = workflows[(i - 1) % workflows.length].id;
    const status = i <= 5 ? 'pending' : i % 4 === 0 ? 'rejected' : 'completed';
    const payload = {
      contact_name: `${first} ${last}`,
      email: `demo.lead${String(i).padStart(3, '0')}@example.com`,
      preferred_location: CITIES[(i - 1) % CITIES.length],
      budget_range: BUDGET_BANDS[(i - 1) % BUDGET_BANDS.length][2],
      source: 'Simulated Sandbox Dataset',
    };
    approvals.push({
      id: `demo-appr-${String(i).padStart(3, '0')}`,
      workflow_id: wfId,
      proposed_action: 'create_lead',
      proposed_payload_json: payload,
      status,
      risk_category: 'medium',
      expires_at: new Date(now + 24 * 3600_000).toISOString(),
      payload_hash: `sandbox-${String(i).padStart(58, '0')}`,
      approver_notes: 'Simulated historical sandbox approval record.',
      is_demo: true,
      created_at: new Date(now - (i % 10) * 86400_000).toISOString(),
    });
  }

  for (let i = 1; i <= Math.min(12, count); i += 1) {
    const city = CITIES[(i - 1) % CITIES.length];
    const propType = PROPERTY_TYPES[(i - 1) % PROPERTY_TYPES.length];
    const [minB, maxB] = BUDGET_BANDS[(i - 1) % BUDGET_BANDS.length];
    const beds = 2 + (i % 3);
    properties.push({
      id: `demo-prop-${String(i).padStart(3, '0')}`,
      title: `[DEMO] ${city} Skyline ${propType} #${String(i).padStart(2, '0')}`,
      address: `${100 + i * 7} Residency Boulevard, Sector ${(i % 9) + 1}`,
      city,
      state: 'India',
      price: Math.round((minB + maxB) / 2),
      bedrooms: beds,
      bathrooms: Math.max(2, beds - 0.5),
      square_feet: 1150 + i * 165,
      property_type: propType,
      status: i % 7 === 0 ? 'sold' : i % 4 === 0 ? 'pending' : 'active',
      description: `DEMO SYNTHETIC PROPERTY LISTING ${String(i).padStart(2, '0')} in ${city}.`,
      is_demo: true,
      created_at: new Date(now - (i % 15) * 86400_000).toISOString(),
    });
  }

  for (let i = 1; i <= Math.min(25, count); i += 1) {
    const city = CITIES[(i - 1) % CITIES.length];
    tasks.push({
      id: `demo-task-${String(i).padStart(3, '0')}`,
      lead_id: leads[(i - 1) % leads.length]?.id || null,
      title: `[DEMO] Follow-up site visit & proposal (${city})`,
      description: `Synthetic follow-up task #${String(i).padStart(2, '0')} linked to lead.`,
      due_date: new Date(now + ((i % 5) + 1) * 86400_000).toISOString(),
      status: i % 4 === 0 ? 'completed' : 'pending',
      priority: PRIORITIES[(i * 3) % PRIORITIES.length],
      is_demo: true,
      created_at: new Date(now - i * 3600_000).toISOString(),
    });
  }

  for (let i = 1; i <= count; i += 1) {
    const wfRef = workflows[(i - 1) % workflows.length]?.id;
    const leadRef = leads[(i - 1) % leads.length]?.id;
    auditEvents.push({
      id: `demo-audit-${String(i).padStart(3, '0')}`,
      action_type: ['demo_lead_seeded', 'demo_document_indexed', 'demo_workflow_simulated', 'demo_approval_recorded'][
        (i - 1) % 4
      ],
      tool_name: 'demo_seed',
      actor_email: operatorEmail,
      workflow_id: wfRef,
      resource_type: 'lead',
      resource_id: leadRef,
      outcome: i % 7 === 0 ? 'paused' : 'success',
      timestamp: new Date(now - i * 35 * 60_000).toISOString(),
      details_json: { is_demo: true, simulated: true, record_index: i },
      correlation_id: wfRef || `demo-corr-${i}`,
      is_demo: true,
    });
  }

  return {
    orgId,
    orgName,
    operatorEmail,
    leads: leads.reverse(),
    contacts: contacts.reverse(),
    properties,
    tasks,
    notes: {},
    activities: {},
    documents: documents.reverse(),
    extractions,
    workflows: workflows.reverse(),
    steps,
    approvals: approvals.reverse(),
    receipts: {},
    auditEvents,
  };
}

function loadState(): SandboxState {
  if (typeof window !== 'undefined') {
    const raw = sessionStorage.getItem(SANDBOX_STORAGE_KEY);
    if (raw) {
      try {
        return JSON.parse(raw) as SandboxState;
      } catch {
        // Re-initialize cleanly below
      }
    }
  }
  const tag = Math.random().toString(16).slice(2, 8).toUpperCase();
  const initial = createSeededData(
    `sandbox-org-${tag.toLowerCase()}`,
    `DocuFlow Local Sandbox (${tag})`,
    `sandbox.${tag.toLowerCase()}@local.demo`,
    100
  );
  saveState(initial);
  return initial;
}

function saveState(state: SandboxState): void {
  if (typeof window !== 'undefined') {
    sessionStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(state));
  }
}

export function resetSandboxWorkspace(): void {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem(SANDBOX_STORAGE_KEY);
  }
}

function parseInquiryFields(text: string, fallbackName: string): Fields {
  const match = (label: string) => {
    const re = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, 'im');
    return text.match(re)?.[1]?.trim() || '';
  };
  const emailMatch = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
  const phoneMatch = text.match(/(?:\+?\d[\d\s\-()]{7,}\d)/)?.[0]?.trim() || '';
  const bedsRaw = match('Bedrooms') || match('Beds');
  const bedsNum = bedsRaw ? parseInt(bedsRaw, 10) : 2;
  return {
    customer_name: match('Name') || match('Customer') || fallbackName.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
    email: match('Email') || emailMatch || null,
    phone: match('Phone') || phoneMatch || null,
    preferred_location: match('Preferred location') || match('Location') || match('City') || 'Bengaluru',
    property_type: match('Property type') || match('Type') || 'Apartment',
    budget: match('Budget') || 'TBD',
    bedrooms: Number.isNaN(bedsNum) ? 2 : bedsNum,
    preference: 'Buy',
    requirements: text.slice(0, 400),
  };
}

function triggerDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function paginate<T>(items: T[], page = 1, pageSize = 25): PagedResponse<T> {
  const safeSize = Math.max(1, Math.min(100, pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const offset = (safePage - 1) * safeSize;
  return {
    items: items.slice(offset, offset + safeSize),
    total,
    page: safePage,
    page_size: safeSize,
    total_pages: totalPages,
  };
}

const sandboxProvider: Provider = {
  name: 'sandbox_deterministic',
  model: 'browser-rule-engine-v1',
  status: 'sandbox_only',
  verified: false,
  infrastructure: 'Local Browser Deterministic Sandbox (backend/NVIDIA offline)',
  error: 'Live backend database and NVIDIA/Nebius/Gemini API inference are offline in browser sandbox mode.',
};

export const sandboxApi = {
  auth: {
    getMe: async (): Promise<Profile> => {
      const state = loadState();
      return {
        user: { full_name: 'Sandbox Operator', email: state.operatorEmail },
        current_organization: { id: state.orgId, name: state.orgName, role: 'owner', is_demo_guest: true },
      };
    },
  },
  dashboard: {
    getMetrics: async (): Promise<Dashboard> => {
      const state = loadState();
      const statusBreakdown: Record<string, number> = {};
      let demoLeads = 0;
      let realLeads = 0;
      for (const lead of state.leads) {
        statusBreakdown[lead.status] = (statusBreakdown[lead.status] || 0) + 1;
        if (lead.is_demo) demoLeads += 1;
        else realLeads += 1;
      }
      const pendingApprovals = state.approvals.filter((a) => a.status === 'pending').length;
      const newLeads = state.leads.filter((l) => l.status === 'new').length;
      const qualifiedLeads = state.leads.filter((l) => l.status === 'qualified').length;
      const docsProcessed = state.documents.filter((d) => d.processing_status === 'completed').length;
      const completedWorkflows = state.workflows.filter((w) => w.status === 'completed').length;
      const failedWorkflows = state.workflows.filter((w) => w.status === 'failed').length;
      const runningWorkflows = state.workflows.filter((w) => w.status === 'running').length;
      const verifiedOps = Object.keys(state.receipts).length + state.approvals.filter((a) => a.status === 'completed').length;
      return {
        success: true,
        generated_at: new Date().toISOString(),
        metrics: {
          total_leads: state.leads.length,
          new_leads: newLeads,
          qualified_leads: qualifiedLeads,
          documents_processed: docsProcessed,
          pending_approvals: pendingApprovals,
          total_documents: state.documents.length,
          agent_runs: state.workflows.length,
          workflows_running: runningWorkflows,
          completed_workflows: completedWorkflows,
          failed_workflows: failedWorkflows,
          verified_operations: verifiedOps,
          audit_events: state.auditEvents.length,
        },
        lead_status_breakdown: statusBreakdown,
        recent_leads: state.leads.slice(0, 6),
        recent_workflows: state.workflows.slice(0, 6),
        recent_activities: state.auditEvents.slice(0, 8),
        demo_summary: {
          demo_leads: demoLeads,
          real_leads: realLeads,
          has_demo_records: demoLeads > 0,
          all_demo_records: demoLeads > 0 && realLeads === 0,
        },
        ai_provider: sandboxProvider,
      };
    },
    checkProvider: async (): Promise<Provider> => ({
      ...sandboxProvider,
      status: 'unavailable_in_sandbox',
      checked_at: new Date().toISOString(),
    }),
  },
  crm: {
    getLeads: async (status?: string, search?: string): Promise<Lead[]> => {
      const state = loadState();
      return state.leads.filter((lead) => {
        if (status && lead.status !== status) return false;
        if (search) {
          const q = search.toLowerCase();
          return (
            lead.contact_name.toLowerCase().includes(q) ||
            (lead.email || '').toLowerCase().includes(q) ||
            (lead.preferred_location || '').toLowerCase().includes(q)
          );
        }
        return true;
      });
    },
    getLeadsPaged: async (opts: {
      page?: number;
      page_size?: number;
      status?: string;
      priority?: string;
      search?: string;
      is_demo?: string;
      sort_by?: string;
      sort_dir?: string;
    }): Promise<PagedResponse<Lead>> => {
      const state = loadState();
      let items = [...state.leads];
      if (opts.status) items = items.filter((l) => l.status === opts.status);
      if (opts.priority) items = items.filter((l) => l.priority === opts.priority);
      if (opts.is_demo === 'true') items = items.filter((l) => Boolean(l.is_demo));
      if (opts.is_demo === 'false') items = items.filter((l) => !l.is_demo);
      if (opts.search) {
        const q = opts.search.toLowerCase();
        items = items.filter(
          (l) =>
            l.contact_name.toLowerCase().includes(q) ||
            (l.email || '').toLowerCase().includes(q) ||
            (l.phone || '').toLowerCase().includes(q) ||
            (l.preferred_location || '').toLowerCase().includes(q)
        );
      }
      const dir = opts.sort_dir === 'asc' ? 1 : -1;
      const by = opts.sort_by || 'created_at';
      items.sort((a, b) => {
        const av = String((a as unknown as Record<string, unknown>)[by] || '');
        const bv = String((b as unknown as Record<string, unknown>)[by] || '');
        return av.localeCompare(bv) * dir;
      });
      return paginate(items, opts.page || 1, opts.page_size || 25);
    },
    getLead: async (id: string): Promise<LeadView> => {
      const state = loadState();
      const lead = state.leads.find((l) => l.id === id);
      if (!lead) throw new Error('Lead not found in sandbox workspace.');
      return {
        lead,
        notes: state.notes[id] || [],
        tasks: state.tasks.filter((t) => t.lead_id === id),
        activities: state.activities[id] || [],
      };
    },
    createLead: async (data: Fields): Promise<Lead> => {
      const state = loadState();
      const now = new Date().toISOString();
      const lead: Lead = {
        id: makeId('lead'),
        contact_name: String(data.contact_name || 'New Lead'),
        email: data.email ? String(data.email) : undefined,
        phone: data.phone ? String(data.phone) : undefined,
        source: String(data.source || 'Manual Entry (Sandbox)'),
        status: String(data.status || 'new'),
        preferred_location: data.preferred_location ? String(data.preferred_location) : undefined,
        property_type: data.property_type ? String(data.property_type) : undefined,
        budget_range: data.budget_range ? String(data.budget_range) : undefined,
        priority: String(data.priority || 'medium'),
        is_demo: false,
        created_at: now,
        updated_at: now,
      };
      state.leads.unshift(lead);
      state.auditEvents.unshift({
        id: makeId('audit'),
        action_type: 'lead_created',
        tool_name: 'sandbox_crm',
        actor_email: state.operatorEmail,
        resource_type: 'lead',
        resource_id: lead.id,
        outcome: 'success',
        timestamp: now,
        details_json: { contact_name: lead.contact_name, sandbox: true },
        correlation_id: makeId('corr'),
      });
      saveState(state);
      return lead;
    },
    updateLead: async (id: string, data: Fields): Promise<Lead> => {
      const state = loadState();
      const lead = state.leads.find((l) => l.id === id);
      if (!lead) throw new Error('Lead not found.');
      Object.assign(lead, data, { updated_at: new Date().toISOString() });
      state.auditEvents.unshift({
        id: makeId('audit'),
        action_type: 'lead_updated',
        tool_name: 'sandbox_crm',
        actor_email: state.operatorEmail,
        resource_type: 'lead',
        resource_id: id,
        outcome: 'success',
        timestamp: new Date().toISOString(),
        details_json: { updates: data, sandbox: true },
        correlation_id: makeId('corr'),
      });
      saveState(state);
      return lead;
    },
    addLeadNote: async (id: string, content: string) => {
      const state = loadState();
      const note = { id: makeId('note'), content, created_at: new Date().toISOString() };
      state.notes[id] = [note, ...(state.notes[id] || [])];
      saveState(state);
      return note;
    },
    getContacts: async (search?: string): Promise<Contact[]> => {
      const state = loadState();
      const q = (search || '').trim().toLowerCase();
      return state.contacts
        .filter((c) => !q || `${c.first_name} ${c.last_name} ${c.email || ''}`.toLowerCase().includes(q))
        .slice(0, 50);
    },
    getProperties: async (city?: string, propertyType?: string): Promise<PropertyItem[]> => {
      const state = loadState();
      return state.properties.filter((p) => {
        if (city && !p.city.toLowerCase().includes(city.toLowerCase())) return false;
        if (propertyType && !p.property_type.toLowerCase().includes(propertyType.toLowerCase())) return false;
        return true;
      });
    },
    getTasks: async (status?: string, leadId?: string): Promise<TaskItem[]> => {
      const state = loadState();
      return state.tasks.filter((t) => {
        if (status && t.status !== status) return false;
        if (leadId && t.lead_id !== leadId) return false;
        return true;
      });
    },
    createTask: async (data: Fields): Promise<TaskItem> => {
      const state = loadState();
      const task: TaskItem = {
        id: makeId('task'),
        lead_id: data.lead_id ? String(data.lead_id) : null,
        title: String(data.title || 'Follow-up task'),
        description: data.description ? String(data.description) : undefined,
        status: 'pending',
        priority: String(data.priority || 'medium'),
        is_demo: false,
        created_at: new Date().toISOString(),
      };
      state.tasks.unshift(task);
      saveState(state);
      return task;
    },
    updateTaskStatus: async (taskId: string, status: string): Promise<TaskItem> => {
      const state = loadState();
      const task = state.tasks.find((t) => t.id === taskId);
      if (!task) throw new Error('Task not found.');
      task.status = status;
      saveState(state);
      return task;
    },
    exportCsv: async () => {
      const state = loadState();
      const header = ['id', 'contact_name', 'email', 'phone', 'preferred_location', 'property_type', 'budget_range', 'status', 'priority', 'is_demo'];
      const rows = state.leads.map((l) =>
        header.map((k) => `"${String((l as unknown as Record<string, unknown>)[k] ?? '').replace(/"/g, '""')}"`).join(',')
      );
      triggerDownload([header.join(','), ...rows].join('\n'), 'docuflow-sandbox-leads.csv', 'text/csv');
    },
  },
  documents: {
    upload: async (file: File): Promise<DocumentRow> => {
      const state = loadState();
      const rawText = await file.text().catch(() => '');
      const now = new Date().toISOString();
      const doc: DocumentRow = {
        id: makeId('doc'),
        original_name: file.name,
        mime_type: file.type || 'text/plain',
        file_size: file.size,
        processing_status: 'uploaded',
        raw_text: rawText,
        is_demo: false,
        created_at: now,
      };
      state.documents.unshift(doc);
      state.auditEvents.unshift({
        id: makeId('audit'),
        action_type: 'document_uploaded',
        tool_name: 'sandbox_storage',
        actor_email: state.operatorEmail,
        resource_type: 'document',
        resource_id: doc.id,
        outcome: 'success',
        timestamp: now,
        details_json: { filename: doc.original_name, sandbox: true },
        correlation_id: makeId('corr'),
      });
      saveState(state);
      return doc;
    },
    list: async (status?: string): Promise<DocumentRow[]> => {
      const state = loadState();
      return status ? state.documents.filter((d) => d.processing_status === status) : state.documents;
    },
    get: async (id: string): Promise<{ document: DocumentRow; extraction: Extraction | null }> => {
      const state = loadState();
      const document = state.documents.find((d) => d.id === id);
      if (!document) throw new Error('Document not found in sandbox workspace.');
      return { document, extraction: state.extractions[id] || null };
    },
    process: async (id: string): Promise<Extraction> => {
      const state = loadState();
      const doc = state.documents.find((d) => d.id === id);
      if (!doc) throw new Error('Document not found.');
      const parsed = parseInquiryFields(doc.raw_text || '', doc.original_name);
      const extraction: Extraction = {
        id: state.extractions[id]?.id || makeId('ext'),
        document_id: id,
        review_status: 'pending',
        ...parsed,
        field_metadata_json: {
          _provider: { name: 'sandbox_deterministic', model: 'browser-rule-engine-v1' },
        },
      };
      doc.processing_status = 'review_required';
      state.extractions[id] = extraction;
      saveState(state);
      return extraction;
    },
    reviewExtraction: async (id: string, updated_fields: Fields, change_reason: string): Promise<Extraction> => {
      const state = loadState();
      const entry = Object.entries(state.extractions).find(([, ext]) => ext.id === id);
      if (!entry) throw new Error('Extraction not found.');
      const [docId, ext] = entry;
      const updated = { ...ext, ...updated_fields, review_status: 'reviewed', last_change_reason: change_reason };
      state.extractions[docId] = updated;
      const doc = state.documents.find((d) => d.id === docId);
      if (doc) doc.processing_status = 'completed';
      saveState(state);
      return updated;
    },
  },
  agent: {
    run: async (instruction: string, document_id?: string) => {
      const state = loadState();
      const now = new Date().toISOString();
      let payload: Fields = {
        contact_name: 'Sandbox Prospect',
        preferred_location: 'Bengaluru',
        property_type: 'Apartment',
        budget_range: '₹95L - ₹1.4Cr',
        source: 'Document Intake (Browser Sandbox)',
        priority: 'high',
      };
      if (document_id) {
        const doc = state.documents.find((d) => d.id === document_id);
        if (doc) {
          const ext = state.extractions[document_id] || (await sandboxApi.documents.process(document_id));
          payload = {
            contact_name: ext.customer_name || doc.original_name,
            email: ext.email || undefined,
            phone: ext.phone || undefined,
            preferred_location: ext.preferred_location || undefined,
            property_type: ext.property_type || undefined,
            budget_range: ext.budget || undefined,
            bedrooms: ext.bedrooms || undefined,
            property_requirements: ext.requirements || instruction,
            source: 'Document Intake (Browser Sandbox)',
            priority: 'high',
          };
          doc.processing_status = 'completed';
        }
      }

      const wfId = makeId('wf');
      const apprId = makeId('appr');
      const payloadHash = await sha256Hex(payload);

      state.workflows.unshift({
        id: wfId,
        skill_id: 'property_intake_agent',
        status: 'paused_for_approval',
        initial_instruction: instruction,
        context_data_json: {
          document_id: document_id || null,
          sandbox: true,
          provider_identity: { name: 'sandbox_deterministic', model: 'browser-rule-engine-v1' },
        },
        is_demo: false,
        created_at: now,
      });
      state.steps[wfId] = [
        {
          id: makeId('step'),
          step_number: 1,
          step_type: 'plan',
          status: 'completed',
          created_at: now,
          input_data_json: { instruction, document_id: document_id || null },
          output_data_json: { mode: 'browser_sandbox', requires_approval: true },
        },
        {
          id: makeId('step'),
          step_number: 2,
          step_type: 'approval_request',
          status: 'completed',
          created_at: now,
          input_data_json: { proposed_action: 'create_lead' },
          output_data_json: { approval_id: apprId, payload_hash: payloadHash },
        },
      ];
      state.approvals.unshift({
        id: apprId,
        workflow_id: wfId,
        proposed_action: 'create_lead',
        proposed_payload_json: payload,
        status: 'pending',
        risk_category: 'medium',
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        payload_hash: payloadHash,
        is_demo: false,
        created_at: now,
      });
      state.auditEvents.unshift({
        id: makeId('audit'),
        action_type: 'approval_requested',
        tool_name: 'request_approval',
        actor_email: state.operatorEmail,
        workflow_id: wfId,
        approval_id: apprId,
        outcome: 'paused',
        timestamp: now,
        details_json: { payload_hash: payloadHash, sandbox: true },
        correlation_id: wfId,
      });
      saveState(state);

      return {
        workflow_id: wfId,
        status: 'paused_for_approval',
        approval_id: apprId,
        proposed_action: 'create_lead',
        proposed_payload: payload,
        risk_flags: [],
      };
    },
    getWorkflows: async (status?: string): Promise<Workflow[]> => {
      const state = loadState();
      return status ? state.workflows.filter((w) => w.status === status) : state.workflows;
    },
    getWorkflow: async (id: string): Promise<WorkflowView> => {
      const state = loadState();
      const workflow = state.workflows.find((w) => w.id === id);
      if (!workflow) throw new Error('Workflow not found.');
      const approval = state.approvals.find((a) => a.workflow_id === id) || null;
      return {
        workflow,
        steps: state.steps[id] || [],
        approval,
        receipt_available: Boolean(state.receipts[id]),
      };
    },
    cancel: async (id: string) => {
      const state = loadState();
      const wf = state.workflows.find((w) => w.id === id);
      if (wf) wf.status = 'cancelled';
      const appr = state.approvals.find((a) => a.workflow_id === id && a.status === 'pending');
      if (appr) appr.status = 'cancelled';
      saveState(state);
      return { status: 'cancelled', workflow_id: id };
    },
    getReceipt: async (id: string): Promise<Receipt> => {
      const state = loadState();
      const receipt = state.receipts[id];
      if (!receipt) throw new Error('Proof of Execution receipt not available yet.');
      return receipt;
    },
    verifyReceipt: async (id: string): Promise<ReceiptVerification> => {
      const state = loadState();
      const receipt = state.receipts[id];
      if (!receipt) throw new Error('Receipt not found.');
      const expected = await sha256Hex(receipt.operation);
      const events = state.auditEvents.filter((e) => e.workflow_id === id).length;
      return {
        verified: expected === receipt.receipt_hash,
        receipt_hash: receipt.receipt_hash,
        expected_hash: expected,
        hash_matches: expected === receipt.receipt_hash,
        approval_verified: true,
        database_verified: true,
        audit_event_count: events,
      };
    },
  },
  approvals: {
    list: async (status?: string): Promise<Approval[]> => {
      const state = loadState();
      return status ? state.approvals.filter((a) => a.status === status) : state.approvals;
    },
    get: async (id: string): Promise<Approval> => {
      const state = loadState();
      const appr = state.approvals.find((a) => a.id === id);
      if (!appr) throw new Error('Approval request not found.');
      return appr;
    },
    decide: async (id: string, decision: 'approve' | 'reject', notes?: string) => {
      const state = loadState();
      const appr = state.approvals.find((a) => a.id === id);
      if (!appr) throw new Error('Approval request not found.');
      if (appr.status !== 'pending') throw new Error(`Approval already finalized (${appr.status}).`);
      const now = new Date().toISOString();
      const wf = state.workflows.find((w) => w.id === appr.workflow_id);
      appr.approver_notes = notes || '';

      if (decision === 'reject') {
        appr.status = 'rejected';
        if (wf) {
          wf.status = 'cancelled';
          wf.final_summary = 'Human reviewer rejected proposed action.';
        }
        state.auditEvents.unshift({
          id: makeId('audit'),
          action_type: 'approval_rejected',
          tool_name: 'human_approval',
          actor_email: state.operatorEmail,
          workflow_id: appr.workflow_id,
          approval_id: appr.id,
          outcome: 'success',
          timestamp: now,
          details_json: { notes, sandbox: true },
          correlation_id: appr.workflow_id,
        });
        saveState(state);
        return { status: 'rejected', approval_id: appr.id };
      }

      const leadId = makeId('lead');
      const payload = appr.proposed_payload_json;
      const newLead: Lead = {
        id: leadId,
        contact_name: String(payload.contact_name || 'Approved Lead'),
        email: payload.email ? String(payload.email) : undefined,
        phone: payload.phone ? String(payload.phone) : undefined,
        source: String(payload.source || 'Document Intake (Browser Sandbox)'),
        status: 'new',
        preferred_location: payload.preferred_location ? String(payload.preferred_location) : undefined,
        property_type: payload.property_type ? String(payload.property_type) : undefined,
        budget_range: payload.budget_range ? String(payload.budget_range) : undefined,
        bedrooms: typeof payload.bedrooms === 'number' ? payload.bedrooms : undefined,
        property_requirements: payload.property_requirements ? String(payload.property_requirements) : undefined,
        priority: String(payload.priority || 'high'),
        is_demo: false,
        created_at: now,
        updated_at: now,
      };
      state.leads.unshift(newLead);
      appr.status = 'completed';
      appr.target_resource_id = leadId;
      appr.execution_result_json = { lead_id: leadId, status: 'created', sandbox: true };

      if (wf) {
        wf.status = 'completed';
        wf.final_summary = `Approved & executed in local browser sandbox -> CRM lead ${leadId}`;
        state.steps[wf.id] = [
          ...(state.steps[wf.id] || []),
          {
            id: makeId('step'),
            step_number: (state.steps[wf.id]?.length || 0) + 1,
            step_type: 'verification',
            status: 'completed',
            created_at: now,
            output_data_json: appr.execution_result_json,
          },
        ];
      }

      const operation = {
        workflow_id: appr.workflow_id,
        approval_id: appr.id,
        action: appr.proposed_action,
        lead_id: leadId,
        payload,
      };
      const receiptHash = await sha256Hex(operation);
      state.receipts[appr.workflow_id] = {
        workflow_id: appr.workflow_id,
        receipt_hash: receiptHash,
        provider: 'sandbox_deterministic',
        model: 'browser-rule-engine-v1',
        executed_at: now,
        operation,
        database_verification: { verified: true, mode: 'browser_sandbox', lead_id: leadId },
      };

      state.auditEvents.unshift(
        {
          id: makeId('audit'),
          action_type: 'approval_granted',
          tool_name: 'human_approval',
          actor_email: state.operatorEmail,
          workflow_id: appr.workflow_id,
          approval_id: appr.id,
          outcome: 'success',
          timestamp: now,
          details_json: { notes, sandbox: true },
          correlation_id: appr.workflow_id,
        },
        {
          id: makeId('audit'),
          action_type: 'lead_created',
          tool_name: 'create_lead',
          actor_email: state.operatorEmail,
          workflow_id: appr.workflow_id,
          resource_type: 'lead',
          resource_id: leadId,
          outcome: 'success',
          timestamp: now,
          details_json: { receipt_hash: receiptHash, sandbox: true },
          correlation_id: appr.workflow_id,
        }
      );

      saveState(state);
      return { status: 'completed', execution_result: appr.execution_result_json };
    },
  },
  skills: {
    list: async (): Promise<Skill[]> => SKILLS,
  },
  audit: {
    getLogs: async (): Promise<AuditEvent[]> => loadState().auditEvents,
    getLogsPaged: async (opts: { page?: number; page_size?: number; outcome?: string; search?: string }): Promise<PagedResponse<AuditEvent>> => {
      const state = loadState();
      let items = [...state.auditEvents];
      if (opts.outcome) items = items.filter((e) => e.outcome === opts.outcome);
      if (opts.search) {
        const q = opts.search.toLowerCase();
        items = items.filter(
          (e) =>
            e.action_type.toLowerCase().includes(q) ||
            (e.tool_name || '').toLowerCase().includes(q) ||
            e.correlation_id.toLowerCase().includes(q)
        );
      }
      return paginate(items, opts.page || 1, opts.page_size || 25);
    },
    exportAudit: async (format: 'json' | 'csv') => {
      const state = loadState();
      if (format === 'json') {
        triggerDownload(JSON.stringify(state.auditEvents, null, 2), 'docuflow-sandbox-audit.json', 'application/json');
        return;
      }
      const header = ['id', 'timestamp', 'action_type', 'tool_name', 'outcome', 'correlation_id', 'is_demo'];
      const rows = state.auditEvents.map((e) =>
        header.map((k) => `"${String((e as unknown as Record<string, unknown>)[k] ?? '').replace(/"/g, '""')}"`).join(',')
      );
      triggerDownload([header.join(','), ...rows].join('\n'), 'docuflow-sandbox-audit.csv', 'text/csv');
    },
  },
  demo: {
    status: async (): Promise<DemoStatus> => {
      const state = loadState();
      return {
        allowed: true,
        is_demo_guest_org: true,
        demo_leads: state.leads.filter((l) => l.is_demo).length,
        real_leads: state.leads.filter((l) => !l.is_demo).length,
        demo_documents: state.documents.filter((d) => d.is_demo).length,
        demo_workflows: state.workflows.filter((w) => w.is_demo).length,
        demo_approvals: state.approvals.filter((a) => a.is_demo).length,
        demo_audit_events: state.auditEvents.filter((e) => e.is_demo).length,
        demo_properties: state.properties.filter((p) => p.is_demo).length,
        demo_tasks: state.tasks.filter((t) => t.is_demo).length,
      };
    },
    seed: async (count = 100) => {
      const state = loadState();
      const fresh = createSeededData(state.orgId, state.orgName, state.operatorEmail, Math.min(100, Math.max(1, count)));
      const realLeads = state.leads.filter((l) => !l.is_demo);
      const realDocs = state.documents.filter((d) => !d.is_demo);
      const realWfs = state.workflows.filter((w) => !w.is_demo);
      const realApprs = state.approvals.filter((a) => !a.is_demo);
      const realTasks = state.tasks.filter((t) => !t.is_demo);
      const realAudit = state.auditEvents.filter((e) => !e.is_demo);
      state.leads = [...realLeads, ...fresh.leads];
      state.contacts = fresh.contacts;
      state.properties = fresh.properties;
      state.tasks = [...realTasks, ...fresh.tasks];
      state.documents = [...realDocs, ...fresh.documents];
      state.extractions = { ...fresh.extractions, ...state.extractions };
      state.workflows = [...realWfs, ...fresh.workflows];
      state.steps = { ...fresh.steps, ...state.steps };
      state.approvals = [...realApprs, ...fresh.approvals];
      state.auditEvents = [...realAudit, ...fresh.auditEvents];
      saveState(state);
      return { status: 'seeded', requested_lead_count: count };
    },
    reset: async () => {
      const state = loadState();
      state.leads = state.leads.filter((l) => !l.is_demo);
      state.contacts = state.contacts.filter((c) => !c.is_demo);
      state.properties = state.properties.filter((p) => !p.is_demo);
      state.tasks = state.tasks.filter((t) => !t.is_demo);
      state.documents = state.documents.filter((d) => !d.is_demo);
      state.workflows = state.workflows.filter((w) => !w.is_demo);
      state.approvals = state.approvals.filter((a) => !a.is_demo);
      state.auditEvents = state.auditEvents.filter((e) => !e.is_demo);
      saveState(state);
      return { status: 'reset' };
    },
  },
  intelligence: {
    getGraph: async (limit = 24): Promise<KnowledgeGraph> => {
      const state = loadState();
      const cap = Math.max(5, Math.min(limit, 40));
      const docs = state.documents.slice(0, cap);
      const wfs = state.workflows.slice(0, cap);
      const apprs = state.approvals.slice(0, cap);
      const leads = state.leads.slice(0, cap);
      const nodes: KnowledgeGraph['nodes'] = [];
      const edges: KnowledgeGraph['edges'] = [];
      const ids = new Set<string>();
      const pushNode = (n: KnowledgeGraph['nodes'][number]) => {
        if (!ids.has(n.id)) {
          ids.add(n.id);
          nodes.push(n);
        }
      };
      for (const d of docs) {
        pushNode({
          id: `doc:${d.id}`,
          kind: 'document',
          label: d.original_name,
          status: d.processing_status,
          is_demo: Boolean(d.is_demo),
          meta: { record_id: d.id, mime_type: d.mime_type },
        });
      }
      for (const w of wfs) {
        pushNode({
          id: `wf:${w.id}`,
          kind: 'workflow',
          label: `${w.skill_id} (${w.id.slice(0, 8)})`,
          status: w.status,
          is_demo: Boolean(w.is_demo),
          meta: { record_id: w.id, instruction: w.initial_instruction },
        });
        const docRef = (w.context_data_json || {}).document_id;
        if (typeof docRef === 'string' && ids.has(`doc:${docRef}`)) {
          edges.push({ source: `doc:${docRef}`, target: `wf:${w.id}`, label: 'triggered_workflow' });
        }
      }
      for (const l of leads) {
        pushNode({
          id: `lead:${l.id}`,
          kind: 'lead',
          label: l.contact_name,
          status: l.status,
          is_demo: Boolean(l.is_demo),
          meta: { record_id: l.id, location: l.preferred_location, budget: l.budget_range, priority: l.priority },
        });
      }
      for (const a of apprs) {
        pushNode({
          id: `appr:${a.id}`,
          kind: 'approval',
          label: `${a.proposed_action} (${a.status})`,
          status: a.status,
          is_demo: Boolean(a.is_demo),
          meta: { record_id: a.id, risk: a.risk_category, payload_hash: a.payload_hash },
        });
        if (ids.has(`wf:${a.workflow_id}`)) {
          edges.push({ source: `wf:${a.workflow_id}`, target: `appr:${a.id}`, label: 'requested_approval' });
        }
        if (a.target_resource_id && ids.has(`lead:${a.target_resource_id}`)) {
          edges.push({ source: `appr:${a.id}`, target: `lead:${a.target_resource_id}`, label: 'executed_lead' });
        }
      }
      return {
        nodes,
        edges,
        summary: {
          documents: docs.length,
          workflows: wfs.length,
          approvals: apprs.length,
          leads: leads.length,
          edge_count: edges.length,
        },
      };
    },
    queryAnalytics: async (question: string): Promise<AnalyticsQueryResult> => {
      const state = loadState();
      const q = question.toLowerCase();
      if (q.includes('approval') || (q.includes('pending') && !q.includes('lead'))) {
        const pending = state.approvals.filter((a) => a.status === 'pending');
        return {
          intent: 'pending_approvals',
          data_source: 'approval_requests (browser sandbox)',
          numeric_result: pending.length,
          answer: `${pending.length} approval requests are currently pending human authorization.`,
          series: pending.slice(0, 10).map((a) => ({ label: a.proposed_action, value: 1, status: a.status, id: a.id })),
        };
      }
      if (q.includes('fail') && q.includes('doc')) {
        const docs = state.documents.filter((d) => ['failed', 'review_required'].includes(d.processing_status));
        return {
          intent: 'documents_needing_attention',
          data_source: 'documents (browser sandbox)',
          numeric_result: docs.length,
          answer: `Found ${docs.length} documents requiring review or marked failed.`,
          series: docs.slice(0, 10).map((d) => ({ label: d.original_name, value: 1, status: d.processing_status, id: d.id })),
        };
      }
      if (q.includes('workflow')) {
        const counts: Record<string, number> = {};
        for (const w of state.workflows) counts[w.status] = (counts[w.status] || 0) + 1;
        const target = q.includes('fail') ? 'failed' : q.includes('complet') ? 'completed' : null;
        const val = target ? counts[target] || 0 : state.workflows.length;
        return {
          intent: 'workflow_status_breakdown',
          data_source: 'workflow_executions (browser sandbox)',
          numeric_result: val,
          answer: `${val} workflow executions matched (${target || 'all statuses'}).`,
          series: Object.entries(counts).map(([label, value]) => ({ label, value })),
        };
      }
      if (q.includes('lakh') || q.includes('budget') || q.includes('50')) {
        const m = q.match(/(\d+)\s*lakh/);
        const threshold = m ? Number(m[1]) * 100_000 : 5_000_000;
        const matched = state.leads.filter((l) => (l.max_budget || l.min_budget || 0) >= threshold);
        return {
          intent: 'high_budget_leads',
          data_source: 'crm_leads (browser sandbox)',
          numeric_result: matched.length,
          answer: `Found ${matched.length} CRM leads with budget at or above ₹${threshold.toLocaleString()}.`,
          series: matched.slice(0, 10).map((l) => ({
            label: l.contact_name,
            value: l.max_budget || l.min_budget || 0,
            status: l.status,
            id: l.id,
          })),
        };
      }
      const counts: Record<string, number> = {};
      for (const l of state.leads) counts[l.status] = (counts[l.status] || 0) + 1;
      return {
        intent: 'lead_pipeline_summary',
        data_source: 'crm_leads (browser sandbox)',
        numeric_result: state.leads.length,
        answer: `Total ${state.leads.length} CRM leads across ${Object.keys(counts).length} pipeline stages.`,
        series: Object.entries(counts).map(([label, value]) => ({ label, value })),
      };
    },
    previewDigitalTwin: async (params: {
      approval_id?: string;
      workflow_id?: string;
      proposed_payload?: Fields;
    }): Promise<DigitalTwinPreview> => {
      const state = loadState();
      const appr = params.approval_id
        ? state.approvals.find((a) => a.id === params.approval_id)
        : params.workflow_id
        ? state.approvals.find((a) => a.workflow_id === params.workflow_id)
        : undefined;
      const payload = appr?.proposed_payload_json || params.proposed_payload || {};
      const email = String(payload.email || '').trim().toLowerCase();
      const name = String(payload.contact_name || payload.customer_name || '').trim();
      const matches = state.leads
        .filter((l) => (email && (l.email || '').toLowerCase() === email) || (name && l.contact_name.toLowerCase() === name.toLowerCase()))
        .slice(0, 5)
        .map((m) => ({
          id: m.id,
          contact_name: m.contact_name,
          email: m.email,
          status: m.status,
          reason: 'Matching email or name in sandbox CRM',
        }));
      return {
        simulated: true,
        mutated: false,
        approval_id: appr?.id || null,
        approval_status: appr?.status || 'preview_only',
        payload_hash: appr?.payload_hash || null,
        before_record: matches[0] || null,
        projected_after_record: {
          operation: appr?.proposed_action || 'create_lead',
          contact_name: name || 'Unnamed Lead',
          email: payload.email || null,
          phone: payload.phone || null,
          preferred_location: payload.preferred_location || null,
          property_type: payload.property_type || null,
          budget_range: payload.budget_range || payload.budget || null,
          status: matches[0]?.status || 'new',
          priority: payload.priority || 'high',
        },
        duplicate_conflicts: matches,
        policy_checks: [
          { rule: 'REQUIRE_APPROVAL_FOR_WRITES', passed: true, note: 'Human approval gate active before CRM mutation.' },
          { rule: 'CONTACT_COMPLETENESS', passed: Boolean(email || payload.phone), note: email || payload.phone ? 'Reachable contact present.' : 'Missing email/phone.' },
          { rule: 'DUPLICATE_COLLISION_CHECK', passed: matches.length === 0, note: matches.length === 0 ? 'No duplicate conflicts.' : `${matches.length} potential duplicate(s).` },
        ],
        expected_downstream_tasks: [
          'Record SHA-256 Proof-of-Execution receipt',
          'Append AuditEvent entry',
        ],
      };
    },
    getSecurityEvents: async (): Promise<SecurityTelemetry> => {
      const state = loadState();
      const events = state.auditEvents
        .filter((e) => e.outcome === 'failure' || ['approval_rejected', 'tamper_detected', 'workflow_cancelled'].includes(e.action_type))
        .slice(0, 30);
      return {
        total_security_events: events.length,
        events: events.map((e) => ({
          id: e.id,
          action_type: e.action_type,
          tool_name: e.tool_name,
          outcome: e.outcome,
          workflow_id: e.workflow_id,
          timestamp: e.timestamp,
          details: e.details_json,
        })),
        document_risk_detections: [],
      };
    },
    getModels: async (): Promise<ModelCatalogResponse> => ({
      active_provider: sandboxProvider,
      providers: [
        {
          id: 'nvidia_nim',
          label: 'NVIDIA NIM',
          configured: false,
          model: null,
          active: false,
          base_url: 'https://integrate.api.nvidia.com/v1',
          notes: 'Unavailable in local browser sandbox mode (requires backend server credentials).',
        },
        {
          id: 'nebius',
          label: 'Nebius Token Factory',
          configured: false,
          model: null,
          active: false,
          base_url: 'https://api.tokenfactory.nebius.com/v1',
          notes: 'Unavailable in local browser sandbox mode.',
        },
        {
          id: 'google_gemini',
          label: 'Google Gemini API',
          configured: false,
          model: null,
          active: false,
          base_url: 'https://generativelanguage.googleapis.com',
          notes: 'Unavailable in local browser sandbox mode.',
        },
        {
          id: 'sandbox_deterministic',
          label: 'Local Sandbox Engine',
          configured: true,
          model: 'browser-rule-engine-v1',
          active: true,
          base_url: 'browser://local-sandbox',
          notes: 'Deterministic in-browser workflow & extraction engine.',
        },
      ],
    }),
    askCopilot: async (params: { prompt: string; current_route: string }): Promise<CopilotResponse> => {
      const state = loadState();
      const pending = state.approvals.filter((a) => a.status === 'pending').length;
      return {
        answer: `Browser Sandbox summary for ${params.current_route}: ${state.leads.length} leads, ${state.documents.length} documents, ${pending} pending approvals. All actions remain inside your local browser session until the live backend connects.`,
        used_live_model: false,
        provider: sandboxProvider,
        citations: [],
        generated_at: new Date().toISOString(),
      };
    },
  },
};
