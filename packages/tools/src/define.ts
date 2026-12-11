import type { ToolDefinition } from './types.js';

/**
 * Marqueur de définition : renvoie la définition telle quelle,
 * en captant l'inférence de type de l'entrée depuis le schéma Zod.
 */
export function defineTool<I>(def: ToolDefinition<I>): ToolDefinition<I> {
  return def;
}
