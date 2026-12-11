'use client';

import Link from 'next/link';
import { API_URL, RunRecord, heure } from '@/lib/api';
import { StatusBadge } from '@/lib/badges';
import { usePolling } from '@/lib/use-polling';

interface RunsResponse {
  runs: RunRecord[];
}

export default function RunsPage() {
  const { data, error } = usePolling<RunsResponse>(`${API_URL}/runs`, 2500);

  return (
    <section>
      <h1 className="mb-1 text-xl font-semibold text-[#14213a]">Runs</h1>
      <p className="mb-5 text-sm text-slate-500">
        Chaque exécution de l'agent, du déclencheur au statut final. Clique pour relire le déroulé.
      </p>

      {error && (
        <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          Agent injoignable ({error}) — démarre-le : <code className="rounded bg-red-100 px-1">pnpm dev:core</code>
        </div>
      )}

      {data && data.runs.length === 0 && (
        <div className="rounded border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          Aucun run. Déclenche un incident :
          <code className="ml-1 rounded bg-slate-100 px-1">
            POST /runs/incident {'{"service":"billing-api"}'}
          </code>
        </div>
      )}

      {data && data.runs.length > 0 && (
        <table className="w-full overflow-hidden rounded border border-slate-200 bg-white text-sm">
          <thead>
            <tr className="bg-[#14213a] text-left text-xs uppercase tracking-wide text-slate-200">
              <th className="px-4 py-2">Run</th>
              <th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Statut</th>
              <th className="px-4 py-2">Déclenché</th>
              <th className="px-4 py-2">Terminé</th>
            </tr>
          </thead>
          <tbody>
            {data.runs.map((run) => (
              <tr key={run.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-4 py-2 font-mono font-semibold text-[#4f8cd6]">
                  <Link href={`/runs/${run.id}`}>{run.id}</Link>
                </td>
                <td className="px-4 py-2">{run.type}</td>
                <td className="px-4 py-2">
                  <StatusBadge status={run.status} />
                </td>
                <td className="px-4 py-2 tabular-nums text-slate-500">{heure(run.startedAt)}</td>
                <td className="px-4 py-2 tabular-nums text-slate-500">{heure(run.endedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
