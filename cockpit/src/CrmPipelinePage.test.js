import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const appSource = fs.readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
const pageSource = fs.readFileSync(new URL('./components/CrmPipelinePage.jsx', import.meta.url), 'utf8');
const serverSource = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('wires the CRM pipeline as a lazy page with a page-scoped API', () => {
  assert.match(appSource, /activeMenu === 'crm-pipeline'/);
  assert.match(appSource, /<CrmPipelinePage \/>/);
  assert.match(serverSource, /requirePageAccess\('crm-pipeline', requireAuth\)/);
  assert.match(serverSource, /url\.pathname === '\/api\/crm-pipeline'/);
});

test('labels amount coverage and avoids claiming a lead conversion rate', () => {
  assert.match(pageSource, /已知管道金额/);
  assert.match(pageSource, /金额缺失保留为未知，不按 0 元计算/);
  assert.match(pageSource, /不展示推测性转化率/);
});
