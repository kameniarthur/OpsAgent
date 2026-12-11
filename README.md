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

Prérequis : Node 22+, pnpm 9/10. P1/P2 ne nécessitent **ni Docker ni Slack ni clé IA**.

```bash
pnpm install
cp .env.example .env        # MODEL_PROVIDER=fake : scénario figé, reproductible hors ligne
pnpm test                   # tous les tests verts sans aucun service externe
pnpm evaluate               # 10 scénarios gold — 10/10 ou la CI refuse le merge
docker compose up -d        # optionnel : Postgres+pgvector — runs rejouables (P3.5)
pnpm dev                    # demo-app (:3002) + agent-core (:3001) + dashboard (:3000)
```

> **Persistance** : `DATABASE_URL` présent → Postgres (migrations au démarrage, approbations durables, audit persistant — le run survit à un redémarrage du process, testcontainers le prouve en CI). Absent → mémoire, assumé et tracé dans le log.

## Le module Code (P4) — issue → PR testée

```bash
node scripts/prepare-code-repo.mjs          # le dépôt observé : un timeout figé à 2000 ms
# démarre agent-core avec CODE_REPO_PATH=fixtures/code-repo (voir .env.example)
```

```powershell
# 1. L'issue devient un run : plan publié, patch dans un worktree JETABLE, tests en sandbox Docker
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/runs/code -ContentType "application/json" `
  -Body '{"issue":{"number":218,"title":"Timeout trop court","description":"Porter le défaut à 5000 ms, rendre configurable."}}'
#    → plan explicite · sandbox : exit 0 · create_pull_request EN ATTENTE · aucune PR ouverte seule

# 2. L'humain décide
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/approvals/ACT-0001/approve `
  -ContentType "application/json" -Body '{"approvedBy":"arthur"}'
#    → PR brouillon enregistrée (plan + diff + résultats de tests) — le merge reste humain (COD-12)
```

> Sandbox : conteneur jetable, **réseau coupé**, CPU/mémoire/pids bornés, timeout armé. Sandbox rouge → **aucune PR, jamais** (COD-10). Les vraies PR GitHub arrivent avec `GITHUB_TOKEN` (le port `PullRequestPort` est prêt) ; le planner réel (LLM) se branche comme l'incident sur `MODEL_PROVIDER`.

Ouvre **http://localhost:3000** — le dashboard :

- **Runs** : KPI en tête, table dense, chaque run cliquable pour relire le déroulé
- **Approbations** : le centre de décision, **les preuves à côté du bouton** — c'est la règle v1.1 en plein écran
- **Outils MCP** : ce que l'agent sait faire, permissions et timeouts, la frontière visible
- **Détail du run** : la chronologie d'incident — résumé, trace en timeline, audit

> **Design** : dark OLED data-dense, système de design généré par le skill **ui-ux-pro-max** (règle « Status Page / Incident Management »), figé dans `design-system/opsagent/MASTER.md`. Typographie Developer Mono (JetBrains Mono + IBM Plex Sans).
> Le skill est installé **globalement** sur ce poste (`~/.opencode/skills/`, via `npm i -g ui-ux-pro-max-cli` puis `uipro init --ai opencode --global`) — réutilisable sur tous tes projets.

Puis joue l'incident INC-1042 complet — du diagnostic à la correction approuvée :

```powershell
# 1. Un déploiement tue le worker de billing-api
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3002/chaos/deploy

# 2. L'agent diagnostique : signaux en parallèle, runbooks, résumé structuré, propositions
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/runs/incident `
  -ContentType "application/json" -Body '{"service":"billing-api"}'
#    → summary (cause, confiance, preuves) + actions.approvals EN ATTENTE + rien d'exécuté

# 3. L'humain décide — la seule porte vers l'exécution
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3001/approvals/ACT-0001/approve `
  -ContentType "application/json" -Body '{"approvedBy":"arthur"}'
#    → restart_worker exécuté, tracé, audité ; la demo-app confirme worker=alive
```

Pour relire : `GET /runs/INC-0001` (run + trace + audit), `GET /approvals?status=pending` (file d'approbation).

> **Modèles** : `MODEL_PROVIDER=none` (défaut, dégradation honnête — aucun diagnostic inventé) · `fake` (démo figée hors ligne) · `openai`/`anthropic` (clés requises ; modèles autorisés listés dans `apps/agent-core/src/config/models.ts`).
>
> Sur Windows, P1/P2 tournent nativement. WSL2 devient utile en P3 (compose) et obligatoire en P4 (sandbox).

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
| **P1 — Socle MCP** | ToolRegistry + Zod, 3 outils de lecture tracés, frontière écriture→approbation, serveur MCP stdio, demo-app | ✅ |
| **P2 — Incident MVP** | Diagnostic LLM structuré (fake/openai/anthropic), outils d'écriture (`restart_worker`, `clear_cache`), ApprovalService + audit + expiration, recherche de runbooks, routes d'approbation | ✅ ce dépôt |
| P2.5 — Slack | Surcouche de démo : boutons Approuver/Refuser appelant les routes d'approbation | prochain |
| **P3 — Évaluations** | 10 scénarios gold rejouables (`pnpm evaluate`), notés selon l'annexe C (cause 40, preuves 20, action 20, attente 20, seuil 80), invariants pass/fail séparés, branchées en CI | ✅ 10/10 en local |
| **P3.5 — Persistance** | Drizzle + Postgres + compose : runs **rejouables** (diagnostic, trace, audit, approbations survivent au redémarrage), migrations committées, tests Testcontainers | ✅ |
| **P3.6 — Dashboard** | Next.js 15 + Tailwind 4 : runs, détail complet (résumé + trace + audit), **centre d'approbation avec preuves à côté du bouton**, catalogue d'outils | ✅ |
| **P4 — Code Agent (MVP)** | Cycle COD complet : issue → plan validé (garde-fou) → worktree jetable → patch → **sandbox Docker réel** (réseau coupé, bornes, timeout) → PR brouillon **en attente d'approbation** ; rouge = aucune PR. Permission `validate` (annexe B) pour `run_tests` | ✅ |
| P4.1 — Vrai GitHub | Adaptateur Octokit sur `PullRequestPort` (GITHUB_TOKEN) + webhook issues `agent:code` + planner LLM réel | en attente de ton token |
| P5 — Durcissement | Redaction (fait), permissions RBAC, retries, limites, tests de charge | |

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
