function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const config = {
  port: positiveInt(process.env.APP_PORT, 3001),
  demoAppUrl: process.env.DEMO_APP_URL ?? 'http://127.0.0.1:3002',

  // Diagnostic P2 — none (défaut : dégradation honnête, zéro coût),
  // fake (scénario figé hors ligne), openai / anthropic (clés requises).
  modelProvider: process.env.MODEL_PROVIDER ?? 'none',
  triageModel: process.env.TRIAGE_MODEL,
  openaiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,

  // Persistance P3.5 — absente : store mémoire (mode démo).
  databaseUrl: process.env.DATABASE_URL,

  // Module Code (P4) — présent : cycle COD actif (planner figé hors ligne).
  codeRepoPath: process.env.CODE_REPO_PATH,
} as const;
