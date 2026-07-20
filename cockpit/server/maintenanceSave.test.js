import assert from 'node:assert/strict';
import test from 'node:test';

import {
  saveTarget,
  saveCost,
  saveLabor,
  saveOrg,
  saveChannel,
  maintenanceWriteStatus,
} from './maintenanceSave.js';

/**
 * 假 connection：SELECT 由 selectFn 返回行；写（UPDATE/INSERT/DELETE）记入 execs。
 * queryRows 与写入都走 connection.execute；新增渠道/组织返回固定 insertId 模拟 MySQL 自增。
 */
function makeConn(selectFn) {
  const execs = [];
  const conn = {
    async execute(sql, params = []) {
      const normalized = String(sql).trim();
      if (/^SELECT/i.test(normalized)) {
        const rows = selectFn ? selectFn(normalized, params) : [];
        return [rows];
      }
      execs.push({ sql: normalized, params });
      if (/^UPDATE dim_channel_source SET channel_id = NULL/i.test(normalized)) return [{ affectedRows: 2 }];
      if (/^UPDATE dim_channel SET is_enabled/i.test(normalized)) return [{ affectedRows: 1 }];
      if (/^DELETE/i.test(normalized)) return [{ affectedRows: 1 }];
      if (/^INSERT INTO dim_channel\b/i.test(normalized)) return [{ insertId: 3100 }];
      if (/^INSERT INTO dim_department\b/i.test(normalized)) return [{ insertId: 1100 }];
      return [{}];
    },
  };
  return { conn, execs };
}

test('saveTarget: 原子 upsert 部门级目标，冲突更新不覆盖 opening/order', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const r = await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', target_amount_wan: 150 }]);
  assert.equal(r.written, 1);
  const upsert = execs.find((e) => e.sql.startsWith('INSERT INTO biz_target_monthly'));
  assert.ok(upsert, '应有 INSERT ... ON DUPLICATE KEY UPDATE');
  assert.match(upsert.sql, /ON DUPLICATE KEY UPDATE[\s\S]*channel_id = VALUES\(channel_id\)[\s\S]*target_amount_yuan = VALUES\(target_amount_yuan\)/);
  assert.doesNotMatch(upsert.sql.split('ON DUPLICATE KEY UPDATE')[1], /target_opening_count|target_order_count/);
  assert.deepEqual(upsert.params, ['2026-03', 1002, 3001, 1500000]); // 150万 -> 1500000元
});

test('saveTarget: 不存在则 INSERT，opening/order 默认 0', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', target_amount_wan: 12 }]);
  const ins = execs.find((e) => e.sql.startsWith('INSERT'));
  assert.ok(ins);
  assert.match(ins.sql, /ON DUPLICATE KEY UPDATE/);
  assert.match(ins.sql, /staff_id, channel_id, target_amount_yuan, target_opening_count, target_order_count\)[\s\S]*VALUES \(\?, \?, NULL, \?, \?, 0, 0\)/);
  assert.doesNotMatch(ins.sql, /target_id/);
  assert.deepEqual(ins.params, ['2026-03', 1002, 3001, 120000]);
});

test('saveTarget: 非法 department_id/年份被跳过', async () => {
  const { conn, execs } = makeConn(() => [{ target_id: 1 }]);
  const r = await saveTarget(conn, [
    { department_id: 'x', year_month: '2026-03', target_amount_wan: 1 },
    { department_id: 1002, year_month: 'bad', target_amount_wan: 1 },
  ]);
  assert.equal(r.written, 0);
  assert.equal(r.skipped, 2);
  assert.equal(execs.length, 0);
});

test('saveTarget: 停用组织被跳过', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 0 }];
    return [];
  });
  const r = await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', target_amount_wan: 1 }]);
  assert.equal(r.written, 0);
  assert.equal(r.skipped, 1);
  assert.equal(execs.length, 0);
});

test('saveTarget: actual amount atomically upserts monthly override without touching target table', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql.includes('COUNT(*) AS source_row_count')) {
      return [{ source_row_count: 2, recovered_amount_yuan: '777000.00', actual_opening_count: 6, order_count: 9 }];
    }
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const r = await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', actual_amount_wan: 88.5 }]);
  assert.equal(r.written, 1);
  const targetWrite = execs.find((e) => e.sql.includes('biz_target_monthly'));
  assert.equal(targetWrite, undefined);
  const insert = execs.find((e) => e.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.ok(insert);
  assert.match(insert.sql, /ON DUPLICATE KEY UPDATE[\s\S]*recovered_amount_yuan = VALUES\(recovered_amount_yuan\)/);
  assert.doesNotMatch(insert.sql.split('ON DUPLICATE KEY UPDATE')[1], /actual_opening_count|order_count/);
  assert.deepEqual(insert.params, ['2026-03', 1002, 3001, 885000, 6, 9]);
  const invalidation = execs.find((entry) => entry.sql.startsWith('INSERT INTO business_daily_dataset_state'));
  assert.deepEqual(invalidation.params, ['revenue_daily', 'business']);
});

