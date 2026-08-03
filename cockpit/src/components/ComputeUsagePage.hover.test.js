import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const computePageCss = readFileSync(new URL('./ComputeUsagePage.css', import.meta.url), 'utf8');

test('actionable-reason rows show a visible hover state distinct from selection', () => {
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons tbody th,\s*\.cpu-hs-reasons tbody td \{[\s\S]*?transition:\s*background-color 140ms ease, box-shadow 140ms ease;/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons tbody tr:hover th,\s*\.cpu-hs-reasons tbody tr:hover td \{\s*background:\s*color-mix\(in srgb, var\(--glass-cell-hover\) 88%, var\(--accent-mid\) 12%\);/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons tbody tr:hover th:first-child \{\s*box-shadow:\s*inset 3px 0 0 var\(--accent-mid\);/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons__row--active th,\s*\.cpu-hs-reasons__row--active td \{\s*background:\s*color-mix\(in srgb, var\(--glass-cell-hover\) 82%, var\(--accent-mid\) 18%\);/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons tbody tr\.cpu-hs-reasons__row--active:hover th,\s*\.cpu-hs-reasons tbody tr\.cpu-hs-reasons__row--active:hover td \{\s*background:\s*color-mix\(in srgb, var\(--glass-cell-hover\) 78%, var\(--accent-mid\) 22%\);/,
  );
});
