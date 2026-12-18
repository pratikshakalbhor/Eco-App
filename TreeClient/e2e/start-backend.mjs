import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const backendDir = path.join(repoRoot, 'Backend', 'api-server');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecochain-e2e-'));
const binName = process.platform === 'win32' ? 'ecochain-api.exe' : 'ecochain-api';
const binPath = path.join(tempDir, binName);

function cleanup() {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup of temp directory.
  }
}

execFileSync('go', ['build', '-o', binPath, '.'], {
  cwd: backendDir,
  stdio: 'inherit',
});

const backendPort = process.env.E2E_BACKEND_PORT || '18080';
const frontendOrigin = process.env.E2E_FRONTEND_ORIGIN || 'http://localhost:15173';

const env = {
  ...process.env,
  PORT: backendPort,
  ALLOW_SQLITE_FALLBACK: 'true',
  DB_HOST: '127.0.0.1',
  DB_PORT: '1',
  DB_USER: 'ecochain_e2e',
  DB_PASSWORD: 'e2e_unused_password',
  DB_NAME: 'ecochain_e2e',
  DB_SSLMODE: 'disable',
  JWT_SECRET: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
  SIWE_DOMAIN: 'localhost',
  SIWE_URI: frontendOrigin,
  CHAIN_ID: '11155111',
  COOKIE_SECURE: 'false',
  CORS_ORIGINS: frontendOrigin,
  PAYMENT_RECIPIENT: '0x000000000000000000000000000000000000dEaD',
  ETH_INR_RATE: '250000',
};

const child = spawn(binPath, [], {
  cwd: tempDir,
  env,
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
    cleanup();
    process.exit(0);
  });
}

child.on('exit', (code) => {
  cleanup();
  process.exit(code ?? 0);
});