test('saveTarget: completed amount cannot be below all sales recovery in the channel', async () => {
  const { conn, execs } = makeConn((sql, params) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    if (sql.includes('AS sales_recovery_floor_yuan')) {
      assert.deepEqual(params, ['2026-03', '2026-03', 3001]);
      return [{ sales_recovery_floor_yuan: '900000.50' }];
    }
    return [];
  });

  const result = await saveTarget(conn, [{
    department_id: 1002,
    year_month: '2026-03',
    actual_amount_wan: 90,
  }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /销售人员回款合计为 90\.0001 万/);
  assert.match(result.errors[0].message, /完成金额不能低于/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('saveTarget: first single-field actual edit is rejected when no authoritative daily baseline exists', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });

  const result = await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', actual_amount_wan: 88.5 }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /无法从当前权威日报取得/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('saveTarget: existing monthly override keeps sibling values on a single-field edit', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql.includes('FROM fact_revenue_monthly_override')) {
      return [{ override_id: '41', recovered_amount_yuan: '500000.00', actual_opening_count: 7, order_count: 11 }];
    }
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });

  const result = await saveTarget(conn, [{ department_id: 1002, year_month: '2026-03', actual_amount_wan: 88.5 }]);

  assert.equal(result.written, 1);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.deepEqual(insert.params, ['2026-03', 1002, 3001, 885000, 7, 11]);
  assert.doesNotMatch(insert.sql.split('ON DUPLICATE KEY UPDATE')[1], /actual_opening_count|order_count/);
});

test('saveTarget: opening and order targets/actuals update their own columns without resetting siblings', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql.includes('COUNT(*) AS source_row_count')) {
      return [{ source_row_count: 3, recovered_amount_yuan: '500000.00', actual_opening_count: 8, order_count: 15 }];
    }
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const result = await saveTarget(conn, [{
    department_id: 1002,
    year_month: '2026-03',
    target_opening_count: 12,
    target_order_count: 20,
    actual_opening_count: 9,
    order_count: 16,
  }]);
  assert.equal(result.written, 1);
  const targetOpening = execs.find((entry) => /target_opening_count = VALUES\(target_opening_count\)/.test(entry.sql));
  const targetOrder = execs.find((entry) => /target_order_count = VALUES\(target_order_count\)/.test(entry.sql));
  const actualWrite = execs.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.deepEqual(targetOpening.params, ['2026-03', 1002, 3001, 12, 0]);
  assert.deepEqual(targetOrder.params, ['2026-03', 1002, 3001, 0, 20]);
  assert.deepEqual(actualWrite.params, ['2026-03', 1002, 3001, '500000.00', 9, 16]);
  assert.match(actualWrite.sql, /actual_opening_count = VALUES\(actual_opening_count\)/);
  assert.match(actualWrite.sql, /order_count = VALUES\(order_count\)/);
  assert.doesNotMatch(actualWrite.sql.split('ON DUPLICATE KEY UPDATE')[1], /recovered_amount_yuan/);
});

