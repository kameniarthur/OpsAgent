import type { Diagnostician, DiagnosticInput, IncidentSummary } from './diagnosis.js';

/**
 * Le MODE_FIGÉ de démo (mitigation P06 du cadrage : scénarios figés, reproductibles).
 * `MODEL_PROVIDER=fake` : le cycle INC-1042 se déroule hors ligne, à l'identique,
 * pour la démo comme pour les futurs scénarios gold.
 *
 * Règle absolue : rien n'est concocté. Chaque preuve vient des signaux reçus,
 * chaque action correspond à un état constaté. C'est un modèle en carton,
 * mais un modèle HONNÊTE.
 */
export class FakeDiagnostician implements Diagnostician {
  async diagnose(input: DiagnosticInput): Promise<IncidentSummary> {
    const logs = asRecord(input.signals.logs.data);
    const health = asRecord(input.signals.health.data);
    const queue = asRecord(input.signals.queue.data);

    const lines = Array.isArray(logs?.['lines']) ? (logs['lines'] as Array<Record<string, unknown>>) : [];
    const errorLines = lines.filter((l) => l['level'] === 'error');
    const firstError = errorLines[0]?.['message'];

    const worker =
      typeof health?.['worker'] === 'string'
        ? health['worker']
        : typeof queue?.['worker'] === 'string'
          ? queue['worker']
          : 'inconnu';
    const queueStats = asRecord(queue?.['queue']);
    const failed = typeof queueStats?.['failed'] === 'number' ? queueStats['failed'] : undefined;

    // Signaux dégradés (INC-12) : le dire, et ne rien proposer d'audacieux.
    if (!input.signals.logs.ok || !input.signals.health.ok || !input.signals.queue.ok) {
      return {
        causeProbable: "données insuffisantes — un ou plusieurs signaux n'ont pas répondu",
        confidenceLevel: 'low',
        evidences: ['signaux indisponibles : un diagnostic honnête attend des données complètes'],
        impact: 'indéterminé',
        actions: [
          {
            label: 'Relancer les sondes',
            tool: 'check_health',
            input: { service: input.service },
            risk: 'none',
            rationale: 'revenir à des signaux exploitables avant toute proposition',
          },
        ],
      };
    }

    const evidences: string[] = [];
    if (errorLines.length > 0 && typeof firstError === 'string') {
      evidences.push(`${errorLines.length} erreurs identiques : ${firstError}`);
    }
    if (failed !== undefined) evidences.push(`failed=${failed}`);
    evidences.push(`worker=${worker}`);

    if (worker === 'dead') {
      return {
        causeProbable: 'worker indisponible — les jobs échouent en masse',
        confidenceLevel: 'high',
        evidences,
        impact: `jobs en échec (${failed ?? '?'}), traitement suspendu`,
        actions: [
          {
            label: 'Redémarrer le worker',
            tool: 'restart_worker',
            input: { service: input.service },
            risk: 'medium',
            rationale: `runbook R1 — ${errorLines.length} erreurs constatées, worker=dead, failed=${failed ?? '?'}`,
          },
          {
            label: 'Purger le cache',
            tool: 'clear_cache',
            input: { service: input.service },
            risk: 'low',
            rationale: "éliminer les entrées stale après l'incident",
          },
          {
            label: 'Inspecter la file',
            tool: 'inspect_queue',
            input: { service: input.service },
            risk: 'none',
            rationale: 'vérifier la reprise des workers après correction',
          },
        ],
      };
    }

    return {
      causeProbable: 'aucune anomalie détectée — signaux sains',
      confidenceLevel: 'high',
      evidences,
      impact: 'aucun',
      actions: [
        {
          label: 'Vérifier la santé',
          tool: 'check_health',
          input: { service: input.service },
          risk: 'none',
          rationale: 'contrôle de routine',
        },
      ],
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
