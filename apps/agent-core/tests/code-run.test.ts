import { dockerAvailable } from '../src/docker-bin.js';
import { FakeCodePlanner, SabotageCodePlanner } from '../src/agent/fake-code-planner.js';
import { applyPlan, validatePlan } from '../src/agent/code-plan.js';
import { buildApp } from '../src/app.js';
import { buildRuntime } from '../src/runtime.js';
import { createFixtureRepo } from './fixture-repo.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type postgres from 'postgres';
import fs from 'node:fs';
import path from 'node:path';

/**
 * TDD C12 — le flux Code Agent (P4) : issue → plan → worktree → patch →
 * tests en sandbox → si vert, APPROBATION en attente pour create_pull_request.
 *
 * La frontière s'applique au module Code comme à l'Incident : l'agent fait
 * tout dans son worktree jetable, puis DEMANDE d'ouvrir la PR. Et COD-10 :
 * sandbox rouge → aucune PR, jamais.
 */

describe('validatePlan / applyPlan — unit (sans Docker)', () => {
  it('valide un plan sain : chemins relatifs, chaînes présentes', async () => {
    const repoPath = await createFixtureRepo();
    const plan = new FakeCodePlanner().scriptedPlan();

    const verdict = validatePlan(repoPath, plan);
    expect(verdict.ok).toBe(true);
    expect(verdict.errors).toHaveLength(0);

    await applyPlan(repoPath, plan);
    const patched = await fs.promises.readFile(path.join(repoPath, 'src', 'http-client.js'), 'utf8');
    expect(patched).toContain('5000');

    await fs.promises.rm(repoPath, { recursive: true, force: true });
  });

  it('refuse la traversée de chemin (..) — jamais de hors-répo', async () => {
    const repoPath = await createFixtureRepo();
    const plan = {
      ...new FakeCodePlanner().scriptedPlan(),
      files: [{ path: '../escape.js', replaces: [{ from: 'x', to: 'y' }] }],
    };

    const verdict = validatePlan(repoPath, plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.errors.join(' ')).toContain('hors du dépôt');

    await fs.promises.rm(repoPath, { recursive: true, force: true });
  });

  it('refuse un remplacement dont la source n\'existe pas — honnêteté du plan', async () => {
    const repoPath = await createFixtureRepo();
    const plan = {
      ...new FakeCodePlanner().scriptedPlan(),
      files: [{ path: 'src/http-client.js', replaces: [{ from: 'const INEXISTANT', to: 'x' }] }],
    };

    const verdict = validatePlan(repoPath, plan);
    expect(verdict.ok).toBe(false);
    expect(verdict.errors.join(' ')).toContain('introuvable');

    await fs.promises.rm(repoPath, { recursive: true, force: true });
  });
});

describe.skipIf(!dockerAvailable())('flux Code Agent — E2E avec sandbox réel', () => {
  let app: FastifyInstance;
  let repoPath: string;
  let runtime: ReturnType<typeof buildRuntime>;

  beforeAll(async () => {
    repoPath = await createFixtureRepo();
    runtime = buildRuntime('http://127.0.0.1:9', {
      codePlanner: new FakeCodePlanner(),
      codeRepoPath: repoPath,
    });
    app = buildApp(runtime);
    await app.ready();
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await fs.promises.rm(repoPath, { recursive: true, force: true }).catch(() => undefined);
  }, 60_000);

  it('issue → plan → patch testé en sandbox → PR en attente d\'approbation — jamais ouverte seule', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/runs/code',
      payload: {
        repoPath,
        issue: { number: 218, title: 'Timeout trop court', description: 'Porter le défaut à 5000 ms' },
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();

    expect(body.runId).toMatch(/^CODE-\d{4}$/);
    expect(body.status).toBe('completed');

    // Le plan est explicite, avant l'écriture (COD-04).
    expect(body.result.plan.steps.length).toBeGreaterThanOrEqual(2);
    expect(body.result.plan.title).toContain('218');

    // Le sandbox a rendu son verdict (COD-08) : tests verts après patch.
    expect(body.result.tests.ok).toBe(true);
    expect(body.result.tests.exitCode).toBe(0);

    // La PR est EN ATTENTE — jamais ouverte sans l'humain (COD-09, frontière).
    expect(body.result.approval.tool).toBe('create_pull_request');
    expect(body.result.approval.status).toBe('pending');
    expect(body.result.approval.rationale).toContain('vert');

    // Rien n'est publié : le port PR est vide tant que personne n'a cliqué.
    expect(runtime.pullRequests.list()).toHaveLength(0);

    // La trace porte inspect_repository + run_tests (validate).
    const tools = (body.trace as Array<{ tool: string; permission: string }>).map((t) => t.tool);
    expect(tools).toContain('inspect_repository');
    expect(tools).toContain('run_tests');
    const runTests = (body.trace as Array<{ tool: string; permission: string }>).find((t) => t.tool === 'run_tests');
    expect(runTests?.permission).toBe('validate');
  }, 300_000);

  it('l\'approbation humaine ouvre la PR brouillon — et seulement elle', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/runs/code',
      payload: {
        repoPath,
        issue: { number: 219, title: 'Timeout trop court', description: 'Porter le défaut à 5000 ms' },
      },
    });
    const { result } = created.json();
    expect(result.approval.status).toBe('pending');

    const approved = await app.inject({
      method: 'POST',
      url: `/approvals/${result.approval.id}/approve`,
      payload: { approvedBy: 'arthur' },
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().approval.status).toBe('executed');

    // La PR brouillon est enregistrée, avec son plan et ses résultats de tests.
    const drafts = runtime.pullRequests.list();
    expect(drafts.length).toBeGreaterThanOrEqual(1);
    const last = drafts[drafts.length - 1]!;
    expect(last.title).toContain('219');
    expect(last.body).toContain('5000'); // le plan est dans la PR (COD-11)
  }, 300_000);

  it('COD-10 : sandbox rouge → aucune PR, aucune approbation, repo intact', async () => {
    const sabotageRuntime = buildRuntime('http://127.0.0.1:9', {
      codePlanner: new SabotageCodePlanner(),
      codeRepoPath: repoPath,
    });
    const sabotageApp = buildApp(sabotageRuntime);
    await sabotageApp.ready();

    const res = await sabotageApp.inject({
      method: 'POST',
      url: '/runs/code',
      payload: {
        repoPath,
        issue: { number: 220, title: 'Timeout trop court', description: 'Porter le défaut à 5000 ms' },
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();

    // Le sandbox dit la vérité : rouge.
    expect(body.result.tests.ok).toBe(false);
    expect(body.result.refused).toContain('aucune PR');

    // Aucune approbation créée, aucune PR enregistrée.
    expect(body.result.approval).toBeUndefined();
    expect(sabotageRuntime.pullRequests.list()).toHaveLength(0);

    // Le repo d'origine est intact — le sabotage n'a vécu que dans le worktree.
    const original = await fs.promises.readFile(path.join(repoPath, 'src', 'http-client.js'), 'utf8');
    expect(original).toContain('2000');

    // ... et le sabotage lui-même a bien été essayé dans le worktree, pas caché.
    expect(body.result.plan.steps.length).toBeGreaterThan(0);

    await sabotageApp.close();
  }, 300_000);
});
