import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const commands = new Map([
  ['up', ['up', '--detach', '--wait', '--wait-timeout', '180']],
  ['down', ['stop']],
  ['status', ['ps', '--all']],
  ['logs', ['logs', '--tail', '80', '--follow']],
]);
const action = process.argv[2];
if (!commands.has(action)) throw new Error('Expected up, down, status or logs');

const envFile = '.env.dev';
if (!existsSync(envFile)) {
  if (action !== 'up') throw new Error('Сначала выполните npm run dev:up');
  const volume = spawnSync('docker', ['volume', 'ls', '--format', '{{.Name}}'], { encoding: 'utf8' });
  if (volume.status !== 0) throw new Error('Запустите Docker Desktop и повторите команду.');
  if (volume.stdout.split(/\r?\n/).includes('kashin-dev-data')) {
    throw new Error('Уже есть данные DEV. Восстановите .env.dev с прежним паролем.');
  }
  writeFileSync(envFile, 'KASHIN_DEV_PASSWORD=' + randomBytes(32).toString('hex') + '\n',
    { flag: 'wx', mode: 0o600 });
}

// The explicit project, file and environment keep this command separate from PROD.
const env = { ...process.env };
delete env.KASHIN_DEV_PASSWORD;
const result = spawnSync('docker', [
  'compose', '--project-name', 'kashin-dev', '--env-file', envFile,
  '-f', 'docker-compose.yml', ...commands.get(action),
  ...(action === 'up' && process.argv.includes('--build') ? ['--build'] : []),
], { stdio: 'inherit', env });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (action === 'up') console.log('DEV готова: http://127.0.0.1:5173');
if (action === 'down') console.log('DEV остановлена. Тестовые данные сохранены.');
