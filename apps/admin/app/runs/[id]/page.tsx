'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { API_URL, AuditEvent, CONFIDENCE_FR, RunRecord, TraceEntry, heure } from '@/lib/api';
import { ConfidenceBadge, OkGlyph, PermissionBadge, StatusBadge } from '@/lib/badges';

interface RunDetailResponse {
  run: RunRecord;
  trace: TraceEntry[];
  audit: AuditEvent[];
}

/**
 * Détail du run — la chronologie d'incident (must-have règle 166) :
 * résumé à preuves, timeline des appels tracés, journal des décisions.
 */

const EVENT_COLOR: Record<string, string> = {
  'approval.requested': 'text-ops-warn',
  'approval.approved': 'text-ops-accent',
  'approval.rejected': 'text-ops-muted',
  'approval.expired': 'text-ops-muted',
  'action.executed': 'text-ops-ok',
};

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
    return (
      <div role="alert" className="rounded border border-ops-err/50 bg-ops-err/10 px-4 py-3 text-sm text-ops-err">
        Run injoignable : {error}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4" aria-hidden="true">
        <div className="h-7 w-40 animate-pulse rounded bg-ops-surface2" />
        <div className="h-24 animate-pulse rounded border border-ops-border bg-ops-surface" />
        <div className="h-40 animate-pulse rounded border border-ops-border bg-ops-surface" />
      </div>
    );
  }

  const { run, trace, audit } = data;
  const result = run.result as
    | {
        summary?: { causeProbable: string; confidenceLevel: string; evidences: string[]; impact: string };
        note?: string;
        actions: {
          suggestions: Array<{ label: string; tool: string; rationale: string }>;
          approvals: Array<{ id: string; tool: string; status: string; rationale: string }>;
        };
      }
    | undefined;
  const summary = result?.summary;

  return (
    <section className="space-y-6" aria-live="polite">
      <div>
        <h1 className="font-mono text-xl font-bold">{run.id}</h1>
        <div className="mt-1 flex items-center gap-3 text-sm text-ops-muted">
          <StatusBadge status={run.status} />
          <span>type {run.type}</span>
          <span className="font-mono text-xs tabular-nums">déclenché {heure(run.startedAt)}</span>
        </div>
      </div>

      {summary && (
        <div className="rounded border border-ops-border border-l-2 border-l-ops-accent bg-ops-surface p-4">
          <div className="mb-2 flex items-center gap-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
              Résumé d'incident
            </span>
            <ConfidenceBadge level={summary.confidenceLevel} />
            <span className="font-mono text-[11px] text-ops-muted">{CONFIDENCE_FR[summary.confidenceLevel]}</span>
          </div>
          <p className="text-base font-semibold">{summary.causeProbable}</p>
          <p className="mt-1 text-sm text-ops-muted">Impact : {summary.impact}</p>
          <ul className="mt-3 space-y-1 pl-4 text-sm">
            {summary.evidences.map((evidence, i) => (
              <li key={i} className="list-outside list-disc">
                <span className="font-mono text-xs">{evidence}</span>
              </li>
            ))}
          </ul>
          {result?.note && (
            <p className="mt-3 rounded border border-ops-warn/40 bg-ops-warn/10 px-3 py-2 text-sm text-ops-warn">
              {result.note}
            </p>
          )}
        </div>
      )}

      {result && result.actions.suggestions.length > 0 && (
        <div className="rounded border border-ops-border bg-ops-surface p-4">
          <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
            Suggestions — lectures libres
          </div>
          <ul className="space-y-1 text-sm">
            {result.actions.suggestions.map((s, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-ops-accent">{s.tool}</span>
                <span className="text-ops-muted">— {s.rationale}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded border border-ops-border bg-ops-surface">
        <div className="border-b border-ops-border px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
          Trace — chaque appel d'outil, lectures comprises
        </div>
        <ol className="ml-5 border-l border-ops-border">
          {trace.map((entry, i) => (
            <li key={i} className="relative py-2 pl-5">
              <span
                aria-hidden="true"
                className={`absolute -left-[4.5px] top-[13px] h-2 w-2 rounded-full ${
                  entry.permission === 'write' ? 'bg-ops-err' : entry.ok ? 'bg-ops-ok' : 'bg-ops-err'
                }`}
              />
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <OkGlyph ok={entry.ok} />
                <span className="sr-only">{entry.ok ? 'appel réussi' : 'appel en échec'}</span>
                <span className="font-mono font-semibold">{entry.tool}</span>
                <PermissionBadge permission={entry.permission} />
                {!entry.ok && entry.errorKind && (
                  <span className="rounded border border-ops-err/50 px-1.5 py-0.5 font-mono text-xs text-ops-err">
                    {entry.errorKind}
                  </span>
                )}
                <span className="ml-auto font-mono text-xs tabular-nums text-ops-muted">
                  {heure(entry.startedAt)} · {entry.durationMs} ms
                </span>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="rounded border border-ops-border bg-ops-surface">
        <div className="border-b border-ops-border px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-muted">
          Audit — le journal des décisions
        </div>
        <ul className="divide-y divide-ops-border/50">
          {audit.map((event, i) => (
            <li key={i} className="px-4 py-2 font-mono text-xs">
              <span className="tabular-nums text-ops-muted">{heure(event.at)}</span>{' '}
              <span className={EVENT_COLOR[event.event] ?? 'text-ops-text'}>{event.event}</span>{' '}
              <span className="text-ops-muted">par {event.actor}</span>
              {event.detail && <span className="block text-ops-muted">{event.detail}</span>}
            </li>
          ))}
          {audit.length === 0 && <li className="px-4 py-2 text-sm text-ops-muted">Aucun événement.</li>}
        </ul>
      </div>

      {result?.actions.approvals && result.actions.approvals.length > 0 && (
        <p className="text-sm text-ops-muted">
          Actions de ce run :{' '}
          {result.actions.approvals.map((a) => (
            <Link key={a.id} href="/approvals" className="cursor-pointer font-mono text-ops-accent hover:underline">
              {a.tool}
            </Link>
          ))}{' '}
          — décisions dans le{' '}
          <Link href="/approvals" className="cursor-pointer text-ops-accent hover:underline">
            centre d'approbation
          </Link>
          .
        </p>
      )}
    </section>
  );
}
