// 更新时间: 2026-07-20 CST
// 更新内容: 锁定日数据修正工作台的字段白名单、服务端日期、精确校验、无障碍和移动编辑风险边界。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  chinaDateKey,
  defaultDailyDataDate,
  executeDailyDataChanges,
  loadDailyDataRows,
  previewDailyDataChanges,
  shiftDateKey,
} from '../data/dailyDataCorrectionApi.js';

const pageSource = readFileSync(new URL('./DailyDataCorrectionPage.jsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./DailyDataCorrectionPage.css', import.meta.url), 'utf8');
const apiSource = readFileSync(new URL('../data/dailyDataCorrectionApi.js', import.meta.url), 'utf8');

test('uses Beijing D-1 by default while allowing today and safe date shifts', () => {
  const utc = Date.parse('2026-07-20T02:00:00Z');
  assert.equal(chinaDateKey(utc), '2026-07-20');
  assert.equal(defaultDailyDataDate(utc), '2026-07-19');
  assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
  assert.match(pageSource, /const today = isValidBusinessDate\(metaState\.data\?\.today\)/);
  assert.match(pageSource, /metaState\.data\?\.minDate[\s\S]*?'2000-01-01'/);
  assert.match(pageSource, /disabled=\{selectedDate >= today\}/);
  assert.match(pageSource, /nextDate > today \|\| nextDate < minimumDate/);
  assert.match(pageSource, /今天的数据明日才进入正式看板口径/);
});

test('registers all six canonical daily datasets and excludes compute opening data from copy', () => {
  for (const key of [
    'revenue_daily',
    'revenue_order',
    'opening_daily',
    'version_sales_daily',
    'renewal_daily',
    'delivery_order',
  ]) {
    assert.match(pageSource, new RegExp(`key: '${key}'`));
  }
  for (const fieldKey of [
    'channel_key',
    'staff_code',
    'department_code',
    'version_key',
    'source_code',
    'opening_metric_type',
    'mom_rate',
    'engineer_staff_code',
  ]) {
    assert.match(pageSource, new RegExp(`key: '${fieldKey}'`));
  }
  assert.match(pageSource, /外部算力同步产生的开户数据不在本页显示，也不会被修改/);
  assert.match(pageSource, /数据口径|当前来源只读/);
});

test('limits the workspace copy to super-admin correction of happened facts', () => {
  assert.match(pageSource, /仅超级管理员 · 修正已发生的原始日数据/);
  assert.match(pageSource, /这里只修正六类已发生日级事实，不维护未来目标/);
  assert.match(pageSource, /完整工作簿覆盖导入会以 Excel 内容覆盖相关修正/);
  assert.match(pageSource, /永久清空会删除这些事实并使对应撤销失效/);
});

