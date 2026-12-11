# OpsAgent

> Copilote d'agents MCP pour incidents & code.
> **« L'humain décide. L'agent exécute. »**

Runtime d'agents IA outillé par MCP : diagnostiquer les incidents de production et transformer des issues GitHub en pull requests testées — toujours sous contrôle humain explicite.

## La règle des trois niveaux

| Niveau | Règle | Exemples |
|---|---|---|
| **Lecture** | libre et tracée | `read_logs`, `check_health`, `inspect_queue` |
| **Proposition** | libre, jamais exécutée | résumés, plans, actions proposées |
| **Action** | après approbation humaine uniquement | `restart_worker`, `apply_patch` |

Deux invariants, vérifiés par les tests : **une action non traçable n'est pas autorisée**, et **zéro secret ne part vers le modèle ou les traces** (redaction systématique dans `packages/tools`).

## Démarrage rapide

Prérequis : Node 22+, pnpm 9/10. P1 ne nécessite **ni Docker ni Slack**.

```bash
pnpm install
pnpm test          # registry + API — verts sans Docker
pnpm dev           # demo-app (:3002) + agent-core (:3001)
```

Puis déclenche l'incident du scénario INC-1042 :

```bash
curl -X POST http://127.0.0.1:3002/chaos/deploy          # le déploiement tue le worker
curl -X POST http://127.0.0.1:3001/runs/incident \
     -H 'content-type: application/json' \
     -d '{"service":"billing-api"}'
```

Réponse : un run `INC-000n`, trois signaux collectés **en parallèle** (logs, santé, file) et la trace complète des appels d'outils. `GET /runs/:id` pour relire, `GET /runs` pour lister.

> Sur Windows, P1 tourne nativement. À partir de P2 (sandbox Docker, Postgres), travaille dans **WSL2** (ADR-0001).

## Structure

```
OpsAgent/
├─ apps/
│  ├─ agent-core/     # Fastify : AgentLoop, ToolRegistry câblé, runs + traces, serveur MCP stdio
│  └─ admin/          # dashboard — arrive en P3 (process séparé, règle S10)
├─ packages/
│  └─ tools/          # LE contrat : ToolRegistry, Zod, permissions, timeouts, redaction
├─ demo-app/          # l'application « observée », volontairement cassable (zéro dépendance)
├─ docs/              # cadrage, présentation v1.1, revue, ADR, contrat de données
└─ docker-compose.yml # Postgres + pgvector, Redis — utilisé à partir de P2
```

## Où en est le projet

| Phase | Contenu | Statut |
|---|---|---|
| **P0 — Cadrage** | docs, revue critique, ADR-001 (stack Node.js + TS), CI | ✅ |
| **P1 — Socle MCP** | ToolRegistry + Zod, 3 outils de lecture tracés, frontière écriture→approbation, serveur MCP stdio, demo-app | ✅ ce dépôt |
| P2 — Incident MVP | LLM (Vercel AI SDK), résumé structuré, ApprovalService + Slack, scénario bout en bout | prochain |
| P3 — Mesure | Drizzle + Postgres (compose), évals gold, dashboard, coûts | |
| P4 — Code Agent | sandbox Docker, worktrees, PR brouillon | |

Jalons : J1 (gel des contrats d'outils) approché dès que les 5 outils de lecture existent.

## Les outils OpsAgent dans ton éditeur

```bash
pnpm mcp    # serveur MCP sur stdio
```

Branche-le dans Claude Desktop, Cursor ou tout client MCP : chaque outil devient appelable, avec **la même frontière de permissions** — l'écriture est refusée sans approbation, même via MCP.

## Documentation

- `docs/OpsAgent-presentation-v1.1.pdf` — guide fonctionnel consolidé (**source de vérité courante**)
- `docs/OpsAgent-cadrage.pdf` — cadrage technique v1.0
- `docs/OpsAgent-review.md` — revue critique du 11/12/2026
- `docs/adr/` — décisions datées
- `docs/db/schema.sql` — contrat de données (exécuté en P2)

## Histoire en trois phrases

J'ai construit un runtime d'agents MCP. Il résout un incident et transforme une issue en PR testée. Rien ne s'exécute sans trace et sans approbation humaine.
