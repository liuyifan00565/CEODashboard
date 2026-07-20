import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CUSTOMER_WORKBOOK_SCHEMA,
  customerNamesMatch,
  normalizeCustomerName,
  parseCustomerWorkbook,
} from './customerWorkbookSchema.js';

function workbookFromRows(sheets) {
  return {
    SheetNames: Object.keys(sheets),
    Sheets: sheets,
  };
}

function exactHeaderWorkbook({ payments = [], trials = [], refunds = [], extras = {} } = {}) {
  return workbookFromRows({
    ...extras,
    [CUSTOMER_WORKBOOK_SCHEMA.payments.sheetName]: [CUSTOMER_WORKBOOK_SCHEMA.payments.headers, ...payments],
    [CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName]: [CUSTOMER_WORKBOOK_SCHEMA.trials.headers, ...trials],
    [CUSTOMER_WORKBOOK_SCHEMA.refunds.sheetName]: [CUSTOMER_WORKBOOK_SCHEMA.refunds.headers, ...refunds],
  });
}

function rowFor(headers, values) {
  return headers.map((header) => values[header] ?? null);
}

test('locks the supplied workbook sheet names and exact non-empty headers', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(CUSTOMER_WORKBOOK_SCHEMA).map(([key, schema]) => [key, schema.sheetName])), {
    payments: '销售回款表明细',
    trials: '试用转正式表',
    refunds: '退款明细',
  });
  assert.deepEqual(CUSTOMER_WORKBOOK_SCHEMA.payments.headers, [
    '发放日期', '企微客户群群名', '福客系统负责人', '版本', '订单号', '需计算回款', '备注',
    '试用转正式', '销售', '上级', '购买类型', '线索来源', '匹配试用转正式', '新签回款',
    '续费回款', '增购回款', '试用转正式扣款',
  ]);
  assert.deepEqual(CUSTOMER_WORKBOOK_SCHEMA.trials.headers, [
    '姓名', '客户名（与后台负责人字段一致）', '前配置员是谁', '这个客户从几号开始接入你手上的',
    '接入后核心的点', '销售', '开户日期', '试用到期日期', '是否过期', '是否有延期',
    '是否停止服务', '转化概率', '升级日期', '购买版本', '试用付款凭证', '付款凭证',
    '付款金额', '付款日期', '实际转接售中日期（落实到有售中具体人员接手的日期，进群）',
    '是否已经转接售中', '是否需要驻场（日期）', '初始化配置', '商品同步', '补充话术',
    '会议次数', '会议日期', '软件登录使用', '是否有agent', '关注需求/功能', '对接情况备注',
    '未转化原因', '是否申请剔除', '剔除原因',
  ]);
  assert.deepEqual(CUSTOMER_WORKBOOK_SCHEMA.refunds.headers, [
    '退款客户', '退款时间', '回款时间', '退款金额', '销售', '+1管理', '扣除销售提成', '扣除管理提成',
  ]);
});

test('normalizes names deterministically and only exact-matches normalized keys', () => {
  assert.equal(normalizeCustomerName('\uFEFF Ａ B\u200b　客\t户\n'), 'ab客户');
  assert.equal(normalizeCustomerName('ÄBC 客户'), 'Äbc客户');
  assert.equal(normalizeCustomerName(' \u2060\u200d '), '');
  assert.equal(customerNamesMatch(' ＡＣＭＥ　客户 ', 'acme客 户'), true);
  assert.equal(customerNamesMatch('ACME客户', 'ACME客户有限公司'), false);
  assert.equal(customerNamesMatch('', '   '), false);
});

