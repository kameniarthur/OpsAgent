export const API_URL = process.env.NEXT_PUBLIC_AGENT_API_URL ?? 'http://127.0.0.1:3001';

export interface RunResult {
  summary?: {
    causeProbable: string;
    confidenceLevel: 'high' | 'medium' | 'low';
    evidences: string[];
    impact: string;
  };
  note?: string;
  actions: {
    suggestions: Array<{ label: string; tool: string; risk: string; rationale: string }>;
    approvals: Array<{ id: string; tool: string; status: string; rationale: string }>;
    invalid: unknown[];
  };
}

export interface RunRecord {
  id: string;
  type: string;
  trigger: string;
  status: string;
  startedAt: string;
  endedAt?: string;
  result?: RunResult;
}

export interface TraceEntry {
  runId: string;
  tool: string;
  permission: 'read' | 'write';
  ok: boolean;
  durationMs: number;
  startedAt: string;
  errorKind?: string;
  output?: unknown;
}

export interface ApprovalRecord {
  id: string;
  runId: string;
  tool: string;
  input: unknown;
  rationale: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'executed';
  requestedAt: string;
  expiresAt: string;
  approvedBy?: string;
  result?: unknown;
}

export interface AuditEvent {
  runId: string;
  actor: string;
  event: string;
  detail?: string;
  at: string;
}

export interface ToolSummary {
  name: string;
  description: string;
  permission: 'read' | 'write' | 'validate';
  timeoutMs: number;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`API ${res.status} sur ${path}`);
  return (await res.json()) as T;
}

export const CONFIDENCE_FR: Record<string, string> = {
  high: 'élevé',
  medium: 'moyen',
  low: 'faible',
};

export function heure(iso: string | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR');
}
