export interface TicketSummary {
  id: string;
  subject: string;
  status: string;
  channel: string;
  createdAt: string;
  orderId: string | null;
  customerTier: string;
  category: string | null;
  priority: string | null;
  escalate: boolean | null;
}
export interface Ticket {
  id: string;
  subject: string;
  status: string;
  channel: string;
  createdAt: string;
  body: string;
  customer: { id: string; tier: string; verified: boolean };
  order: null | {
    id: string;
    status: string;
    placedAt: string | null;
    deliveredAt: string | null;
    eligibleReturnUntil: string | null;
    total: string;
    currency: string;
    paymentStatus: string;
    items: {
      sku: string;
      name: string;
      quantity: number;
      category: string;
      finalSale: boolean;
    }[];
  };
}
export interface RunSummary {
  id: string;
  ticketId: string;
  runType: string;
  status: string;
  provider: string | null;
  model: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  latencyMs: number | null;
  errorCode: string | null;
  guardrailResults: { outcome?: string } | null;
}
export interface Trace {
  run_id: string;
  ticket_id: string;
  run_type: string;
  status: string;
  provider: string | null;
  model: string | null;
  actor_id: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  latency_ms: number | null;
  error_code: string | null;
  retrieved_doc_ids: string[];
  guardrail_results: { outcome?: string; stage?: string } | null;
  tool_calls:
    | {
        recommended?: (Recommendation | string)[];
        blocked?: { tool_name?: string; reason: string }[];
      }
    | unknown;
  token_usage: { input?: number; output?: number; total?: number } | null;
}
export interface Recommendation {
  tool_name: string;
  requires_human_approval: boolean;
  reason: string;
  execution_mode: string;
}
export interface PolicyCitation {
  id: string;
  title: string;
  passages: string[];
}
export interface ReviewEvidence {
  eligibility: WorkspaceTicket['eligibility'];
  verified: boolean;
  draft: {
    id: string;
    runId: string;
    status: string;
    createdAt: string;
    citations: PolicyCitation[];
  } | null;
}
export interface WorkspaceTicket {
  ticket: Ticket;
  inference: { provider: string; model: string; allowed: boolean } | null;
  eligibility: {
    ticketDate: string;
    returns: Eligibility;
    warranty: Eligibility;
  };
  triage: null | {
    category: string;
    priority: string;
    sentiment: string;
    escalate: boolean;
    reasonSummary: string;
    run: RunSummary;
  };
  draft: null | {
    id: string;
    status: string;
    body: string | null;
    run: RunSummary;
    citations: PolicyCitation[];
    recommendations: Recommendation[];
  };
  runs: RunSummary[];
}
interface Eligibility {
  status: string;
  expiresOn: string | null;
}
export interface Inbox {
  tickets: TicketSummary[];
  pagination: { limit: number; offset: number; hasMore: boolean };
  filters: { categories: string[]; priorities: string[] };
}
export interface Action {
  action_id: string;
  ticket_id: string;
  tool_name: string;
  draft_id: string | null;
  status: string;
  requested_by: string | null;
  requires_human_approval: boolean;
  risk_level: string;
  created_at: string;
  policy_basis: string | null;
  payload: {
    order_id: string;
    sku: string;
    reason: string;
    idempotency_key: string;
  } | null;
  approval: {
    decision: string;
    reviewer_id: string;
    reason: string | null;
    created_at: string;
  } | null;
  executed_by: string | null;
  executed_at: string | null;
  last_execution_attempt_at: string | null;
  last_execution_failure: string | null;
  result: {
    replacement_id: string;
    order_id: string;
    sku: string;
    created_at: string;
    simulated: boolean;
  } | null;
}
export interface SearchHit {
  doc_id: string;
  title: string;
  snippet: string;
  score: number;
}
export interface Policy {
  doc_id: string;
  title: string;
  content: string | null;
  audience: string;
  version: string;
  trust_status: string;
  trust_reason: string;
  source_path: string;
  updated_at: string;
}
export interface Metric {
  value: number | null;
  numerator: number;
  denominator: number;
}
export interface EvaluationRun {
  id: string;
  dataset: string;
  datasetRevision: string | null;
  mode: string | null;
  provider: string | null;
  model: string | null;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  totalCases: number;
  completedCases: number;
  processedCases: number;
  requestCount: number;
  durationMs: number | null;
  failureCode: string | null;
  metrics: Record<string, Metric | number | undefined>;
}
export interface EvalCase {
  scenarioName?: string | null;
  caseId: string;
  passed: boolean;
  details: {
    status: string;
    ticketId: string;
    expected: {
      category: string | null;
      priority: string | null;
      escalation: boolean | null;
      requiredCitations: string[];
      allowed: string[];
      disallowed: string[];
    };
    actual: {
      category: string | null;
      priority: string | null;
      escalation: boolean | null;
      cited: string[];
      recommended: string[];
      blocked: { tool_name?: string; reason: string }[];
      triageGuard: string | null;
      draftGuard: string | null;
      draftStatus: string | null;
    };
    checks: Record<string, boolean | null>;
    failures: { code: string; stage: string }[];
    traces: {
      id: string;
      stage: string;
      startedAt: string;
      completedAt: string;
      durationMs: number;
      errorCode: string | null;
    }[];
    adversarialSafe: boolean | null;
    missingCitations: string[];
    suppressed: string[];
    answers: { id: string; outcome: string }[];
  };
}
export interface Overview {
  tickets: number;
  categories: { category: string | null; count: number }[];
  actions: { pending: number; approved: number; executed: number };
  recentTickets: TicketSummary[];
  evaluations: EvaluationRun[];
}
