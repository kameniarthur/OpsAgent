'use client';

import Link from 'next/link';
import { API_URL, RunRecord, heure } from '@/lib/api';
import { StatusBadge } from '@/lib/badges';
import { usePolling } from '@/lib/use-polling';

interface RunsResponse {
  runs: RunRecord[];
}

/**
 * Runs — Data-Dense (MASTER.md) : KPI en tête, table compacte, hover de ligne,
 * skeleton à hauteur stable (règle « content jumping »), région aria-live.
 */

function SkeletonRows() {
  return (
    <tbody aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <tr key={i} className="border-t border-ops-border/50">
          <td colSpan={5} className="px-4 py-2.5">
            <div className="h-4 w-full animate-pulse rounded bg-ops-surface2" />
          </td>
        </tr>
      ))}
    </tbody>
  );
}

export default function RunsPage() {
  const { data, error } = usePolling<RunsResponse>(`${API_URL}/runs`, 2500);

  const runs = data?.runs ?? [];
  const running = runs.filter((r) => r.status === 'running').length;
  const lastActivity = runs[0]?.endedAt ?? runs[0]?.startedAt;

  return (
    <section>
      <h1 className="font-mono text-xl font-bold">Runs</h1>
      <p className="mb-5 mt-1 text-sm text-ops-muted">
        Chaque exécution de l'agent, du déclencheur au statut final. Clique pour relire le déroulé.
      </p>

      <div className="mb-6 grid grid-cols-3 gap-3">
        <div className="rounded border border-ops-border bg-ops-surface px-4 py-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-ops-muted">Runs</div>
          <div className="font-mono text-2xl font-bold tabular-nums">{runs.length}</div>
        </div>
        <div className="rounded border border-ops-border bg-ops-surface px-4 py-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-ops-muted">En cours</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-ops-accent">{running}</div>
        </div>
        <div className="rounded border border-ops-border bg-ops-surface px-4 py-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-ops-muted">Dernière activité</div>
          <div className="font-mono text-2xl font-bold tabular-nums">
            {lastActivity ? heure(lastActivity) : '—'}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded border border-ops-err/50 bg-ops-err/10 px-4 py-2 text-sm text-ops-err"
        >
          Agent injoignable ({error}) — démarre-le : <code className="font-mono">pnpm dev:core</code>
        </div>
      )}

      {!data && !error && (
        <div className="overflow-hidden rounded border border-ops-border bg-ops-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-ops-surface2 text-left font-mono text-[11px] uppercase tracking-wider text-ops-muted">
                <th className="px-4 py-2">Run</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Statut</th>
                <th className="px-4 py-2">Déclenché</th>
                <th className="px-4 py-2">Terminé</th>
              </tr>
            </thead>
            <SkeletonRows />
          </table>
        </div>
      )}

      {data && runs.length === 0 && (
        <div className="rounded border border-dashed border-ops-border bg-ops-surface px-4 py-10 text-center text-sm text-ops-muted">
          Aucun run. Déclenche un incident :
          <code className="ml-1 rounded border border-ops-border bg-ops-bg px-1.5 py-0.5 font-mono text-xs text-ops-text">
            POST /runs/incident
          </code>
        </div>
      )}

      {data && runs.length > 0 && (
        <div aria-live="polite" className="overflow-hidden rounded border border-ops-border bg-ops-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-ops-surface2 text-left font-mono text-[11px] uppercase tracking-wider text-ops-muted">
                <th className="px-4 py-2">Run</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Statut</th>
                <th className="px-4 py-2">Déclenché</th>
                <th className="px-4 py-2">Terminé</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className="border-t border-ops-border/50 transition-colors duration-150 hover:bg-ops-surface2">
                  <td className="px-4 py-2 font-mono font-semibold">
                    <Link href={`/runs/${run.id}`} className="cursor-pointer text-ops-accent hover:underline">
                      {run.id}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{run.type}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={run.status} />
                  </td>
                  <td className="px-4 py-2 font-mono text-xs tabular-nums text-ops-muted">{heure(run.startedAt)}</td>
                  <td className="px-4 py-2 font-mono text-xs tabular-nums text-ops-muted">{heure(run.endedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
