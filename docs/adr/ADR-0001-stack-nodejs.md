# ADR-0001 — Le runtime est Node.js + TypeScript

- **Date** : 11 décembre 2026
- **Statut** : accepté
- **Contexte** : cadrage v1.0 §2 + annexe A · revue critique du 11/12/2026 (risque R1) · un scaffold Laravel `ai-agent/` existait sur le disque, sans aucune ligne de code métier.

## Décision

Le runtime d'OpsAgent est **Node.js LTS + TypeScript strict** — Fastify 5, Vercel AI SDK 5, `@modelcontextprotocol/sdk` 1.x, Zod 4, BullMQ, PostgreSQL + pgvector. Le scaffold Laravel est archivé sans perte : il ne contenait aucun travail métier.

## Justification — trois raisons factuelles, pas stylistiques

1. Les deux dépendances porteuses du projet — le SDK MCP (contrat d'outils, objectif O2) et Vercel AI SDK (streaming, structured output) — sont maintenues en TypeScript, officiellement.
2. La boucle d'agent (streaming permanent + `Promise.allSettled` sur les outils + timeouts) épouse le modèle d'exécution de Node. En PHP-FPM, chaque appel d'outil serait un contournement du runtime.
3. Zod devient la source de vérité unique : un schéma valide l'entrée MCP, produit le type TypeScript et ressert dans l'UI. Un langage, trois consommateurs.

## Conséquences

- Sur poste Windows, le développement passe dans **WSL2** dès la P2 (sandbox Docker, compose).
- Laravel reste pertinent ailleurs et reste **interopérable avec OpsAgent via MCP** : une application Laravel (JoYceLife, par exemple) peut consommer les outils exposés sans changer le protocole.
- La liste des modèles autorisés est versionnée dans `config/models.ts` (gouvernance §12.3 du cadrage).
