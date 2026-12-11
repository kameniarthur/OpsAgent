import { ToolRegistry } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { InMemoryRunStore } from './store.js';
import { createDemoTools } from './tools/demo-tools.js';

export interface Runtime {
  registry: ToolRegistry;
  store: InMemoryRunStore;
  tools: Array<ToolDefinition<any>>;
}

/** Assemble le socle P1 : registre + outils de lecture + store des runs et traces. */
export function buildRuntime(demoAppUrl: string): Runtime {
  const tools = createDemoTools(demoAppUrl);
  const registry = new ToolRegistry();
  for (const tool of tools) registry.register(tool);
  return { registry, store: new InMemoryRunStore(), tools };
}
