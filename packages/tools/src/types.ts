import type { ZodType } from 'zod';

/**
 * La frontière, version annexe B du cadrage : trois types d'outils.
 *   read     — lecture libre et tracée
 *   validate  — exécution ISOLÉE en sandbox (tests, lint) : libre et tracée,
 *               mais jamais sur l'état réel du système
 *   write    — écriture : approbation humaine obligatoire
 */
export type ToolPermission = 'read' | 'write' | 'validate';

/** Chaque échec est nommé, jamais avalé : la trace doit dire *pourquoi*. */
export type ToolErrorKind =
  | 'unknown_tool'
  | 'invalid_input'
  | 'unauthorized'
  | 'timeout'
  | 'handler_error';

export interface ToolOutput {
  ok: boolean;
  data?: unknown;
  error?: string;
  errorKind?: ToolErrorKind;
}

export interface ToolContext {
  runId: string;
  /** Abort déclenché à l'expiration du timeout de l'outil — les handlers DOIVENT le respecter. */
  signal: AbortSignal;
}

export interface ToolDefinition<I = unknown> {
  name: string;
  description: string;
  inputSchema: ZodType<I>;
  permission: ToolPermission;
  timeoutMs: number;
  /** Si true, la sortie renvoyée à l'appelant (donc au modèle) est redactée. Les traces le sont TOUJOURS. */
  redactSecrets: boolean;
  handler: (input: I, ctx: ToolContext) => Promise<ToolOutput>;
}

/** Une ligne d'audit par appel d'outil, réussi ou non. NF04 : 100 % des appels tracés. */
export interface TraceEntry {
  runId: string;
  tool: string;
  permission: ToolPermission;
  input: unknown;
  output: unknown;
  ok: boolean;
  errorKind?: ToolErrorKind;
  durationMs: number;
  startedAt: string;
}

export type TraceSink = (entry: TraceEntry) => void | Promise<void>;

/** Le « oui » humain. Sans lui, aucun outil d'écriture ne s'exécute — invariant testé. */
export interface ApprovalToken {
  runId: string;
  tool: string;
  approvedBy: string;
  at: string;
}

export interface CallOptions {
  runId: string;
  trace?: TraceSink;
  approval?: ApprovalToken;
}
