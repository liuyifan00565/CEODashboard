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
  loadSalesChannelResolver,
  resolveSalesChannel,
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
test('渠道解析器排除暂归代理的未确认代称，保留花名册明确姓名', async () => {
  let aliasSql = '';
  const connection = {
    async execute(sql) {
      if (sql.includes('FROM dim_staff')) return [[
        { staff_name: '黄李莉', channel_key: 'online' },
      ], []];
      if (sql.includes('FROM dim_sales_alias')) {
        aliasSql = sql;
        const rows = [
          { alias_name: '刘炳钦', alias_channel_key: 'online', staff_channel_key: null },
          { alias_name: '南棠', alias_channel_key: 'agent', staff_channel_key: null },
        ];
        if (!sql.includes("COALESCE(alias.note, '') NOT LIKE '渠道未确认，暂归代理%'")) {
          rows.push({ alias_name: '俊伟', alias_channel_key: 'agent', staff_channel_key: null });
        }
        return [rows, []];
      }
      throw new Error(`未预期的查询：${sql}`);
    },
  };

  const resolver = await loadSalesChannelResolver(connection);

  assert.match(aliasSql, /COALESCE\(alias\.note, ''\) NOT LIKE '渠道未确认，暂归代理%'/);
  assert.equal(resolveSalesChannel('刘炳钦', resolver), 'online');
  assert.equal(resolveSalesChannel('南棠', resolver), 'agent');
  assert.equal(resolveSalesChannel('俊伟', resolver), null, '未确认简称不得猜成花名册全名');
});
