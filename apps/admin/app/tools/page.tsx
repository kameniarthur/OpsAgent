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
          <ToolGroup
            label="Lectures — libres et tracées"
            dotClass="bg-ops-ok"
            textClass="text-ops-ok"
            tools={tools.filter((t) => t.permission === 'read')}
          />
          <ToolGroup
            label="Validation — sandbox isolé, libre et tracé"
            dotClass="bg-ops-accent"
            textClass="text-ops-accent"
            tools={tools.filter((t) => t.permission === 'validate')}
          />
          <ToolGroup
            label="Écritures — approbation humaine requise"
            dotClass="bg-ops-err"
            textClass="text-ops-err"
            tools={tools.filter((t) => t.permission === 'write')}
          />
        </div>
      )}
    </section>
  );
}

function ToolGroup({
  label,
  dotClass,
  textClass,
  tools,
}: {
  label: string;
  dotClass: string;
  textClass: string;
  tools: ToolSummary[];
}) {
  if (tools.length === 0) return null;
  return (
    <div>
      <div className={`mb-2 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider ${textClass}`}>
        <span className={`inline-block h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
        {label}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {tools.map((tool) => (
          <ToolCard key={tool.name} tool={tool} />
        ))}
      </div>
    </div>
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