test('uses a product field allowlist and keeps stable business keys immutable', () => {
  assert.match(pageSource, /const sourceFields = new Map/);
  assert.match(pageSource, /fallback\.fields\.map\(\(fallbackField\)/);
  assert.doesNotMatch(pageSource, /source\.fields\.map\(normalizeField\)/);
  assert.match(pageSource, /key: 'order_no',[\s\S]*?immutable: true/);
  assert.match(pageSource, /fields\.filter\(\(field\) => field\.editable !== false\)/);
  assert.match(pageSource, /projectDraftValues\(dataset, existing\?\.values \|\| base\.values\)/);
});

test('keeps CRUD edits as cross-tab drafts until preview and atomic execute', () => {
  assert.match(pageSource, /const \[drafts, setDrafts\] = useState\(\{\}\);/);
  assert.match(pageSource, /action: 'insert'/);
  assert.match(pageSource, /action: 'update'/);
  assert.match(pageSource, /action: 'delete'/);
  assert.match(pageSource, />新增一行<\/button>/);
  assert.match(pageSource, />标记删除<\/button>/);
  assert.match(pageSource, />恢复此行<\/button>/);
  assert.match(pageSource, /previewDailyDataChanges\(\{[\s\S]*?date: selectedDate,[\s\S]*?reason: reason\.trim\(\),[\s\S]*?changes:/);
  assert.match(pageSource, /executeDailyDataChanges\(\{[\s\S]*?previewId: preview\.previewId,[\s\S]*?requestKey: nextRequestKey/);
  assert.match(pageSource, /amountImpactYuan/);
  assert.match(pageSource, /金额影响/);
  assert.match(pageSource, /formatSignedYuan/);
  assert.match(pageSource, /setDrafts\(\{\}\);[\s\S]*?onDataChanged\?\.\(\);/);
  assert.match(pageSource, /if \(dateField\?\.editable !== false\) values\[activeDataset\.dateField\] = selectedDate;/);
  assert.match(pageSource, /field\.immutable === true && row\.changeAction !== 'insert'/);
  assert.match(pageSource, /validateReason\(reason\)/);
  assert.match(pageSource, /修改原因至少填写 5 个字/);
  assert.match(pageSource, /naturalKey\.map/);
  assert.match(pageSource, /稳定业务键重复/);
});

test('keeps technical provenance out of the worksheet while preserving operational status', () => {
  assert.doesNotMatch(pageSource, /<th>来源<\/th>/);
  assert.doesNotMatch(pageSource, /data-label="来源"/);
  assert.doesNotMatch(pageSource, /function sourceLabel/);
  assert.match(pageSource, /source: row\?\.source \?\? ''/);
  assert.match(pageSource, /待同步到权威 Excel/);
  assert.match(pageSource, />待同步<\/span>/);
  assert.match(pageSource, />只读<\/span>/);
  assert.match(pageSource, /className="ddc-row-readonly" title=\{row\.readOnlyReason\}/);
  assert.match(pageSource, /key: 'source_code', label: '渠道来源'/);
});

test('honors source authority and both preview response shapes before enabling writes', () => {
  assert.match(pageSource, /readOnlyReason: row\?\.readOnlyReason/);
  assert.match(pageSource, /editable: payload\?\.editable !== false/);
  assert.match(pageSource, /row\.editable === false && row\.readOnlyReason && row\.authority/);
  assert.match(pageSource, /activeDatasetDefinition\.editable && !pageReadOnly && !authorityReadOnlyRow/);
  assert.match(pageSource, /Array\.isArray\(preview\?\.changes\) \? preview\.changes : \[\]/);
  assert.match(pageSource, /diff\.action \|\| diff\.operation/);
  assert.match(pageSource, /previewWarnings\(preview\)/);
  assert.match(pageSource, /isConfirmedMutation\(known\)/);
});

test('guards date changes, browser exits and sidebar navigation when drafts exist', () => {
  assert.match(pageSource, /window\.addEventListener\('beforeunload', beforeUnload\)/);
  assert.match(pageSource, /document\.addEventListener\('click', guardExternalNavigation, true\)/);
  assert.match(pageSource, /setPendingDate\(nextDate\);[\s\S]*?setUnsavedOpen\(true\);/);
  assert.match(pageSource, /title="有未保存修改"/);
  assert.match(pageSource, />放弃并切换<\/button>/);
  assert.match(pageSource, />保存后切换<\/button>/);
});

test('supports cursor pagination, a calendar and accessible table states', () => {
  assert.match(pageSource, /loadDailyDataCalendar\(calendarMonth\)/);
  assert.match(pageSource, /role="grid"/);
  assert.match(pageSource, /data-calendar-date=\{date\}/);
  assert.match(pageSource, /ArrowLeft:[\s\S]*?ArrowRight:[\s\S]*?ArrowUp:[\s\S]*?ArrowDown:/);
  assert.match(pageSource, /aria-selected=\{date === selectedDate\}/);
  assert.match(pageSource, /CALENDAR_DATASET_SHORT_LABELS/);
  assert.match(pageSource, /explicitZeroCount/);
  assert.match(pageSource, /含明确 0 值记录/);
  assert.match(pageSource, /当前空白不代表没有记录/);
  assert.match(pageSource, /onRetry=\{loadCalendar\}/);
  assert.match(pageSource, /has-pending-change/);
  assert.match(pageSource, /PAGE_SIZE = 100/);
  assert.match(pageSource, /cursorStack/);
  assert.match(pageSource, />上一页<\/button>/);
  assert.match(pageSource, />下一页<\/button>/);
  assert.match(pageSource, /aria-invalid/);
  assert.match(pageSource, /aria-describedby/);
  assert.match(pageSource, /role="tablist"/);
  assert.match(pageSource, /role="tabpanel"/);
  assert.match(pageSource, /aria-controls=\{datasetPanelId/);
  assert.match(pageSource, /role="alert"/);
  assert.match(pageSource, /AccessibleDialog/);
});

test('provides 30-day history, conflict-safe undo and pending correction CSV export', () => {
  assert.match(pageSource, /title="近30天修改记录"/);
  assert.match(pageSource, /previewDailyDataUndo\(id\)/);
  assert.match(pageSource, /executeDailyDataUndo\(id, \{/);
  assert.match(pageSource, /loadDailyDataChangeByRequestKey\(nextRequestKey\)/);
  assert.match(pageSource, /setOperationUnresolved\(true\)/);
  assert.match(pageSource, /保存结果待确认/);
  assert.match(pageSource, /导出待同步修正清单/);
  assert.match(pageSource, /'批次ID', '业务日期', '数据类型', '操作', '业务键\/行标识'/);
  assert.match(pageSource, /'字段', '修改前', '修改后'/);
  assert.match(pageSource, /\^\[\\s\]\*\[=\+\\-@\\t\\r\]/);
  assert.match(pageSource, /setHistoryOpen\(false\);[\s\S]*?setUndoTarget\(item\)/);
  assert.match(pageSource, /pendingExcelSync !== false[\s\S]*?!item\?\.supersededAt/);
});

test('centralizes the exact API contract and marks ambiguous mutation failures', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    return { ok: true, status: 200, json: async () => ({ rows: [] }) };
  };
  try {
    await loadDailyDataRows({ dataset: 'revenue_daily', date: '2026-07-19', cursor: 'next one', limit: 100 });
    await previewDailyDataChanges({ date: '2026-07-19', reason: '修正', changes: [] });
    assert.equal(calls[0].path, '/api/maintenance/daily-data/revenue_daily?date=2026-07-19&cursor=next+one&limit=100');
    assert.equal(calls[0].init.credentials, 'include');
    assert.equal(calls[1].path, '/api/maintenance/daily-data/preview');
    assert.equal(calls[1].init.method, 'POST');
    assert.deepEqual(JSON.parse(calls[1].init.body), { date: '2026-07-19', reason: '修正', changes: [] });
  } finally {
    globalThis.fetch = originalFetch;
  }

  globalThis.fetch = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ error: '暂时不可用' }),
  });
  try {
    await assert.rejects(
      executeDailyDataChanges({ previewId: 'preview', requestKey: 'request' }),
      (error) => error.status === 503 && error.ambiguous === true,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.match(apiSource, /\/calendar/);
  assert.match(apiSource, /\/changes\/by-request\//);
  assert.match(apiSource, /\/undo\/preview/);
  assert.match(apiSource, /\/undo\/execute/);
});

test('uses the existing glass tokens, sticky data grid and responsive mobile actions', () => {
  assert.match(cssSource, /\.ddc-toolbar,[\s\S]*?border: 1px solid var\(--line-2\);[\s\S]*?backdrop-filter: var\(--glass-blur\);[\s\S]*?box-shadow: var\(--glass-shadow\);/);
  assert.match(cssSource, /\.ddc-table th \{[\s\S]*?position: sticky;[\s\S]*?background: rgba\(0, 0, 0, \.16\);[\s\S]*?backdrop-filter: blur\(14px\);/);
  assert.match(cssSource, /\.ddc-table \.ddc-col-state \{[\s\S]*?position: sticky;[\s\S]*?left: 0;/);
  assert.match(cssSource, /\.ddc-table \.ddc-col-action \{[\s\S]*?position: sticky;[\s\S]*?right: 0;/);
  assert.match(cssSource, /@media \(max-width: 800px\)/);
  assert.match(cssSource, /@media \(max-width: 480px\)[\s\S]*?\.ddc-table thead[\s\S]*?\.ddc-table td::before/);
  assert.match(pageSource, /import GlassSelect from '\.\/GlassSelect';/);
  assert.doesNotMatch(pageSource, /<select[\s>]|<option[\s>]/);
  assert.match(cssSource, /\.ddc-table \.glass-select \{[\s\S]*?width: 100%;/);
  assert.match(cssSource, /bottom: 12px;[\s\S]*?left: 12px;[\s\S]*?min-height: 48px/);
  assert.match(cssSource, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(cssSource, /linear-gradient|radial-gradient|conic-gradient/);
});