test('saveTarget: authoritative company source rejects actual override but still saves targets', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql.includes('FROM v_revenue_gross_canonical')) return [{ source_kind: 'company_monthly' }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const result = await saveTarget(conn, [{
    department_id: 1002,
    year_month: '2026-03',
    target_amount_wan: 150,
    actual_amount_wan: 88.5,
  }]);
  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /不会被看板采用/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('saveTarget: future actual is rejected while future target plan remains writable', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1002, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const result = await saveTarget(conn, [{
    department_id: 1002,
    year_month: '2026-08',
    target_amount_wan: 150,
    actual_amount_wan: 88.5,
  }], { now: Date.parse('2026-07-17T04:00:00.000Z') });

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /D-1 报告月 2026-07/);
  assert.ok(execs.some((entry) => entry.sql.startsWith('INSERT INTO biz_target_monthly')));
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('saveTarget: parent organization without one channel rejects actual override but still saves target', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_id')) return [{ department_id: 1001, is_enabled: 1 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    return [];
  });

  const result = await saveTarget(conn, [{
    department_id: 1001,
    year_month: '2026-03',
    target_amount_wan: 150,
    actual_amount_wan: 88.5,
  }]);

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.errors[0].field, 'actual');
  assert.match(result.errors[0].message, /无法唯一映射到启用经营渠道/);
  const targetInsert = execs.find((entry) => entry.sql.startsWith('INSERT INTO biz_target_monthly'));
  assert.ok(targetInsert);
  assert.deepEqual(targetInsert.params, ['2026-03', 1001, null, 1500000]);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('saveCost: 按 (year_month, channel_id) 原子 upsert 运营和人力成本', async () => {
  const { conn, execs } = makeConn(() => []);
  const r = await saveCost(conn, [{ channel_id: 3001, year_month: '2026-03', operations_amount_wan: 50, labor_amount_wan: 20 }]);
  assert.equal(r.written, 1);
  const upsert = execs.find((e) => e.sql.startsWith('INSERT INTO biz_channel_cost_monthly'));
  assert.match(upsert.sql, /operations_amount_yuan, labor_amount_yuan, refund_amount_yuan/);
  assert.match(upsert.sql, /ON DUPLICATE KEY UPDATE operations_amount_yuan = VALUES\(operations_amount_yuan\)/);
  assert.deepEqual(upsert.params, ['2026-03', 3001, 500000, 200000, null]);
});

test('saveCost: 仅编辑运营成本时保留尚未配置的人力成本 NULL', async () => {
  const { conn, execs } = makeConn(() => []);
  await saveCost(conn, [{ channel_id: 3003, year_month: '2026-07', operations_amount_wan: 18, labor_amount_wan: null }]);
  const upsert = execs.find((entry) => /INSERT INTO biz_channel_cost_monthly/.test(entry.sql));
  assert.deepEqual(upsert.params, ['2026-07', 3003, 180000, null, null]);
});

test('saveCost: 新增渠道后映射临时 channel_id 再写成本', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT channel_id FROM dim_channel') return [{ channel_id: 3001 }];
    return [];
  });
  const r = await saveCost(
    conn,
    [{ channel_id: 'new-channel-5', year_month: '2026-03', operations_amount_wan: 12, labor_amount_wan: 4, refund_amount_wan: 2 }],
    [{ channel_id: 'new-channel-5', channel_name: '新增渠道 5', parent_id: '', is_enabled: 1 }],
  );
  assert.equal(r.written, 2);
  const channelInsert = execs.find((e) => e.sql.startsWith('INSERT INTO dim_channel '));
  assert.ok(channelInsert);
  assert.deepEqual(channelInsert.params, ['新增渠道 5', null, 1]);
  const costInsert = execs.find((e) => e.sql.startsWith('INSERT INTO biz_channel_cost_monthly'));
  assert.ok(costInsert);
  assert.deepEqual(costInsert.params, ['2026-03', 3100, 120000, 40000, 20000]);
});

test('saveCost: 删除渠道会停用渠道并清理当前年份成本', async () => {
  const { conn, execs } = makeConn(() => []);
  const r = await saveCost(conn, [], [], ['3002'], 2026);
  assert.equal(r.deleted, 2);
  const channelUpdate = execs.find((e) => e.sql.startsWith('UPDATE dim_channel SET is_enabled'));
  assert.ok(channelUpdate);
  assert.deepEqual(channelUpdate.params, [3002]);
  const costDelete = execs.find((e) => e.sql.startsWith('DELETE FROM biz_channel_cost_monthly'));
  assert.ok(costDelete);
  assert.deepEqual(costDelete.params, [3002, '2026-%']);
});

test('saveCost: 渠道仍被事实引用时禁止删除', async () => {
  const { conn, execs } = makeConn((sql) => sql.includes('AS is_referenced') ? [{ is_referenced: 1 }] : []);
  const result = await saveCost(conn, [], [], ['3002'], 2026);
  assert.equal(result.deleted, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /保留历史归因/);
  assert.equal(execs.some((entry) => /^UPDATE dim_channel|^DELETE FROM biz_channel_cost_monthly/.test(entry.sql)), false);
});

