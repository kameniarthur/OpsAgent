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

/**
 * Le port de persistance des runs — asynchrone dès P3.5 : deux backends,
 * mémoire (démo/dev sans Docker) et Postgres (runs réellement rejouables),
 * le même contrat.
 */
export interface RunStore {
  createRun(init: { type: string; trigger: string }): Promise<string>;
  endRun(id: string, status: string, result?: unknown): Promise<void>;
  getRun(id: string): Promise<RunRecord | undefined>;
  listRuns(): Promise<RunRecord[]>;
  addToolCall(entry: TraceEntry): Promise<void>;
  getTrace(runId: string): Promise<TraceEntry[]>;
}

/** Backend mémoire — démo, tests, développement sans Docker. */
export class InMemoryRunStore implements RunStore {
  private readonly runs: RunRecord[] = [];
  private readonly calls = new Map<string, TraceEntry[]>();
  private counter = 0;

  async createRun(init: { type: string; trigger: string }): Promise<string> {
    this.counter += 1;
    const prefix = init.type === 'incident' ? 'INC' : init.type === 'code' ? 'CODE' : 'RUN';
    const id = `${prefix}-${String(this.counter).padStart(4, '0')}`;
    this.runs.push({ id, ...init, status: 'running', startedAt: new Date().toISOString() });
    this.calls.set(id, []);
    return id;
  }

  async endRun(id: string, status: string, result?: unknown): Promise<void> {
    const run = this.runs.find((r) => r.id === id);
    if (run) {
      run.status = status;
      run.endedAt = new Date().toISOString();
      if (result !== undefined) run.result = result;
    }
  }

  async getRun(id: string): Promise<RunRecord | undefined> {
    const run = this.runs.find((r) => r.id === id);
    return run ? { ...run } : undefined;
  }

  async listRuns(): Promise<RunRecord[]> {
    return [...this.runs].reverse();
  }

  async addToolCall(entry: TraceEntry): Promise<void> {
    const list = this.calls.get(entry.runId);
    if (list) list.push(entry);
  }

  async getTrace(runId: string): Promise<TraceEntry[]> {
    return [...(this.calls.get(runId) ?? [])];
  }
}
