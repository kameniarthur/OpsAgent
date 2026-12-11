import type { Server } from 'node:http';

/**
 * Typage minimal de la demo-app pour consommation depuis agent-core.
 * L'implémentation est `index.mjs` (zéro dépendance, JS pur) — ce contrat
 * est la seule chose que le runtime d'agent doit connaître.
 */
export function createDemoServer(): Server;
