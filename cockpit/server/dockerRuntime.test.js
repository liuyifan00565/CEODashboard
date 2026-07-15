import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const dockerfileSource = readFileSync(new URL('../Dockerfile.prod', import.meta.url), 'utf8');
const hoverCueSource = readFileSync(new URL('./hoverCue.js', import.meta.url), 'utf8');
const maintenanceImportSource = readFileSync(new URL('./maintenanceImport.js', import.meta.url), 'utf8');

test('production Dockerfile copies shared src lib modules required by server imports', () => {
  assert.match(hoverCueSource, /from '\.\.\/src\/lib\/hoverCue\.js';/);
  assert.match(maintenanceImportSource, /from '\.\.\/src\/lib\/maintenanceImportConfig\.js';/);
  assert.match(maintenanceImportSource, /from '\.\.\/src\/lib\/excelImport\.js';/);
  assert.match(dockerfileSource, /^COPY src\/lib \.\/src\/lib$/m);
});