test('parses the three sheets into stable rows and groups exact normalized customer names', () => {
  const paymentHeaders = CUSTOMER_WORKBOOK_SCHEMA.payments.headers;
  const trialHeaders = CUSTOMER_WORKBOOK_SCHEMA.trials.headers;
  const refundHeaders = CUSTOMER_WORKBOOK_SCHEMA.refunds.headers;
  const workbook = exactHeaderWorkbook({
    extras: { 汇总表: [['无关汇总']] },
    payments: [rowFor(paymentHeaders, {
      发放日期: '2026/06/30',
      企微客户群群名: 'ACME服务群',
      福客系统负责人: ' ＡＣＭＥ　客户 ',
      版本: '启航版',
      订单号: 'SO-001',
      需计算回款: '12,345.60元',
      备注: '首单',
      试用转正式: '是',
      销售: '销售甲',
      上级: '经理甲',
      购买类型: '新签',
      线索来源: '企微',
    })],
    trials: [rowFor(trialHeaders, {
      姓名: '配置员甲',
      '客户名（与后台负责人字段一致）': 'acme客 户',
      前配置员是谁: '配置员乙',
      这个客户从几号开始接入你手上的: '2026-06-02',
      销售: '销售甲',
      开户日期: '2026.06.01',
      试用到期日期: '2026年6月30日',
      是否停止服务: '否',
      转化概率: '80%',
      升级日期: '2026-06-20',
      购买版本: '启航版',
      付款金额: 12345.6,
      付款日期: '2026-06-20',
      '实际转接售中日期（落实到有售中具体人员接手的日期，进群）': '2026-06-21',
    })],
    refunds: [
      rowFor(refundHeaders, {
        退款客户: 'ACME 客户',
        退款时间: '2026-07-01',
        回款时间: '2026-06-20',
        退款金额: '500',
        销售: '销售甲',
        '+1管理': '经理甲',
        扣除销售提成: '50',
        扣除管理提成: '10',
      }),
      rowFor(refundHeaders, {
        退款客户: '孤立客户',
        退款时间: '2026-07-02',
        退款金额: '100',
        销售: '销售乙',
      }),
    ],
  });

  const result = parseCustomerWorkbook(workbook);

  assert.equal(result.valid, true);
  assert.deepEqual(result.rowCounts, { payments: 1, trials: 1, refunds: 2, customers: 2, rejected: 0 });
  assert.equal(result.payments[0].customerNameKey, 'acme客户');
  assert.deepEqual(result.payments[0], {
    rowNumber: 2,
    customerName: 'ACME 客户',
    customerNameKey: 'acme客户',
    statDate: '2026-06-30',
    wechatGroupName: 'ACME服务群',
    systemOwnerName: 'ACME 客户',
    versionName: '启航版',
    orderNo: 'SO-001',
    amountYuan: 12345.6,
    remark: '首单',
    trialConversion: '是',
    salesName: '销售甲',
    managerName: '经理甲',
    purchaseType: '新签',
    leadSource: '企微',
  });
  assert.equal(result.trials[0].currentOwnerName, '配置员甲');
  assert.equal(result.trials[0].accountOpenedDate, '2026-06-01');
  assert.equal(result.trials[0].paymentAmountYuan, 12345.6);
  assert.equal(result.trials[0].raw['关注需求/功能'], null);
  assert.equal(result.refunds[0].refundAmountYuan, 500);
  assert.equal(result.refunds[0].managerName, '经理甲');

  const acme = result.customers.find((customer) => customer.customerNameKey === 'acme客户');
  assert.equal(acme.customerName, 'acme客 户');
  assert.deepEqual(acme.customerNames, ['acme客 户', 'ACME 客户']);
  assert.equal(acme.payments.length, 1);
  assert.equal(acme.trials.length, 1);
  assert.equal(acme.refunds.length, 1);
  assert.ok(result.warnings.some((warning) => warning.code === 'IGNORED_SHEETS'));
  assert.ok(result.warnings.some((warning) => warning.code === 'NORMALIZED_NAME_VARIANTS'));
  assert.ok(result.warnings.some((warning) => warning.code === 'UNMATCHED_CUSTOMER' && warning.customerNameKey === '孤立客户'));
});

