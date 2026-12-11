import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dockerBinCandidates } from './docker-bin.js';

/**
 * SandboxRunner — F10/COD-08 : tout code généré s'exécute dans un conteneur
 * jetable. La commande Docker est composée d'arguments EXPLICITES, lisibles
 * ligne à ligne en revue de sécurité (règle v1.1 : pas de SDK qui masque
 * les flags) :
 *
 *   --network none      réseau coupé
 *   --memory 512m       mémoire bornée
 *   --cpus 1            CPU borné
 *   --pids-limit 256    pas de fork bomb
 *   --security-opt no-new-privileges
 *   --name opsagent-sandbox-<random>   pour tuer proprement au timeout
 *   --rm                jetable : supprimé à la sortie
 *
 * La sortie (stdout/stderr) est capturée et bornée — un échec de sandbox est
 * un RÉSULTAT qui alimente le run, jamais un crash du run.
 */

export interface SandboxCommand {
  command: string;
  workdir: string;
  timeoutMs: number;
  image?: string;
}

export interface SandboxResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

const MAX_OUTPUT_BYTES = 256 * 1024;

export function composeSandboxArgs(input: {
  containerName: string;
  command: string;
  workdir: string;
  timeoutMs: number;
  image: string;
}): string[] {
  return [
    'run',
    '--rm',
    '--network',
    'none',
    '--memory',
    '512m',
    '--cpus',
    '1',
    '--pids-limit',
    '256',
    '--security-opt',
    'no-new-privileges',
    '--name',
    input.containerName,
    '-v',
    `${input.workdir}:/workspace`,
    '-w',
    '/workspace',
    input.image,
    'sh',
    '-c',
    input.command,
  ];
}

function resolveDockerBin(): string | undefined {
  for (const candidate of dockerBinCandidates()) {
    try {
      const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
      const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore', timeout: 10_000 });
      if (probe.status === 0) return candidate;
    } catch {
      // candidat suivant
    }
  }
  return undefined;
}

export class SandboxRunner {
  private readonly image: string;

  constructor(opts: { image?: string } = {}) {
    this.image = opts.image ?? 'node:22-alpine';
  }

  async run(cmd: SandboxCommand): Promise<SandboxResult> {
    const dockerBin = resolveDockerBin();
    if (!dockerBin) {
      return {
        ok: false,
        exitCode: null,
        stdout: '',
        stderr: 'docker indisponible — le sandbox ne peut pas tourner (installation ou PATH)',
        durationMs: 0,
        timedOut: false,
      };
    }

    const containerName = `opsagent-sandbox-${randomUUID().slice(0, 8)}`;
    const args = composeSandboxArgs({
      containerName,
      command: cmd.command,
      workdir: cmd.workdir,
      timeoutMs: cmd.timeoutMs,
      image: this.image,
    });

    const t0 = performance.now();
    return await new Promise<SandboxResult>((resolve) => {
      const child = spawn(dockerBin, args, { windowsHide: true });

      let stdout = '';
      let stderr = '';
      let killed = false;

      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString('utf8');
      });

      const timer = setTimeout(() => {
        killed = true;
        // Tuer proprement : le CLI d'abord, puis le conteneur par son nom.
        child.kill();
        const killer = spawn(dockerBin, ['kill', containerName], { windowsHide: true });
        killer.on('error', () => undefined);
      }, cmd.timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          ok: false,
          exitCode: null,
          stdout,
          stderr: `${stderr}${err.message}`,
          durationMs: Math.round(performance.now() - t0),
          timedOut: killed,
        });
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          ok: !killed && code === 0,
          exitCode: code,
          stdout,
          stderr,
          durationMs: Math.round(performance.now() - t0),
          timedOut: killed,
        });
      });
    });
  }
}
