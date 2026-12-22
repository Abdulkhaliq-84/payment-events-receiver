import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { inject } from 'vitest';
import { newPaymentId, paymentEvent, SECRET, sign } from './support/service.js';

// The other tests run the TypeScript source. This one runs dist/main.js, the program the container
// runs, because the two are compiled by different tools.
function start(env: Record<string, string>) {
  const child = spawn('node', ['dist/main.js'], {
    env: { PATH: process.env.PATH, ...env },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return { child, exit: once(child, 'exit'), output: () => output };
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

describe('the built program', () => {
  it('serves both endpoints on PORT and stops cleanly on SIGTERM', async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const { child, exit, output } = start({
      PORT: String(port),
      WEBHOOK_SECRET: SECRET,
      DATABASE_URL: inject('databaseUrl'),
    });
    try {
      await vi.waitFor(
        () => {
          if (child.exitCode !== null) return;
          return fetch(url);
        },
        { timeout: 10_000, interval: 100 },
      );
      expect(child.exitCode, output()).toBeNull();

      const id = newPaymentId();
      const body = JSON.stringify(paymentEvent('paid', id, 100));
      const response = await fetch(`${url}/webhooks/payments`, {
        method: 'POST',
        body,
        headers: { 'x-signature': sign(body) },
      });
      expect(response.status).toBe(200);
      expect((await fetch(`${url}/payments/${id}`)).status).toBe(200);
    } finally {
      child.kill('SIGTERM');
    }
    const [code, signal] = await exit;
    expect(code === 0 || signal === 'SIGTERM', output()).toBe(true);
  });

  it.each([
    ['WEBHOOK_SECRET', { DATABASE_URL: 'postgresql://a:b@127.0.0.1:1/none' }],
    ['DATABASE_URL', { WEBHOOK_SECRET: SECRET }],
  ])('refuses to start without %s', async (name, env) => {
    const { exit, output } = start(env);
    expect((await exit)[0]).toBe(1);
    expect(output()).toContain(`${name} is not set`);
  });
});
