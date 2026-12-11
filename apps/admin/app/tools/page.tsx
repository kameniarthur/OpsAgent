'use client';

import { API_URL, ToolSummary } from '@/lib/api';
import { PermissionBadge } from '@/lib/badges';
import { usePolling } from '@/lib/use-polling';

interface ToolsResponse {
  tools: ToolSummary[];
}

export default function ToolsPage() {
  const { data, error } = usePolling<ToolsResponse>(`${API_URL}/tools`, 10000);

  return (
    <section>
      <h1 className="mb-1 text-xl font-semibold text-[#14213a]">Outils MCP</h1>
      <p className="mb-5 text-sm text-slate-500">
        Ce que l'agent sait faire — chaque outil a un nom, un schéma, une permission et un timeout.
        Les écritures passent par le centre d'approbation, sans exception.
      </p>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          Agent injoignable ({error})
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {data?.tools.map((tool) => (
          <div key={tool.name} className="rounded border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <span className="font-mono font-semibold text-[#14213a]">{tool.name}</span>
              <PermissionBadge permission={tool.permission} />
              <span className="ml-auto text-xs tabular-nums text-slate-400">timeout {tool.timeoutMs} ms</span>
            </div>
            <p className="mt-2 text-sm text-slate-600">{tool.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
