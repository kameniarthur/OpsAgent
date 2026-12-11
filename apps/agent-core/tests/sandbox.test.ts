import { describe, expect, it } from 'vitest';
import { dockerAvailable } from '../src/docker-bin.js';
import { SandboxRunner, composeSandboxArgs } from '../src/sandbox.js';

/**
 * TDD C10 — le sandbox (P4, F10/COD-08) : tout code généré s'exécute dans un
 * conteneur jetable, réseau coupé, ressources bornées, timeout armé.
 * La sortie doit être capturée — un échec est un RÉSULTAT, jamais une panne.
 */

describe.skipIf(!dockerAvailable())('SandboxRunner — conteneur jetable', () => {
  it('exécute une commande dans node:22-alpine et capture la sortie', async () => {
    const sandbox = new SandboxRunner();
    const result = await sandbox.run({
      command: 'node -e "console.log(\'sandbox-ok\')"',
      workdir: process.cwd(),
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('sandbox-ok');
    expect(result.timedOut).toBe(false);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  }, 120_000);

  it('capture un code d\'échec non nul — le rouge est un résultat, pas une panne', async () => {
    const sandbox = new SandboxRunner();
    const result = await sandbox.run({
      command: 'node -e "process.exit(3)"',
      workdir: process.cwd(),
      timeoutMs: 60_000,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.timedOut).toBe(false);
  }, 120_000);

  it('arme le timeout : le conteneur est tué, le run n\'est jamais bloqué', async () => {
    const sandbox = new SandboxRunner();
    const result = await sandbox.run({
      command: 'node -e "setTimeout(() => {}, 60000)"',
      workdir: process.cwd(),
      timeoutMs: 3_000,
    });

    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
    expect(result.durationMs).toBeLessThan(30_000);
  }, 120_000);

  it('compose une commande durcie : réseau coupé, limites, montage du workdir', () => {
    const args = composeSandboxArgs({
      containerName: 'opsagent-sandbox-test',
      command: 'node --test test/',
      workdir: 'C:\\work\\repo',
      timeoutMs: 5_000,
      image: 'node:22-alpine',
    });

    const joined = args.join(' ');

    expect(args[0]).toBe('run');
    expect(joined).toContain('--network');
    expect(joined).toContain('none');
    expect(joined).toContain('--memory');
    expect(joined).toContain('--cpus');
    expect(joined).toContain('--name opsagent-sandbox-test');
    expect(joined).toContain('-w /workspace');
    expect(joined).toContain('node:22-alpine');
    // Le workdir est monté en lecture-écriture dans /workspace.
    expect(joined).toContain('--memory 512m');
    expect(joined).toContain('--cpus 1');
  });
});
