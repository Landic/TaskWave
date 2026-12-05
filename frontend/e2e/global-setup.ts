import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

/** Waits for the stack, then clears the sign-up rate limits so repeated local runs don't hit 429. */
export default async function globalSetup() {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const response = await fetch(`${baseURL}/health`);
      if (response.ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) throw new Error(`The app at ${baseURL} is not responding`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  if (process.env.E2E_RESET_RATE_LIMITS === '0') return;
  try {
    execSync(
      `docker compose exec -T redis sh -c "redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del"`,
      { cwd: root, stdio: 'ignore', timeout: 30_000 },
    );
  } catch {
    console.warn('Could not reset rate limits (docker compose is not available); continuing');
  }
}
