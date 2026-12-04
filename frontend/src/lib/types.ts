export type Fields = Record<string, unknown>;

export type SessionMode = 'initializing' | 'guest' | 'authenticated' | 'sandbox';

export interface Profile {
  user: { full_name: string; email: string };
  current_organization: { id: string; name: string; role: string; is_demo_guest?: boolean };
}

export interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  email?: string;
  phone?: string;
  company?: string;
  is_demo?: boolean;
  created_at: string;
}

export interface PropertyItem {
  id: string;
  title: string;
  address: string;
  city: string;
  state: string;
  price: number;
  bedrooms: number;
  bathrooms: number;
  square_feet: number;
  property_type: string;
  status: string;
  description?: string;
  is_demo?: boolean;
  created_at: string;
}

export interface TaskItem {
  id: string;
  lead_id?: string | null;
  title: string;
  description?: string;
  due_date?: string;
  status: string;
  priority: string;
  is_demo?: boolean;
  created_at: string;
}

export interface ReadinessStatus {
  ready: boolean;
  database: { ready: boolean; dialect?: string; tables_verified?: boolean; reason?: string };
  ai_provider: { name: string; model: string | null; status: string };
  guest_demo_enabled: boolean;
  request_id?: string | null;
}

export interface Provider {
  name: string;
  model: string | null;
  status: string;
  verified?: boolean;
  infrastructure?: string;
  response_model?: string;
  checked_at?: string;
  error?: string;
}

export interface AuditEvent {
  id: string;
  action_type: string;
  tool_name?: string;
  actor_email?: string;
  workflow_id?: string;
  resource_type?: string;
  resource_id?: string;
  approval_id?: string;
  outcome: string;
  timestamp: string;
  details_json?: Fields;
  correlation_id: string;
  is_demo?: boolean;
}

export interface Lead {
  id: string;
  contact_name: string;
  email?: string;
  phone?: string;
  source?: string;
  status: string;
  preferred_location?: string;
  property_type?: string;
  budget_range?: string;
  min_budget?: number;
  max_budget?: number;
  bedrooms?: number;
  property_requirements?: string;
  priority: string;
  is_demo?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface LeadView {
  lead: Lead;
  notes: { id: string; content: string; created_at: string }[];
  tasks: { id: string; title: string; status: string; priority: string; due_date?: string; created_at: string }[];
  activities: { id: string; summary?: string; details?: string; activity_type: string; created_at: string }[];
}

export interface Workflow {
  id: string;
  skill_id: string;
  status: string;
  initial_instruction: string;
  context_data_json?: Fields;
  final_summary?: string;
  error_message?: string;
  is_demo?: boolean;
  created_at: string;
}

export interface Dashboard {
  success?: boolean;
  generated_at?: string;
  metrics: Record<string, number>;
  lead_status_breakdown?: Record<string, number>;
  recent_leads?: Lead[];
  recent_workflows?: Workflow[];
  recent_activities: AuditEvent[];
  demo_summary?: {
    demo_leads: number;
    real_leads: number;
    has_demo_records: boolean;
    all_demo_records: boolean;
  };
  ai_provider: Provider;
}

export interface DocumentRow {
  id: string;
  original_name: string;
  processing_status: string;
  mime_type: string;
  file_size: number;
  storage_path?: string;
  is_demo?: boolean;
  created_at: string;
  raw_text?: string;
  error_message?: string;
}

export interface Approval {
  id: string;
  workflow_id: string;
  proposed_action: string;
  proposed_payload_json: Fields;
  status: string;
  risk_category: string;
  target_resource_id?: string;
  expires_at: string;
  payload_hash: string;
  requesting_user_id?: string;
  approver_notes?: string;
  execution_result_json?: Fields;
  is_demo?: boolean;
  created_at?: string;
}

export interface Step {
  id: string;
  step_number: number;
  step_type: string;
  status: string;
  created_at: string;
  input_data_json?: Fields;
  output_data_json?: Fields;
}

export interface WorkflowView {
  workflow: Workflow;
  steps: Step[];
  approval?: Approval | null;
  receipt_available?: boolean;
}

export interface Receipt extends Fields {
  workflow_id: string;
  receipt_hash: string;
  provider?: string;
  model?: string;
  executed_at?: string;
  operation: unknown;
  database_verification: unknown;
}

export interface ReceiptVerification {
  verified: boolean;
  receipt_hash: string;
  expected_hash?: string;
  hash_matches?: boolean;
  approval_verified?: boolean;
  database_verified?: boolean;
  audit_event_count?: number;
}

export interface Skill {
  id?: string;
  skill_id: string;
  name: string;
  description: string;
  version: string;
  is_enabled: boolean;
  allowed_tools_json: string[];
  approval_policy_json?: Fields;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface DemoStatus {
  allowed: boolean;
  is_demo_guest_org?: boolean;
  demo_leads: number;
  real_leads: number;
  demo_documents: number;
  demo_workflows: number;
  demo_approvals: number;
  demo_audit_events: number;
  demo_properties?: number;
  demo_tasks?: number;
}

export interface KnowledgeGraphNode {
  id: string;
  kind: 'document' | 'workflow' | 'approval' | 'lead' | string;
  label: string;
  status: string;
  is_demo: boolean;
  meta: Fields;
}

export interface KnowledgeGraphEdge {
  source: string;
  target: string;
  label: string;
}

export interface KnowledgeGraph {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  summary: {
    documents: number;
    workflows: number;
    approvals: number;
    leads: number;
    edge_count: number;
  };
}

export interface AnalyticsQueryResult {
  intent: string;
  data_source: string;
  numeric_result: number;
  answer: string;
  series: { label: string; value: number; status?: string; id?: string }[];
}

export interface DigitalTwinPreview {
  simulated: boolean;
  mutated: boolean;
  approval_id?: string | null;
  approval_status: string;
  payload_hash?: string | null;
  before_record: Fields | null;
  projected_after_record: Fields;
  duplicate_conflicts: { id: string; contact_name: string; email?: string; status: string; reason: string }[];
  policy_checks: { rule: string; passed: boolean; note: string }[];
  expected_downstream_tasks: string[];
}

export interface SecurityTelemetry {
  total_security_events: number;
  events: {
    id: string;
    action_type: string;
    tool_name?: string;
    outcome: string;
    workflow_id?: string;
    timestamp: string;
    details?: Fields;
  }[];
  document_risk_detections: {
    document_id: string;
    extraction_id: string;
    flags: string[];
    created_at: string;
  }[];
}

export interface ModelCatalogItem {
  id: string;
  label: string;
  configured: boolean;
  model: string | null;
  active: boolean;
  base_url: string;
  notes: string;
}

export interface ModelCatalogResponse {
  active_provider: Provider;
  providers: ModelCatalogItem[];
}

export interface CopilotResponse {
  answer: string;
  used_live_model: boolean;
  provider: Provider;
  citations: { type: string; id: string; label: string }[];
  generated_at: string;
}

export type Extraction = { id: string; review_status: string; field_metadata_json?: Fields } & Fields;

export function human(value: string) {
  return value.replace(/_/g, ' ');
}

export function localTime(value?: string) {
  if (!value) return 'Unavailable';
  const date = new Date(/(Z|[+-]\d\d:\d\d)$/i.test(value) ? value : value + 'Z');
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString();
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}
