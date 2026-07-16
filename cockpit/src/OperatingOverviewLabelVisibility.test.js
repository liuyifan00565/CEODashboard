import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const sourcePath = fileURLToPath(new URL('./components/OperatingOverview.jsx', import.meta.url));
const source = readFileSync(sourcePath, 'utf8');

test('keeps structure-only slices inside the authoritative channel total', () => {
  assert.doesNotMatch(source, /const totalRecovered = \[\.\.\.rows, \.\.\.structureRows\]/);
  assert.match(source, /const totalRecovered = rows\.reduce/);
  assert.match(source, /const structureRecovered = Math\.min\(rawStructureRecovered, Math\.max\(0, totalRecovered\)\);/);
  assert.match(source, /const channelDisplayScale = totalRecovered > 0 \? \(totalRecovered - structureRecovered\) \/ totalRecovered : 0;/);
  assert.match(source, /value: row\.pieRecovered,/);
});

test('keeps channel structure labels sharp without blurred text shadows', () => {
  assert.match(source, /formatter: \(params\) => `\{name\|\$\{params\.name\}\}\\n\{percent\|\$\{params\.percent\}%\}`/);
  assert.doesNotMatch(source, /textShadowBlur/);
});
