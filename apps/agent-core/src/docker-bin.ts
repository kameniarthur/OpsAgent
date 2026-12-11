import fs from 'node:fs';
import { execSync } from 'node:child_process';

/**
 * Docker, résolu honnêtement : PATH d'abord (CI/Linux), puis les emplacements
 * connus de Docker Desktop (install user-scope comprise — invisible du PATH
 * des processus lancés avant l'installation).
 */
export function dockerAvailable(): boolean {
  if (process.platform === 'win32') {
    try {
      fs.statSync('\\\\.\\pipe\\docker_engine');
      return true;
    } catch {
      // pas de pipe — on tente la CLI
    }
  } else {
    try {
      fs.statSync('/var/run/docker.sock');
      return true;
    } catch {
      // pas de socket
    }
  }
  for (const candidate of dockerBinCandidates()) {
    try {
      execSync(`"${candidate}" info`, { stdio: 'ignore', timeout: 20_000 });
      return true;
    } catch {
      // candidat suivant
    }
  }
  return false;
}

export function dockerBinCandidates(): string[] {
  const candidates = ['docker'];
  if (process.platform === 'win32') {
    candidates.push('C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe');
    if (process.env.LOCALAPPDATA) {
      candidates.push(`${process.env.LOCALAPPDATA}\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`);
    }
  }
  return candidates;
}
