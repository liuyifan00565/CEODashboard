import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('lets Compose isolate the cockpit container name per project', async () => {
  const composeSource = await fs.readFile(path.join(repositoryRoot, 'docker-compose.yml'), 'utf8');
  const cockpitBlock = composeSource.split(/^  cockpit:\s*$/m)[1]?.split(/^volumes:\s*$/m)[0] ?? '';

  assert.ok(cockpitBlock, 'cockpit service block must exist');
  assert.doesNotMatch(cockpitBlock, /^\s+container_name:/m);
  assert.match(cockpitBlock, /^\s+-\s+"5174:5174"\s*$/m);
});
