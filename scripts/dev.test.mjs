// Run after dev:up. Only inspect the local DEV containers and read health endpoints.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';

function inspect(service, field) {
  const name = 'kashin-dev-' + service + '-1';
  return JSON.parse(execFileSync('docker', ['inspect', '--format', '{{json .' + field + '}}', name],
    { encoding: 'utf8' }));
}

test('DEV uses an independent network and database volume', () => {
  for (const service of ['web', 'api', 'db']) {
    assert.deepEqual(Object.keys(inspect(service, 'NetworkSettings.Networks')), ['kashin-dev-network']);
  }
  const database = inspect('db', 'Mounts').find(m => m.Destination === '/var/lib/postgresql/data');
  assert.equal(database?.Name, 'kashin-dev-data');
  assert.equal(database?.Type, 'volume');
});

test('DEV publishes only loopback ports and keeps PostgreSQL private', () => {
  for (const [service, port] of [['web', '5173'], ['api', '3000'], ['db', null]]) {
    const ports = inspect(service, 'NetworkSettings.Ports');
    const published = Object.entries(ports).filter(([, bindings]) => bindings);
    assert.deepEqual(published, port ? [[port + '/tcp', [{ HostIp: '127.0.0.1', HostPort: port }]]] : []);
  }
});

test('editor and both direct and proxied API are ready', async () => {
  for (const port of [3000, 5173]) {
    const response = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'ok');
  }
  const page = await fetch('http://127.0.0.1:5173/', { signal: AbortSignal.timeout(5000) });
  assert.match(await page.text(), /@vite\/client/);
});
