import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolDefinition, ToolRegistry } from '@opsagent/tools';

/**
 * Expose le registre OpsAgent en serveur MCP stdio : chaque outil devient
 * consommable par n'importe quel client MCP (Claude Desktop, Cursor…).
 *
 * L'important : les appels passent PAR LE REGISTRE — la frontière des trois
 * niveaux tient donc aussi par MCP. Un outil d'écriture appelé sans
 * approbation est refusé et tracé, exactement comme en interne.
 *
 * Les traces vont sur STDERR : stdout est réservé au protocole MCP.
 */
export function buildMcpServer(registry: ToolRegistry, tools: Array<ToolDefinition<any>>): McpServer {
  const mcp = new McpServer({ name: 'opsagent', version: '0.1.0' });

  const traceToStderr = (entry: unknown): void => {
    process.stderr.write(`${JSON.stringify({ trace: entry })}\n`);
  };

  for (const tool of tools) {
    // ZodRawShape : la forme de l'objet (un champ = une entrée du schéma d'outil MCP).
    const shape = (tool.inputSchema as unknown as { shape: Record<string, never> }).shape;
    mcp.registerTool(
      tool.name,
      {
        description: `${tool.description} — permission : ${tool.permission}`,
        inputSchema: shape,
      },
      async (args: Record<string, unknown>) => {
        const runId = `MCP-${randomUUID().slice(0, 8)}`;
        const output = await registry.call(tool.name, args, { runId, trace: traceToStderr });
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(output, null, 2),
            },
          ],
        };
      },
    );
  }

  return mcp;
}
