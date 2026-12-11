-- OpsAgent — modèle de données minimal
-- Référence de contrat : cadrage v1.0 §9.5, intégrant les corrections v1.1 :
--   n°3 : les sorties redactées sont stockées (le run est réellement rejouable, pas seulement expliqué)
--   n°8 : agent_actions porte une expiration (un run ne reste jamais bloqué silencieusement)
-- Exécution : P2, via migrations Drizzle.

CREATE EXTENSION IF NOT EXISTS vector;

-- Le run : du déclencheur au statut final.
CREATE TABLE agent_runs (
  id            TEXT PRIMARY KEY,               -- ex. INC-0042
  type          TEXT NOT NULL CHECK (type IN ('incident', 'code', 'mcp', 'eval')),
  trigger       TEXT NOT NULL,                 -- slack | webhook | github | api
  status        TEXT NOT NULL CHECK (status IN ('triggered','contextualized','planned','tool_calling',
                                               'awaiting_approval','executing','reporting','completed','failed','rejected')),
  cost_tokens   INTEGER NOT NULL DEFAULT 0,
  budget_tokens INTEGER NOT NULL DEFAULT 0,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at      TIMESTAMPTZ,
  result        TEXT                           -- diagnostic JSON stocké : le run est REJOUABLE (correction v1.1 n°3)
);

-- Chaque appel d'outil, lectures comprises. 100 % tracés (NF04).
CREATE TABLE tool_calls (
  id              BIGSERIAL PRIMARY KEY,
  run_id          TEXT NOT NULL REFERENCES agent_runs(id),
  tool            TEXT NOT NULL,
  permission      TEXT NOT NULL CHECK (permission IN ('read', 'write')),
  redacted_input  TEXT NOT NULL,              -- jamais l'entrée brute (NF05)
  redacted_output TEXT,                       -- correction v1.1 n°3
  ok              BOOLEAN NOT NULL,
  error_kind      TEXT,                       -- unknown_tool | invalid_input | unauthorized | timeout | handler_error
  duration_ms     INTEGER NOT NULL,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tool_calls_run_idx ON tool_calls(run_id);

-- File d'approbation. La transition pending -> executed est immuable et horodatée :
-- c'est la seule preuve que l'humain a réellement autorisé.
CREATE TABLE agent_actions (
  id           BIGSERIAL PRIMARY KEY,
  run_id       TEXT NOT NULL REFERENCES agent_runs(id),
  tool         TEXT NOT NULL,
  payload      JSONB NOT NULL,
  rationale    TEXT NOT NULL,                 -- motif + preuves citées, affichées à côté du bouton
  status       TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','expired','executed')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by  TEXT,                          -- RBAC : seul un rôle autorisé peut approuver
  approved_at  TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ,                   -- correction v1.1 n°8
  result       TEXT,                           -- résultat de l'exécution, JSON
  executed_at  TIMESTAMPTZ
);

-- Runbooks et connaissances, versionnés, recherchés par similarité (pgvector).
CREATE TABLE memories (
  id         BIGSERIAL PRIMARY KEY,
  source     TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  content    TEXT NOT NULL,
  embedding  vector(1536),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Scénarios gold : 20 publics rejoués en CI, 5 privés hors CI (correction v1.1 n°6).
CREATE TABLE eval_results (
  id             BIGSERIAL PRIMARY KEY,
  scenario       TEXT NOT NULL,
  score          INTEGER NOT NULL,
  model          TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Journal immuable des décisions.
CREATE TABLE audit_events (
  id         BIGSERIAL PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES agent_runs(id),
  actor      TEXT NOT NULL,
  event      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
