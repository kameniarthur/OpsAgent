export function PermissionBadge({ permission }: { permission: 'read' | 'write' | 'validate' }) {
  const cls =
    permission === 'write'
      ? 'border-ops-err/50 text-ops-err'
      : permission === 'validate'
        ? 'border-ops-accent/50 text-ops-accent'
        : 'border-ops-ok/40 text-ops-ok';
  const label = permission === 'write' ? 'Écriture' : permission === 'validate' ? 'Validation' : 'Lecture';
  return (
    <span
      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${cls}`}
    >
      {label}
    </span>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pending: 'border-ops-warn/50 text-ops-warn',
  approved: 'border-ops-accent/50 text-ops-accent',
  executed: 'border-ops-ok/50 text-ops-ok',
  completed: 'border-ops-ok/50 text-ops-ok',
  running: 'border-ops-accent/50 text-ops-accent',
  rejected: 'border-ops-border text-ops-muted',
  expired: 'border-ops-border text-ops-muted',
  failed: 'border-ops-err/50 text-ops-err',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLE[status] ?? 'border-ops-border text-ops-muted';
  return (
    <span
      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${cls}`}
    >
      {status}
    </span>
  );
}

/** Réussite/échec d'un appel tracé — jamais la couleur seule : le glyphe est doublé d'un libellé. */
export function OkGlyph({ ok }: { ok: boolean }) {
  return (
    <span className={`font-mono font-bold ${ok ? 'text-ops-ok' : 'text-ops-err'}`} aria-hidden="true">
      {ok ? '✓' : '✗'}
    </span>
  );
}

/** Le niveau remplace le « 87 % » décoratif (correction v1.1 n°5) — jamais un chiffre inventé. */
export function ConfidenceBadge({ level }: { level: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    high: { label: 'confiance élevée', cls: 'border-ops-ok/50 text-ops-ok' },
    medium: { label: 'confiance moyenne', cls: 'border-ops-warn/50 text-ops-warn' },
    low: { label: 'confiance faible', cls: 'border-ops-err/50 text-ops-err' },
  };
  const entry = map[level] ?? { label: `confiance ${level}`, cls: 'border-ops-border text-ops-muted' };
  return (
    <span
      className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${entry.cls}`}
    >
      {entry.label}
    </span>
  );
}
