# Revue critique du cadrage OpsAgent

**Document** : Revue indépendante des spécifications v1.0
**Date** : 11 décembre 2026
**Sources** : `OpsAgent-presentation.pdf` (guide fonctionnel v1.0, 28/11/2026) · `OpsAgent-cadrage.pdf` (cadrage technique v1.0, 28/11/2026) · inspection du dossier `ai-agent/` existant
**Statut** : Réflexion pré-implémentation — aucune décision actée ici

---

## 1. Synthèse en trois phrases

OpsAgent est un runtime d'agents MCP avec deux modules (incident, code) partageant un socle de gouvernance. Sa vraie innovation n'est pas l'IA mais la **frontière de sécurité à trois niveaux** : lecture libre, écriture approuvée, publication validée. Le cadrage est d'une maturité rare ; le risque principal n'est pas conceptuel mais **exécutionnel** : périmètre large, stack à trancher définitivement, et une brique implicite manquante (l'application observée).

---

## 2. Ce qui est très solide (à ne pas toucher)

| Force | Pourquoi ça compte |
|---|---|
| Identifiants d'exigences (F01–F15, NF01–NF10, S01–S10, P01–P12) | Rend le projet auditable et le scope défendable. |
| Modèle à 3 niveaux (lecture / proposition / action) | Le vrai produit. Frontière architecturale, pas cosmétique. |
| `runId` pivot de traçabilité | « Une action non traçable n'est pas autorisée » — bon principe directeur. |
| Évaluations gold en CI (20 scénarios, seuil > 90 %) | Ce que la majorité des projets d'agents n'ont pas ; signal portfolio majeur. |
| Dégradation honnête (INC-12) | Anti-hallucination par design, affichée dans l'interface. |
| Critères de sortie par phase + définition de « terminé » | Antidote explicite aux « 90 % terminés » invisibles. |
| Journal de décision Laravel vs Node (annexe A) | Décision motivée, argumentée, datée. |

---

## 3. Tensions et risques identifiés

### R1 — Contradiction stack : à trancher immédiatement ⚠️

Le cadrage tranche **Node.js + TypeScript** (annexe A, raisons solides : SSE natif, `Promise.allSettled`, SDK MCP/Vercel AI de première qualité). Or le dossier `ai-agent/` sur le disque est un **scaffold Laravel fraîchement installé** : migrations par défaut, aucune ligne de code métier, aucun historique git, README d'origine Laravel.

Deux lectures possibles :
- vestige d'une exploration antérieure au cadrage → à archiver proprement ;
- hésitation persistante → à trancher par écrit, sinon le projet démarre sur un ambiguïté fondatrice.

**Recommandation** : rédiger **ADR-001 (trancher la stack)**. Si Node.js est confirmé, archiver le scaffold Laravel ou lui donner explicitement un rôle secondaire (ex. admin externe, option laissée ouverte par l'annexe A). Ne pas laisser les deux chemins ouverts.

### R2 — Périmètre ambitieux pour 7 semaines en solo

Le phasage P0→P6 est le bon antidote, mais le **Code Agent + sandbox arrive en P4**, alors que c'est le morceau le plus dur (worktrees, conteneur, lint/tests, PR). Un glissement de calendrier se jouera là.

**Recommandation** : dérisquer P4 dès P2/P3 par un **spike sandbox** volontairement imparfait : worktree git + conteneur Docker + exécution de `npm test` + capture de l'exit code. Une demi-journée suffit pour savoir si l'hôte de dev coopère.

### R3 — L'application « observée » n'existe pas (brique implicite)

L'Incident Agent doit lire des logs, un `/up`, une file, des workers… mais aucune spec ne décrit **l'application cible qui casse**. Sans elle, le module n'a rien de réel à diagnostiquer et la démo n°1 n'est pas reproductible (NF06).

**Recommandation** : faire de la `demo-app` un livrable explicite de P2 — petit service avec endpoint `/up`, worker + file, logs, et un **bouton « déclencher l'incident »** (tuer le worker, injecter des erreurs). C'est aussi ce qui rendra la démo crédible.

### R4 — Environnement de dev : Windows

Le poste de développement est Windows. Sandbox Docker + git worktree y est faisable mais douloureux.

**Recommandation** : exiger **WSL2** pour le runtime et Docker ; documenter le prérequis dans le README (règle S09 du cadrage, prolongée au poste de travail).

### R5 — Dépendance de la démo au canal Slack

Slack est le canal vitrine, mais il exige un workspace, une app configurée, des tokens. La présentation (annexe C, FAQ) prévoit déjà le webhook générique.

**Recommandation** : inverser l'ordre implicite — **webhook générique comme chemin principal** (démo reproductible hors ligne, NF10), Slack en surcouche de démonstration.

### R6 — La « confiance 87 % » n'est pas une connaissance

Un modèle qui affiche un chiffre de confiance ne « sait » pas. Les documents le pressentent (« les propositions sont des hypothèses ») sans le graver dans le design.

**Recommandation** : calculer la confiance comme **score heuristique déterministe** — convergence des signaux (nombre d'erreurs corrélées, runbook retrouvé par similarité, cohérence healthcheck) — plutôt qu'une sortie brute du LLM. Documenter la formule.

### R7 — MCP : pertinent, à condition de l'assumer

Objection prévisible : « pourquoi MCP plutôt que du function-calling simple ? ». La réponse existe (O2 : interopérabilité, serveur MCP interne consommable par Claude, Cursor, etc.).

**Recommandation** : l'écrire noir sur blanc dans le README architectural, sinon le choix passera pour un buzzword.

---

## 4. Recommandations classées

### Immédiat (avant toute ligne de code)
1. **ADR-001 : trancher la stack** — confirmer Node.js ou réviser la décision, statuer sur `ai-agent/`.
2. Poser la structure de dépôt cible (monorepo `apps/agent-core` + `apps/admin` conformément à S10).

### Court terme (P1–P2)
3. P1 socle : `ToolRegistry` + Zod + table `tool_calls` — tout s'y accroche.
4. **`demo-app` cassable** dès P2, avant de brancher Slack.
5. **Spike sandbox** (demi-journée) pour dérisquer P4.

### À surveiller en continu
6. Discipline des critères de sortie J1–J4 : ils sont bien écrits — ne pas les contourner sous pression de démo.
7. Budget par run et routing de modèles (P05) dès les premiers runs réels.

---

## 5. Les questions ouvertes

1. Le scaffold Laravel `ai-agent/` est-il un vestige ou une hésitation ? *(seul Arthur peut répondre)*
2. Quel fournisseur de modèle pour les démos — et quel coût cible par run ? Le cadrage fixe le plafond mais pas la valeur.
3. La `demo-app` : TypeScript aussi, ou n'importe quelle stack ? (Recommendation : même stack, monorepo, pour ne pas multiplier les contextes.)

---

*Fin du document — OpsAgent, revue critique, 11 décembre 2026.*
