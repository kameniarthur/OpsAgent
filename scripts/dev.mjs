#!/usr/bin/env node
// Lance demo-app + agent-core en parallèle, arrêtables d'un seul Ctrl+C (kill de l'arbre).
import { spawn } from 'node:child_process';

const children = [
  spawn('pnpm', ['dev:demo'], { stdio: 'inherit', shell: true }),
  spawn('pnpm', ['dev:core'], { stdio: 'inherit', shell: true }),
];

const stop = (code) => {
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {
      // déjà parti
    }
  }
  process.exit(code ?? 0);
};

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
