/*
 Update time: 2026-07-15 14:49 CST
 Update content: Removed a superseded screenshot assertion and its unused stylesheet fixture.
*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const dashboardCss = readFileSync(new URL('./dashboard.css', import.meta.url), 'utf8');
test('moves the version insight up and crops the annotated bottom strip', () => {
  assert.match(dashboardCss, /\.dash-version-row \.vf-insight\{[\s\S]*?left:22px;[\s\S]*?bottom:10px;/);
  assert.match(dashboardCss, /@media \(min-width:1181px\)\{[\s\S]*?\.dash-version-row \.vf-panel\{[\s\S]*?height:262px;[\s\S]*?min-height:262px;[\s\S]*?overflow:hidden;/);
});