test('saveLabor: 按 (year_month, cost_type) 原子 upsert amount_yuan', async () => {
  const { conn, execs } = makeConn(() => []);
  await saveLabor(conn, [{ cost_type: 'marketing', year_month: '2026-03', amount_wan: 53 }]);
  const upsert = execs.find((e) => e.sql.startsWith('INSERT INTO biz_labor_cost_monthly'));
  assert.ok(upsert);
  assert.match(upsert.sql, /ON DUPLICATE KEY UPDATE amount_yuan = VALUES\(amount_yuan\)/);
  assert.deepEqual(upsert.params, ['2026-03', 'marketing', 530000]);
});

test('saveLabor: 销售部人力由四个渠道汇总，不允许单独落库', async () => {
  const { conn, execs } = makeConn(() => []);
  const result = await saveLabor(conn, [{ cost_type: 'sales', year_month: '2026-03', amount_wan: 53 }]);
  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.equal(execs.some((e) => e.sql.startsWith('INSERT INTO biz_labor_cost_monthly')), false);
});

test('saveLabor: INSERT 依赖自增 labor_cost_id', async () => {
  const { conn, execs } = makeConn(() => []);
  await saveLabor(conn, [{ cost_type: 'marketing', year_month: '2026-04', amount_wan: 27 }]);
  const ins = execs.find((e) => e.sql.startsWith('INSERT'));
  assert.ok(ins);
  assert.match(ins.sql, /INSERT INTO biz_labor_cost_monthly \(`year_month`, cost_type, amount_yuan\)/);
});

test('saveOrg: UPDATE 只写 department_id/channel_key/is_sales/is_enabled，不碰 external_bi_user_id；跳过合成部门', async () => {
  const { conn, execs } = makeConn(() => [
    { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
  ]);
  const r = await saveOrg(conn, [
    { staff_id: 2001, department_id: '1002', is_sales: true, is_enabled: false },
    { staff_id: 2002, department_id: 'new-dept-1', is_sales: false, is_enabled: true },
  ]);
  assert.equal(r.written, 1);
  assert.equal(r.skipped, 1);
  const update = execs.find((e) => e.sql.startsWith('UPDATE'));
  assert.ok(update);
  assert.match(update.sql, /SET department_id = \?, channel_key = \?, is_sales = \?, is_enabled = \? WHERE staff_id = \?/);
  assert.doesNotMatch(update.sql, /external_bi_user_id/);
  assert.deepEqual(update.params, ['1002', 'online', 1, 0, 2001]);
});

test('saveOrg: 新增组织后映射临时 department_id 给人员', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'online-sales', parent_id: null }];
    }
    return [];
  });
  const r = await saveOrg(
    conn,
    [{ staff_id: 2001, department_id: 'new-dept-1', is_sales: true, is_enabled: true }],
    [{ department_id: 'new-dept-1', department_name: '新销售组', parent_id: '1001', is_enabled: 1 }],
  );
  assert.equal(r.written, 2);
  const deptInsert = execs.find((e) => e.sql.startsWith('INSERT INTO dim_department'));
  assert.ok(deptInsert);
  assert.deepEqual(deptInsert.params, ['新销售组', '1001', 1]);
  const staffUpdate = execs.find((e) => e.sql.startsWith('UPDATE dim_staff'));
  assert.equal(staffUpdate.params[0], '1100');
  assert.equal(staffUpdate.params[1], 'online');
});

test('saveOrg: 转非销售或清空组织时清空 channel_key', async () => {
  const { conn, execs } = makeConn(() => [
    { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
  ]);
  const r = await saveOrg(conn, [
    { staff_id: 2001, department_id: '1002', is_sales: false, is_enabled: true },
  ]);

  assert.equal(r.written, 1);
  const update = execs.find((e) => e.sql.startsWith('UPDATE dim_staff'));
  assert.deepEqual(update.params, ['1002', null, 0, 1, 2001]);
});

test('saveChannel: 来源按 source_code 原子 upsert', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('SELECT channel_id FROM dim_channel')) return [{ channel_id: 3001 }];
    return [];
  });
  const r = await saveChannel(conn, [{ source_code: '1001', source_name: '百度搜索改', channel_id: '3001', is_excluded: 1 }], []);
  assert.equal(r.written, 1);
  const upsert = execs.find((e) => e.sql.startsWith('INSERT INTO dim_channel_source'));
  assert.ok(upsert);
  assert.match(upsert.sql, /ON DUPLICATE KEY UPDATE[\s\S]*source_name = VALUES\(source_name\)/);
  assert.deepEqual(upsert.params, ['1001', '百度搜索改', '3001', 1]);
});

