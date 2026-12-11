import fs from 'node:fs';
import path from 'node:path';

/**
 * Le contrat du Code Agent (COD-02/03/04) : l'issue devient un PLAN explicite,
 * publié AVANT toute écriture. Règle v1.1 n°7 adaptée au code : le planner
 * propose, `validatePlan` décide — chemins confinés au dépôt, remplacements
 * dont la source existe réellement.
 */

export interface CodeIssue {
  number?: number;
  title: string;
  description: string;
}

export interface CodeReplace {
  from: string;
  to: string;
}

export interface CodeFileChange {
  path: string;
  replaces: CodeReplace[];
}

export interface CodePlan {
  title: string;
  steps: string[];
  files: CodeFileChange[];
  testCommand: string;
}

export interface CodePlanner {
  plan(input: { issue: CodeIssue; repoPath: string }): Promise<CodePlan>;
}

export interface PlanVerdict {
  ok: boolean;
  errors: string[];
}

/** Le garde-fou : rien hors du dépôt, rien d'inventé, tout vérifiable. */
export function validatePlan(repoPath: string, plan: CodePlan): PlanVerdict {
  const errors: string[] = [];
  const root = path.resolve(repoPath);

  if (plan.files.length === 0) {
    errors.push('le plan ne modifie aucun fichier');
  }

  for (const change of plan.files) {
    const resolved = path.resolve(repoPath, change.path);
    if (!resolved.startsWith(root + path.sep)) {
      errors.push(`chemin hors du dépôt : ${change.path}`);
      continue;
    }
    if (!fs.existsSync(resolved)) {
      errors.push(`fichier introuvable : ${change.path}`);
      continue;
    }
    const content = fs.readFileSync(resolved, 'utf8');
    for (const replace of change.replaces) {
      if (!content.includes(replace.from)) {
        errors.push(`remplacement introuvable dans ${change.path} : « ${replace.from} »`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/** Applique le plan — uniquement après validatePlan vert. */
export async function applyPlan(repoPath: string, plan: CodePlan): Promise<void> {
  for (const change of plan.files) {
    const resolved = path.resolve(repoPath, change.path);
    let content = await fs.promises.readFile(resolved, 'utf8');
    for (const replace of change.replaces) {
      content = content.split(replace.from).join(replace.to);
    }
    await fs.promises.writeFile(resolved, content);
  }
}