test('rejects non-empty rows whose customer name normalizes to blank', () => {
  const paymentHeaders = CUSTOMER_WORKBOOK_SCHEMA.payments.headers;
  const trialHeaders = CUSTOMER_WORKBOOK_SCHEMA.trials.headers;
  const refundHeaders = CUSTOMER_WORKBOOK_SCHEMA.refunds.headers;
  const workbook = exactHeaderWorkbook({
    payments: [rowFor(paymentHeaders, { 福客系统负责人: '\u200b\uFEFF ', 订单号: 'SO-BLANK' })],
    trials: [rowFor(trialHeaders, { '客户名（与后台负责人字段一致）': '　', 姓名: '配置员' })],
    refunds: [rowFor(refundHeaders, { 退款客户: '\t', 退款金额: 100 })],
  });

  const result = parseCustomerWorkbook(workbook);

  assert.equal(result.valid, false);
  assert.deepEqual(result.rowCounts, { payments: 0, trials: 0, refunds: 0, customers: 0, rejected: 3 });
  assert.equal(result.errors.filter((error) => error.code === 'BLANK_CUSTOMER_NAME').length, 3);
  assert.deepEqual(result.errors.map((error) => [error.sheetName, error.rowNumber]), [
    ['销售回款表明细', 2],
    ['试用转正式表', 2],
    ['退款明细', 2],
  ]);
});

test('does not fuzzily merge distinct names and reports missing exact sheets or headers', () => {
  const paymentHeaders = CUSTOMER_WORKBOOK_SCHEMA.payments.headers;
  const trialHeaders = CUSTOMER_WORKBOOK_SCHEMA.trials.headers;
  const refundHeaders = CUSTOMER_WORKBOOK_SCHEMA.refunds.headers;
  const exactWorkbook = exactHeaderWorkbook({
    payments: [rowFor(paymentHeaders, { 福客系统负责人: '测试客户' })],
    trials: [rowFor(trialHeaders, { '客户名（与后台负责人字段一致）': '测试客户有限公司' })],
    refunds: [rowFor(refundHeaders, { 退款客户: '测试客户' })],
  });
  const exactResult = parseCustomerWorkbook(exactWorkbook);
  assert.equal(exactResult.customers.length, 2);

  const missingSheet = workbookFromRows({
    销售回款表明细: [paymentHeaders],
    试用转正式表: [trialHeaders],
  });
  const missingSheetResult = parseCustomerWorkbook(missingSheet);
  assert.equal(missingSheetResult.valid, false);
  assert.ok(missingSheetResult.errors.some((error) => error.code === 'MISSING_SHEET' && error.sheetName === '退款明细'));

  const missingHeader = exactHeaderWorkbook();
  missingHeader.Sheets['退款明细'] = [[...refundHeaders.slice(0, 3), ...refundHeaders.slice(4)]];
  const missingHeaderResult = parseCustomerWorkbook(missingHeader);
  assert.equal(missingHeaderResult.valid, false);
  assert.ok(missingHeaderResult.errors.some((error) => error.code === 'MISSING_HEADER' && error.header === '退款金额'));
});

test('rejects invalid calendar dates and required financial fields before upload', () => {
  const paymentHeaders = CUSTOMER_WORKBOOK_SCHEMA.payments.headers;
  const trialHeaders = CUSTOMER_WORKBOOK_SCHEMA.trials.headers;
  const refundHeaders = CUSTOMER_WORKBOOK_SCHEMA.refunds.headers;
  const result = parseCustomerWorkbook(exactHeaderWorkbook({
    payments: [rowFor(paymentHeaders, {
      福客系统负责人: '日期客户',
      发放日期: '2026-02-30',
      需计算回款: 1000,
    })],
    trials: [rowFor(trialHeaders, {
      '客户名（与后台负责人字段一致）': '日期客户',
      开户日期: '2026-02-01',
      试用到期日期: '下周',
    })],
    refunds: [rowFor(refundHeaders, {
      退款客户: '日期客户',
      退款时间: '2026-13-01',
        退款金额: 0,
    })],
  }));

  assert.equal(result.valid, false);
  assert.equal(result.errors.filter((error) => error.code === 'INVALID_DATE').length, 3);
  assert.ok(result.errors.some((error) => error.code === 'MISSING_REFUND_AMOUNT'));
});