test('saveChannel: 新来源 INSERT 依赖数据库自增 source_id', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('SELECT channel_id FROM dim_channel')) return [{ channel_id: 3001 }];
    return [];
  });
  const r = await saveChannel(conn, [{ source_code: '9001', source_name: '新增来源 1', channel_id: '3001', is_excluded: 0 }], []);
  assert.equal(r.written, 1);
  const ins = execs.find((e) => e.sql.startsWith('INSERT INTO dim_channel_source'));
  assert.ok(ins);
  assert.doesNotMatch(ins.sql, /source_id/);
  assert.deepEqual(ins.params, ['9001', '新增来源 1', '3001', 0]);
});

test('saveChannel: 删除走 DELETE WHERE source_code = ?，空/null 跳过', async () => {
  const { conn, execs } = makeConn(() => []);
  const r = await saveChannel(conn, [], ['9999', '', null]);
  const dels = execs.filter((e) => e.sql.startsWith('DELETE'));
  // '9999' 删除；'' 与 null 被 String(code||'') 规约为空后 continue 跳过
  assert.equal(dels.length, 1);
  assert.match(dels[0].sql, /DELETE FROM dim_channel_source WHERE source_code = \?/);
  assert.equal(dels[0].params[0], '9999');
  assert.equal(r.deleted, 1);
});

test('saveChannel: 来源仍被订单事实引用时禁止删除', async () => {
  const { conn, execs } = makeConn((sql) => sql.includes('AS is_referenced') ? [{ is_referenced: 1 }] : []);
  const result = await saveChannel(conn, [], ['9999']);
  assert.equal(result.deleted, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /保留历史归因/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('DELETE FROM dim_channel_source')), false);
});

test('saveChannel: 合成大类 channel_id 被跳过', async () => {
  const { conn, execs } = makeConn(() => [{ channel_id: 3001 }]); // dim_channel 只含 3001
  const r = await saveChannel(conn, [{ source_code: '1001', source_name: 'n', channel_id: 'new-channel-1', is_excluded: 0 }], []);
  assert.equal(r.written, 0);
  assert.equal(r.skipped, 1);
  assert.equal(execs.length, 0);
});

test('saveChannel: 新增渠道大类后映射临时 channel_id 给来源', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT channel_id FROM dim_channel') return [{ channel_id: 3001 }];
    return [];
  });
  const r = await saveChannel(
    conn,
    [{ source_code: '9002', source_name: '新大类来源', channel_id: 'new-channel-1', is_excluded: 0 }],
    [],
    [{ channel_id: 'new-channel-1', channel_name: '新渠道', parent_id: '', is_enabled: 1 }],
  );
  assert.equal(r.written, 2);
  const groupInsert = execs.find((e) => e.sql.startsWith('INSERT INTO dim_channel '));
  assert.ok(groupInsert);
  assert.deepEqual(groupInsert.params, ['新渠道', null, 1]);
  const sourceInsert = execs.find((e) => e.sql.startsWith('INSERT INTO dim_channel_source'));
  assert.equal(sourceInsert.params[2], '3100');
});

test('saveChannel: 删除渠道大类会停用渠道并排除解绑来源', async () => {
  const { conn, execs } = makeConn(() => []);
  const r = await saveChannel(conn, [], [], [], ['3002']);
  assert.equal(r.deleted, 3);
  const sourceUpdate = execs.find((e) => e.sql.startsWith('UPDATE dim_channel_source SET channel_id = NULL'));
  assert.ok(sourceUpdate);
  assert.deepEqual(sourceUpdate.params, [3002]);
  const channelUpdate = execs.find((e) => e.sql.startsWith('UPDATE dim_channel SET is_enabled'));
  assert.ok(channelUpdate);
  assert.deepEqual(channelUpdate.params, [3002]);
});

test('saveChannel: 渠道大类仍被事实引用时禁止停用和解绑来源', async () => {
  const { conn, execs } = makeConn((sql) => sql.includes('AS is_referenced') ? [{ is_referenced: 1 }] : []);
  const result = await saveChannel(conn, [], [], [], ['3002']);
  assert.equal(result.deleted, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /保留历史归因/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('UPDATE dim_channel_source')), false);
});

test('maintenanceWriteStatus: rollback and zero-write errors are non-200', () => {
  assert.equal(maintenanceWriteStatus({ failed: true, statusCode: 500, written: 0, deleted: 0 }), 500);
  assert.equal(maintenanceWriteStatus({ written: 0, deleted: 0, errors: [{ message: '跳过' }] }), 422);
  assert.equal(maintenanceWriteStatus({ written: 1, deleted: 0, errors: [] }), 200);
});
