'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { API_URL, AuditEvent, CONFIDENCE_FR, RunRecord, TraceEntry, heure } from '@/lib/api';
import { OkBadge, PermissionBadge, StatusBadge } from '@/lib/badges';

interface RunDetailResponse {
  run: RunRecord;
  trace: TraceEntry[];
  audit: AuditEvent[];
}

export default function RunDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const [data, setData] = useState<RunDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/runs/${id}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as RunDetailResponse);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);

  useEffect(() => {
    void load();
    const interval = setInterval(() => void load(), 2500);
    return () => clearInterval(interval);
  }, [load]);

  if (error) {
    return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Run injoignable : {error}</div>;
  }
  if (!data) {
    return <div className="text-sm text-slate-500">Chargement du run…</div>;
  }

  const { run, trace, audit } = data;
  const result = run.result;

  return (
    <section className="space-y-6">
      <div>
        <h1 className="font-mono text-xl font-semibold text-[#14213a]">{run.id}</h1>
        <div className="mt-1 flex items-center gap-3 text-sm text-slate-500">
          <StatusBadge status={run.status} />
          <span>type {run.type}</span>
          <span>déclenché {heure(run.startedAt)}</span>
        </div>
      </div>

      {result?.summary && (
        <div className="rounded border border-blue-200 bg-blue-50 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-900">
            Résumé d'incident — confiance {CONFIDENCE_FR[result.summary.confidenceLevel] ?? result.summary.confidenceLevel}
          </div>
          <p className="text-base font-medium text-[#14213a]">{result.summary.causeProbable}</p>
          <p className="mt-1 text-sm text-slate-600">Impact : {result.summary.impact}</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {result.summary.evidences.map((evidence, i) => (
              <li key={i}>{evidence}</li>
            ))}
          </ul>
          {result.note && <p className="mt-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">{result.note}</p>}
        </div>
      )}

      {result && result.actions.suggestions.length > 0 && (
        <div className="rounded border border-slate-200 bg-white p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Suggestions (lectures libres)
          </div>
          <ul className="space-y-1 text-sm">
            {result.actions.suggestions.map((s, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="font-mono text-[#4f8cd6]">{s.tool}</span>
                <span className="text-slate-500">— {s.rationale}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Trace — chaque appel d'outil, lectures comprises
        </div>
        <ul className="divide-y divide-slate-100">
          {trace.map((entry, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-2 text-sm">
              <OkBadge ok={entry.ok} />
              <span className="font-mono font-semibold">{entry.tool}</span>
              <PermissionBadge permission={entry.permission} />
              {!entry.ok && entry.errorKind && (
                <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">{entry.errorKind}</span>
              )}
              <span className="ml-auto tabular-nums text-xs text-slate-400">
                {heure(entry.startedAt)} · {entry.durationMs} ms
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Audit — le journal des décisions
        </div>
        <ul className="divide-y divide-slate-100">
          {audit.map((event, i) => (
            <li key={i} className="px-4 py-2 text-sm">
              <span className="font-mono text-xs text-slate-400">{heure(event.at)}</span>{' '}
              <span className="font-semibold">{event.actor}</span>{' '}
              <span className="text-slate-600">{event.event}</span>
              {event.detail && <span className="block text-xs text-slate-400">{event.detail}</span>}
            </li>
          ))}
          {audit.length === 0 && <li className="px-4 py-2 text-sm text-slate-400">Aucun événement.</li>}
        </ul>
      </div>
    </section>
  );
}
