import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from '../config.js';
import { buildRuntime } from '../runtime.js';
import { buildMcpServer } from './server.js';

/**
 * Point d'entrée du serveur MCP — `pnpm mcp`.
 * À brancher dans un client MCP (Claude Desktop, Cursor) :
 *   commande : pnpm --filter @opsagent/agent-core mcp   (depuis la racine)
 */
async function main(): Promise<void> {
  const { registry, tools } = buildRuntime(config.demoAppUrl);
  const mcp = buildMcpServer(registry, tools);
  await mcp.connect(new StdioServerTransport());
  const names = registry.list().map((t) => t.name).join(', ');
  process.stderr.write(`OpsAgent MCP prêt sur stdio — outils : ${names}\n`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
