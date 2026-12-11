export function PermissionBadge({ permission }: { permission: 'read' | 'write' }) {
  const cls =
    permission === 'write'
      ? 'bg-red-100 text-red-800 border-red-200'
      : 'bg-green-100 text-green-800 border-green-200';
  const label = permission === 'write' ? 'ÉCRITURE' : 'LECTURE';
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {label}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: 'bg-amber-100 text-amber-800 border-amber-200',
    approved: 'bg-blue-100 text-blue-800 border-blue-200',
    executed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rejected: 'bg-slate-200 text-slate-700 border-slate-300',
    expired: 'bg-slate-100 text-slate-500 border-slate-200',
    completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    running: 'bg-blue-100 text-blue-800 border-blue-200',
    failed: 'bg-red-100 text-red-800 border-red-200',
  };
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${map[status] ?? 'bg-slate-100 text-slate-600 border-slate-200'}`}>
      {status}
    </span>
  );
}

export function OkBadge({ ok }: { ok: boolean }) {
  return (
    <span className={`inline-block w-5 text-center font-bold ${ok ? 'text-emerald-600' : 'text-red-600'}`}>
      {ok ? '✓' : '✗'}
    </span>
  );
}
