'use client';

import Link from 'next/link';
import { useState } from 'react';
import { API_URL, ApprovalRecord, heure } from '@/lib/api';
import { PermissionBadge } from '@/lib/badges';
import { usePolling } from '@/lib/use-polling';

interface ApprovalsResponse {
  approvals: ApprovalRecord[];
}

/**
 * Le centre d'approbation — l'écran le plus important du dashboard.
 * Règle v1.1 : les PREUVES sont affichées À CÔTÉ du bouton.
 * Un humain fatigué clique sans lire ; ici, le motif et les preuves
 * sont la première chose qu'il voit.
 */
export default function ApprovalsPage() {
  const { data, error, refresh } = usePolling<ApprovalsResponse>(`${API_URL}/approvals?status=pending`, 2500);
  const [approver, setApprover] = useState('arthur');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  async function decide(id: string, action: 'approve' | 'reject') {
    setBusy(id + action);
    setMessage(null);
    try {
      const res = await fetch(`${API_URL}/approvals/${id}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ approvedBy: approver }),
      });
      const body = (await res.json()) as { ok?: boolean; reason?: string; approval?: { status?: string } };
      if (res.status === 409) {
        setMessage({ text: `Refus : ${body.reason ?? 'décision déjà prise'} — l'état a été relu.`, kind: 'err' });
      } else {
        setMessage({
          text: `${id} → ${body.approval?.status ?? (action === 'approve' ? 'exécuté' : 'rejeté')}`,
          kind: 'ok',
        });
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : String(err), kind: 'err' });
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  return (
    <section>
      <h1 className="font-mono text-xl font-bold">Centre d'approbation</h1>
      <p className="mb-5 mt-1 text-sm text-ops-muted">
        Rien n'est exécuté sans ton accord. Les preuves sont à côté du bouton — lis-les.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded border border-ops-border bg-ops-surface px-4 py-3 text-sm">
        <label htmlFor="approver" className="text-ops-muted">
          Décideur
        </label>
        <input
          id="approver"
          value={approver}
          onChange={(e) => setApprover(e.target.value)}
          className="w-40 cursor-text rounded border border-ops-border bg-ops-bg px-2 py-1 font-mono text-sm text-ops-text placeholder:text-ops-muted"
        />
        <span className="text-xs text-ops-muted">
          Chaque décision est horodatée et journalisée à ton nom (audit).
        </span>
      </div>

      {message && (
        <div
          role="status"
          className={`mb-4 rounded border px-4 py-2 text-sm ${
            message.kind === 'ok'
              ? 'border-ops-ok/50 bg-ops-ok/10 text-ops-ok'
              : 'border-ops-err/50 bg-ops-err/10 text-ops-err'
          }`}
        >
          {message.text}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 rounded border border-ops-err/50 bg-ops-err/10 px-4 py-2 text-sm text-ops-err">
          Agent injoignable ({error})
        </div>
      )}

      {data && data.approvals.length === 0 && (
        <div className="rounded border border-dashed border-ops-border bg-ops-surface px-4 py-10 text-center text-sm text-ops-muted">
          Aucune action en attente. L'agent propose, tu décides.
        </div>
      )}

      <div aria-live="polite" className="space-y-4">
        {data?.approvals.map((approval) => (
          <div key={approval.id} className="rounded border border-ops-warn/40 bg-ops-surface shadow-none">
            <div className="flex flex-wrap items-center gap-3 border-b border-ops-border/50 bg-ops-surface2 px-4 py-2">
              <span className="flex items-center gap-1.5 font-mono text-sm font-semibold text-ops-warn">
                <span className="ops-pulse inline-block h-2 w-2 rounded-full bg-ops-warn" aria-hidden="true" />
                {approval.id}
              </span>
              <span className="font-mono font-semibold">{approval.tool}</span>
              <PermissionBadge permission="write" />
              <span className="ml-auto font-mono text-xs text-ops-muted">
                run{' '}
                <Link href={`/runs/${approval.runId}`} className="cursor-pointer text-ops-accent hover:underline">
                  {approval.runId}
                </Link>
              </span>
            </div>

            <div className="px-4 py-3">
              {/* LES PREUVES — à côté du bouton, pas cachées dans un détail */}
              <p className="text-sm font-medium">{approval.rationale}</p>
              <pre className="mt-2 overflow-x-auto rounded border border-ops-border bg-ops-bg px-3 py-2 font-mono text-xs text-ops-muted">
                {JSON.stringify(approval.input, null, 2)}
              </pre>
              <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums text-ops-muted">
                <span>demandée {heure(approval.requestedAt)}</span>
                <span>expire {heure(approval.expiresAt)}</span>
              </div>

              <div className="mt-4 flex gap-3">
                <button
                  disabled={busy !== null}
                  onClick={() => decide(approval.id, 'approve')}
                  className="cursor-pointer rounded border border-ops-ok/50 bg-ops-ok/10 px-4 py-2 text-sm font-semibold text-ops-ok transition-colors duration-150 hover:bg-ops-ok/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === `${approval.id}approve` ? 'Exécution…' : 'Approuver'}
                </button>
                <button
                  disabled={busy !== null}
                  onClick={() => decide(approval.id, 'reject')}
                  className="cursor-pointer rounded border border-ops-border bg-transparent px-4 py-2 text-sm font-semibold text-ops-muted transition-colors duration-150 hover:border-ops-err/50 hover:text-ops-err disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Refuser
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
