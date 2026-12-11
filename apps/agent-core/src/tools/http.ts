import type { ToolContext, ToolOutput } from '@opsagent/tools';

/**
 * Les handlers d'outils ne parlent jamais HTTP directement : ils passent par ici.
 * Le timeout vient du registre (signal) — un endpoint lent devient un échec nommé.
 */

const ok = (data: unknown): ToolOutput => ({ ok: true, data });

export async function getJson(url: string, ctx: ToolContext): Promise<ToolOutput> {
  const res = await fetch(url, { signal: ctx.signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
  return ok(await res.json());
}

export async function postJson(url: string, body: unknown, ctx: ToolContext): Promise<ToolOutput> {
  const res = await fetch(url, {
    method: 'POST',
    signal: ctx.signal,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
  return ok(await res.json());
}
