import type { TraceEntry } from '@opsagent/tools';

export interface RunRecord {
  id: string;
  type: string;
  trigger: string;
  status: string;
  startedAt: string;
  endedAt?: string;
  /** Le diagnostic du run, conservé pour relecture — dashboard, post-mortem, audit. */
  result?: unknown;
}

export interface RunStore {
  createRun(init: { type: string; trigger: string }): string;
  endRun(id: string, status: string, result?: unknown): void;
  getRun(id: string): RunRecord | undefined;
  listRuns(): RunRecord[];
  addToolCall(entry: TraceEntry): void;
  getTrace(runId: string): TraceEntry[];
}

/**
 * Store mémoire — P1. Le contrat RunStore sera implémenté en Postgres/Drizzle en P2 :
 * docker-compose.yml est prêt, docs/db/schema.sql est le contrat de données.
 * L'état ne vit jamais dans le processus au-delà d'un run (règle : runtime sans état métier).
 */
export class InMemoryRunStore implements RunStore {
  private readonly runs: RunRecord[] = [];
  private readonly calls = new Map<string, TraceEntry[]>();
  private counter = 0;

  createRun(init: { type: string; trigger: string }): string {
    this.counter += 1;
    const prefix = init.type === 'incident' ? 'INC' : 'RUN';
    const id = `${prefix}-${String(this.counter).padStart(4, '0')}`;
    this.runs.push({ id, ...init, status: 'running', startedAt: new Date().toISOString() });
    this.calls.set(id, []);
    return id;
  }

  endRun(id: string, status: string, result?: unknown): void {
    const run = this.runs.find((r) => r.id === id);
    if (run) {
      run.status = status;
      run.endedAt = new Date().toISOString();
      if (result !== undefined) run.result = result;
    }
  }

  getRun(id: string): RunRecord | undefined {
    return this.runs.find((r) => r.id === id);
  }

  listRuns(): RunRecord[] {
    return [...this.runs].reverse();
  }

  addToolCall(entry: TraceEntry): void {
    const list = this.calls.get(entry.runId);
    if (list) list.push(entry);
  }

  getTrace(runId: string): TraceEntry[] {
    return [...(this.calls.get(runId) ?? [])];
  }
}
