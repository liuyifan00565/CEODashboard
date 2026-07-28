import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeCurrentCustomerRow } from './currentCustomersApi.js';
import {
  PAID_LEVELS,
  TRIAL_LEVEL,
  accountKeyOf,
  beijingDateString,
  findNewDeals,
  isPaidLevel,
  isTrialLevel,
  loadAllCurrentCustomers,
  persistCurrentCustomerSnapshot,
  resolveSalesChannel,
  runCurrentCustomerSync,
  toSnapshotRow,
} from './currentCustomerSync.js';

test('快照日期按北京时间归档，UTC 前一天晚上算作北京的次日', () => {
  assert.equal(beijingDateString(new Date('2026-07-27T16:30:00Z')), '2026-07-28');
  assert.equal(beijingDateString(new Date('2026-07-27T15:59:59Z')), '2026-07-27');
});

test('试用版与正式版等级判定按上游枚举，免费版和个人版都不算成交', () => {
  assert.equal(TRIAL_LEVEL, 2);
  assert.ok(isTrialLevel(2));
  assert.ok(!isTrialLevel(9));
  assert.ok(PAID_LEVELS.every((level) => isPaidLevel(level)));
  for (const level of [0, 1, 2, 5]) {
    assert.equal(isPaidLevel(level), false, `等级 ${level} 不应被视为正式版`);
  }
});

test('账号标识优先取上游 id，缺失时回落手机号，两者皆空时为空串', () => {
  assert.equal(accountKeyOf({ id: 'A1', phone: '13800000000' }), 'A1');
  assert.equal(accountKeyOf({ id: '', phone: '13800000000' }), '13800000000');
  assert.equal(accountKeyOf({}), '');
  const normalizedWithoutIdentity = normalizeCurrentCustomerRow({ nick_name: '无稳定标识' }, 7);
  assert.equal(normalizedWithoutIdentity.id, 'customer-7', '页面仍可使用临时行标识');
  assert.equal(accountKeyOf(normalizedWithoutIdentity), '', '快照不得把临时行标识当成跨日账号键');
  const normalizedWithBlankId = normalizeCurrentCustomerRow({ id: '', phone: '13800000000' }, 8);
  assert.equal(accountKeyOf(normalizedWithBlankId), '13800000000', '空 id 必须继续回落到真实手机号');
});

test('快照行归一化：空开通时间落 NULL，纯日期补足到秒', () => {
  const row = toSnapshotRow({
    id: 'A1',
    owner: ' 张三 ',
    company: '某某科技',
    accountLevel: 2,
    salesOwner: '李四',
    successOwner: '',
    openedAt: '2026-07-01',
    expiresAt: '',
  }, '2026-07-28');

  assert.equal(row.accountKey, 'A1');
  assert.equal(row.nickName, '张三');
  assert.equal(row.level, 2);
  assert.equal(row.salesManager, '李四');
  assert.equal(row.customerManager, null);
  assert.equal(row.openedAt, '2026-07-01 00:00:00');
  assert.equal(row.expiresAt, null);
});

test('只有"前一日试用版、当日正式版"才算成交，新账号与正式版之间的升级都不算', () => {
  const previousRows = [
    { account_key: 'A1', level: 2 },
    { account_key: 'A2', level: 9 },
    { account_key: 'A3', level: 2 },
  ];
  const currentRows = [
    { account_key: 'A1', level: 9, nick_name: '张三', company_name: '甲公司', sales_manager: '李四', customer_id: null },
    { account_key: 'A2', level: 6, nick_name: '王五', company_name: '乙公司', sales_manager: '赵六', customer_id: null },
    { account_key: 'A3', level: 2, nick_name: '孙七', company_name: '丙公司', sales_manager: null, customer_id: null },
    { account_key: 'A4', level: 9, nick_name: '周八', company_name: '丁公司', sales_manager: '李四', customer_id: null },
  ];

  const deals = findNewDeals({ previousRows, currentRows, dealDate: '2026-07-28' });

  assert.equal(deals.length, 1, '只有 A1 是试用版转正式版');
  assert.equal(deals[0].accountKey, 'A1');
  assert.equal(deals[0].dealDate, '2026-07-28');
  assert.equal(deals[0].fromLevel, 2);
  assert.equal(deals[0].toLevel, 9);
  assert.equal(deals[0].salesManager, '李四');
});

