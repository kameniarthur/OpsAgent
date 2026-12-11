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
  const [message, setMessage] = useState<string | null>(null);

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
        setMessage(`Refus : ${body.reason ?? 'décision déjà prise'} — l'état a été relu.`);
      } else {
        setMessage(`${id} → ${body.approval?.status ?? (action === 'approve' ? 'exécuté' : 'rejeté')}`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  return (
    <section>
      <h1 className="mb-1 text-xl font-semibold text-[#14213a]">Centre d'approbation</h1>
      <p className="mb-5 text-sm text-slate-500">
        Rien n'est exécuté sans ton accord. Les preuves sont à côté du bouton — lis-les.
      </p>

      <div className="mb-4 flex items-center gap-3 rounded border border-slate-200 bg-white px-4 py-3 text-sm">
        <label htmlFor="approver" className="text-slate-600">
          Décideur
        </label>
        <input
          id="approver"
          value={approver}
          onChange={(e) => setApprover(e.target.value)}
          className="w-40 rounded border border-slate-300 px-2 py-1 font-mono text-sm"
        />
        <span className="text-xs text-slate-400">
          Chaque décision est horodatée et journalisée à ton nom (audit).
        </span>
      </div>

      {message && <div className="mb-4 rounded border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">{message}</div>}
      {error && <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">Agent injoignable ({error})</div>}

      {data && data.approvals.length === 0 && (
        <div className="rounded border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          Aucune action en attente. L'agent propose, tu décides.
        </div>
      )}

      <div className="space-y-4">
        {data?.approvals.map((approval) => (
          <div key={approval.id} className="rounded border border-amber-300 bg-white shadow-sm">
            <div className="border-b border-amber-100 bg-amber-50 px-4 py-2">
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-semibold text-amber-900">{approval.id}</span>
                <span className="font-mono font-semibold">{approval.tool}</span>
                <PermissionBadge permission="write" />
                <span className="ml-auto text-xs text-slate-500">
                  run{' '}
                  <Link href={`/runs/${approval.runId}`} className="font-mono text-[#4f8cd6]">
                    {approval.runId}
                  </Link>
                </span>
              </div>
            </div>

            <div className="px-4 py-3">
              {/* LES PREUVES — à côté du bouton, pas cachées dans un détail */}
              <p className="text-sm font-medium text-slate-800">{approval.rationale}</p>
              <pre className="mt-2 overflow-x-auto rounded bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {JSON.stringify(approval.input, null, 2)}
              </pre>
              <div className="mt-2 flex items-center gap-4 text-xs text-slate-400">
                <span>demandée {heure(approval.requestedAt)}</span>
                <span>expire {heure(approval.expiresAt)}</span>
              </div>

              <div className="mt-4 flex gap-3">
                <button
                  disabled={busy !== null}
                  onClick={() => decide(approval.id, 'approve')}
                  className="rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busy === `${approval.id}approve` ? 'Exécution…' : 'Approuver'}
                </button>
                <button
                  disabled={busy !== null}
                  onClick={() => decide(approval.id, 'reject')}
                  className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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
