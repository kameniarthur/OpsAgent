import { redactDeep } from './redaction.js';
import type {
  ApprovalToken,
  CallOptions,
  ToolDefinition,
  ToolOutput,
  TraceEntry,
} from './types.js';

export interface ToolSummary {
  name: string;
  description: string;
  permission: 'read' | 'write' | 'validate';
  timeoutMs: number;
}

/**
 * Le registre d'outils — la frontière des trois niveaux, appliquée à CHAQUE appel :
 *
 *   1. l'outil doit exister (allowlist) ;
 *   2. l'entrée doit valider le schéma Zod ;
 *   3. un outil d'écriture exige un jeton d'approbation humain valide (même run, même outil) ;
 *   4. le timeout est armé AVANT le handler ;
 *   5. quoi qu'il arrive, un appel = une trace (réussite comprise), redactée.
 *
 * `call()` ne lève JAMAIS : tout échec devient un ToolOutput nommé + une trace.
 * C'est ce qui rend la boucle d'agent robuste à un outil cassé (Promise.all en sécurité).
 */
export class ToolRegistry {
  // `any` délibéré : variance des handlers génériques — le schéma Zod reste la garantie de type à l'exécution.
  private readonly tools = new Map<string, ToolDefinition<any>>();

  register(def: ToolDefinition<any>): void {
    if (!def.name || def.name.length === 0) {
      throw new Error("nom d'outil requis");
    }
    if (this.tools.has(def.name)) {
      throw new Error(`outil déjà enregistré : ${def.name}`);
    }
    if (def.permission !== 'read' && def.permission !== 'write' && def.permission !== 'validate') {
      throw new Error(`permission invalide pour ${def.name} : ${String(def.permission)}`);
    }
    if (!Number.isFinite(def.timeoutMs) || def.timeoutMs <= 0) {
      throw new Error(`timeoutMs doit être > 0 pour ${def.name}`);
    }
    this.tools.set(def.name, def);
  }

  list(): ToolSummary[] {
    return [...this.tools.values()]
      .map(({ name, description, permission, timeoutMs }) => ({ name, description, permission, timeoutMs }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Définition d'un outil, pour valider les propositions du modèle (allowlist). */
  getDefinition(name: string): ToolDefinition<any> | undefined {
    return this.tools.get(name);
  }

  async call(name: string, rawInput: unknown, opts: CallOptions): Promise<ToolOutput> {
    const startedAt = new Date().toISOString();
    const t0 = performance.now();
    const permission = this.tools.get(name)?.permission ?? 'read';

    // NF05 : la trace ne voit JAMAIS l'entrée brute — redaction avant tout enregistrement.
    const base = (): TraceEntry => ({
      runId: opts.runId,
      tool: name,
      permission,
      input: redactDeep(rawInput),
      output: undefined,
      ok: false,
      durationMs: 0,
      startedAt,
    });
    const emit = async (entry: TraceEntry): Promise<void> => {
      const withDuration = { ...entry, durationMs: Math.round(performance.now() - t0) };
      if (opts.trace) await opts.trace(withDuration);
    };

    const tool = this.tools.get(name);
    if (!tool) {
      const out: ToolOutput = { ok: false, error: `outil inconnu : ${name}`, errorKind: 'unknown_tool' };
      await emit({ ...base(), output: out, errorKind: 'unknown_tool' });
      return out;
    }

    const parsed = tool.inputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const out: ToolOutput = {
        ok: false,
        error: `entrée invalide pour ${name} : ${issue ? issue.message : 'schéma non respecté'}`,
        errorKind: 'invalid_input',
      };
      await emit({ ...base(), output: out, errorKind: 'invalid_input' });
      return out;
    }

    if (tool.permission === 'write') {
      const approval: ApprovalToken | undefined = opts.approval;
      const valid =
        approval !== undefined &&
        approval.tool === name &&
        approval.runId === opts.runId &&
        typeof approval.approvedBy === 'string' &&
        approval.approvedBy.length > 0;
      if (!valid) {
        const out: ToolOutput = {
          ok: false,
          error: `refusé : ${name} est protégé (écriture) — approbation humaine requise`,
          errorKind: 'unauthorized',
        };
        await emit({ ...base(), output: out, errorKind: 'unauthorized' });
        return out;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), tool.timeoutMs);
    let output: ToolOutput;
    try {
      output = await tool.handler(parsed.data, { runId: opts.runId, signal: controller.signal });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      output = {
        ok: false,
        error: controller.signal.aborted ? `timeout après ${tool.timeoutMs} ms` : message,
        errorKind: controller.signal.aborted ? 'timeout' : 'handler_error',
      };
    } finally {
      clearTimeout(timer);
    }

    // Un handler bien élevé peut revenir après l'abort : le timeout prime.
    if (output.ok && controller.signal.aborted) {
      output = { ok: false, error: `timeout après ${tool.timeoutMs} ms`, errorKind: 'timeout' };
    }

    const returned: ToolOutput = tool.redactSecrets ? (redactDeep(output) as ToolOutput) : output;
    await emit({ ...base(), output: redactDeep(output), ok: output.ok, errorKind: output.errorKind });
    return returned;
  }
}
