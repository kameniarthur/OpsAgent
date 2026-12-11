'use client';

import { API_URL, ToolSummary } from '@/lib/api';
import { PermissionBadge } from '@/lib/badges';
import { usePolling } from '@/lib/use-polling';

interface ToolsResponse {
  tools: ToolSummary[];
}

/**
 * Catalogue d'outils — la « status matrix » du registre MCP (règle 166) :
 * ce que l'agent sait faire, avec permissions et timeouts, sans exception.
 */

export default function ToolsPage() {
  const { data, error } = usePolling<ToolsResponse>(`${API_URL}/tools`, 10000);
  const tools = data?.tools ?? [];
  const reads = tools.filter((t) => t.permission === 'read');
  const writes = tools.filter((t) => t.permission === 'write');

  return (
    <section>
      <h1 className="font-mono text-xl font-bold">Outils MCP</h1>
      <p className="mb-5 mt-1 text-sm text-ops-muted">
        Ce que l'agent sait faire — chaque outil a un nom, un schéma, une permission et un timeout. Les écritures
        passent par le centre d'approbation, sans exception.
      </p>

      {error && (
        <div role="alert" className="mb-4 rounded border border-ops-err/50 bg-ops-err/10 px-4 py-2 text-sm text-ops-err">
          Agent injoignable ({error})
        </div>
      )}

      {!data && !error && (
        <div className="grid animate-pulse gap-4 md:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded border border-ops-border bg-ops-surface" />
          ))}
        </div>
      )}

      {data && (
        <div className="space-y-6" aria-live="polite">
          <div>
            <div className="mb-2 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-ok">
              <span className="inline-block h-2 w-2 rounded-full bg-ops-ok" aria-hidden="true" />
              Lectures — libres et tracées
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {reads.map((tool) => (
                <ToolCard key={tool.name} tool={tool} />
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-ops-err">
              <span className="inline-block h-2 w-2 rounded-full bg-ops-err" aria-hidden="true" />
              Écritures — approbation humaine requise
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {writes.map((tool) => (
                <ToolCard key={tool.name} tool={tool} />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ToolCard({ tool }: { tool: ToolSummary }) {
  return (
    <div className="rounded border border-ops-border bg-ops-surface p-4 transition-colors duration-150 hover:bg-ops-surface2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono font-semibold">{tool.name}</span>
        <PermissionBadge permission={tool.permission} />
        <span className="ml-auto font-mono text-xs tabular-nums text-ops-muted">timeout {tool.timeoutMs} ms</span>
      </div>
      <p className="mt-2 text-sm text-ops-muted">{tool.description}</p>
    </div>
  );
}
