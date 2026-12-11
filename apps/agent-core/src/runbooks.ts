/**
 * Mémoire des runbooks — INC-05.
 *
 * P2 : score par mots-clés (interim honnête, documenté).
 * P3 : la même interface passe sur PostgreSQL + pgvector (recherche par similarité,
 * table `memories` de docs/db/schema.sql) — le contrat de l'outil ne change pas.
 *
 * Invariant : zéro invention. Une requête hors-sujet retourne une liste vide,
 * pas un runbook approximatif.
 */

export interface Runbook {
  id: string;
  title: string;
  symptoms: string[];
  procedure: string[];
}

export interface RunbookHit extends Runbook {
  score: number;
}

export const RUNBOOKS: readonly Runbook[] = [
  {
    id: 'R1',
    title: 'Redémarrage worker post-déploiement',
    symptoms: [
      'worker',
      'indisponible',
      'econnrefused',
      'deploy',
      'deploiement',
      'redemarrage',
      'restart',
      'dead',
      'queue',
      'jobs',
    ],
    procedure: [
      "1. Constater : erreurs ECONNREFUSED côté worker, file failed qui grimpe.",
      "2. Vérifier /up : l'app répond, seul le worker est touché.",
      "3. Avec approbation humaine : restart_worker (outil d'écriture).",
      '4. Vérifier : workers actifs, file failed stabilisée.',
    ],
  },
  {
    id: 'R2',
    title: 'Purge du cache applicatif',
    symptoms: ['cache', 'stale', 'corrompu', 'reponses', 'lentes', 'latence', 'purge'],
    procedure: [
      '1. Constater : latences anormales sur les endpoints en cache.',
      "2. Avec approbation humaine : clear_cache (écriture, non destructif pour les données).",
      '3. Vérifier la latence après purge.',
    ],
  },
  {
    id: 'R3',
    title: 'Vérification santé après incident réseau',
    symptoms: ['sante', 'health', 'reseau', 'network', 'timeout', '503', '502'],
    procedure: [
      "1. check_health sur /up et les sondes.",
      "2. Croiser avec read_logs sur la fenêtre de l'incident.",
      '3. Documenter dans le post-mortem.',
    ],
  },
];

export function searchRunbooks(query: string, limit = 3): RunbookHit[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/u)
    .filter((w) => w.length > 2);
  if (words.length === 0) return [];

  // Correspondance par token EXACT — jamais par sous-chaîne :
  // « est » ne doit pas matcher « restart ».
  return RUNBOOKS.map((rb) => {
    const tokens = new Set([
      ...rb.symptoms,
      ...rb.title.toLowerCase().split(/[^a-z0-9à-ÿ]+/u),
    ]);
    let score = 0;
    for (const word of words) {
      if (tokens.has(word)) score += 1;
    }
    return { ...rb, score };
  })
    .filter((rb) => rb.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