test('渠道解析：正式姓名优先，代称兜底，代称可以只绑渠道，都对不上即待归属', () => {
  const resolver = {
    staffByName: new Map([['李四', 'south']]),
    aliasByName: new Map([['雪姐', 'east'], ['代理吴总', 'agent']]),
  };

  assert.equal(resolveSalesChannel('李四', resolver), 'south');
  assert.equal(resolveSalesChannel('雪姐', resolver), 'east');
  assert.equal(resolveSalesChannel('代理吴总', resolver), 'agent');
  assert.equal(resolveSalesChannel('陈总', resolver), null, '未登记的代称不做模糊匹配');
  assert.equal(resolveSalesChannel('', resolver), null);
});

test('全量分页拉取按 total 翻页直到取完', async () => {
  const pages = [];
  const result = await loadAllCurrentCustomers({
    baseUrl: 'https://example.test/csrc',
    token: 'token',
    pageSize: 2,
    loadPage: async ({ request }) => {
      pages.push(request.page);
      const all = [{ id: 'A1' }, { id: 'A2' }, { id: 'A3' }];
      const start = (request.page - 1) * request.pageSize;
      return { rows: all.slice(start, start + request.pageSize), total: all.length };
    },
  });

  assert.deepEqual(pages, [1, 2]);
  assert.equal(result.rows.length, 3);
  assert.equal(result.total, 3);
  assert.equal(result.truncated, false);
});

test('分页超过上限时标记 truncated，调用方据此拒绝落残缺快照', async () => {
  const result = await loadAllCurrentCustomers({
    baseUrl: 'https://example.test/csrc',
    token: 'token',
    pageSize: 1,
    maxPages: 2,
    loadPage: async ({ request }) => ({ rows: [{ id: `A${request.page}` }], total: 99 }),
  });

  assert.equal(result.truncated, true);
  assert.equal(result.pages, 2);
});

test('未配置上游时分页拉取直接返回空，不抛错', async () => {
  const result = await loadAllCurrentCustomers({ loadPage: async () => null });
  assert.deepEqual(result.rows, []);
  assert.equal(result.truncated, false);
});

test('同日补跑先替换当天全量快照，并跳过归一化后仍无稳定标识的账号', async () => {
  const events = [];
  const connection = {
    async execute(sql, params) {
      if (sql.includes('DELETE FROM fact_current_customer_snapshot')) {
        events.push(['delete-day', params[0]]);
        return [{ affectedRows: 2 }, []];
      }
      if (sql.includes('INSERT INTO fact_current_customer_snapshot')) {
        events.push(['insert', params[1]]);
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const result = await persistCurrentCustomerSnapshot(connection, {
    snapshotDate: '2026-07-28',
    rows: [
      { id: 'A1', accountLevel: 2 },
      normalizeCurrentCustomerRow({ nick_name: '无稳定标识', level: 2 }, 3),
    ],
  });

  assert.deepEqual(events, [
    ['delete-day', '2026-07-28'],
    ['insert', 'A1'],
  ]);
  assert.deepEqual(result, { snapshotDate: '2026-07-28', written: 1, skipped: 1 });
});

test('快照写入中途失败时回滚整次同步，不留下可被定时器误判为完成的半份快照', async () => {
  const events = [];
  let snapshotInsertCount = 0;
  const connection = {
    async beginTransaction() {
      events.push('begin');
    },
    async execute(sql) {
      if (sql.includes('DELETE FROM fact_current_customer_snapshot')) {
        events.push('delete-day');
        return [{ affectedRows: 0 }, []];
      }
      if (sql.includes('INSERT INTO fact_current_customer_snapshot')) {
        snapshotInsertCount += 1;
        events.push(`snapshot-${snapshotInsertCount}`);
        if (snapshotInsertCount === 2) throw new Error('forced snapshot write failure');
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
    async commit() {
      events.push('commit');
    },
    async rollback() {
      events.push('rollback');
    },
  };

  await assert.rejects(
    runCurrentCustomerSync(connection, {
      now: new Date('2026-07-28T00:00:00Z'),
      config: { baseUrl: 'https://example.test', token: 'token' },
      loadPage: async () => ({
        rows: [{ id: 'A1', accountLevel: 2 }, { id: 'A2', accountLevel: 2 }],
        total: 2,
      }),
    }),
    /forced snapshot write failure/,
  );

  assert.deepEqual(events, ['begin', 'delete-day', 'snapshot-1', 'snapshot-2', 'rollback']);
});
