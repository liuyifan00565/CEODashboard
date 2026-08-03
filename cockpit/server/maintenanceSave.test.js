import assert from 'node:assert/strict';
import test from 'node:test';

import {
  saveTarget,
  saveCost,
  saveLabor,
  saveOrg,
  saveChannel,
  saveDelivery,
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
      if (/^INSERT INTO dim_staff\b/i.test(normalized)) return [{ insertId: 2100 }];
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
  assert.ok(upsert, '应有 INSERT ... ON CONFLICT DO UPDATE');
  assert.match(upsert.sql, /ON CONFLICT \(year_month, department_target_scope_id\) DO UPDATE SET[\s\S]*channel_id = EXCLUDED\.channel_id[\s\S]*target_amount_yuan = EXCLUDED\.target_amount_yuan/);
  assert.doesNotMatch(upsert.sql.split('DO UPDATE SET')[1], /target_opening_count|target_order_count/);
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
  assert.match(ins.sql, /ON CONFLICT \(year_month, department_target_scope_id\) DO UPDATE SET/);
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
  assert.match(insert.sql, /ON CONFLICT \(year_month, department_id\) DO UPDATE SET[\s\S]*recovered_amount_yuan = EXCLUDED\.recovered_amount_yuan/);
  assert.doesNotMatch(insert.sql.split('DO UPDATE SET')[1], /actual_opening_count|order_count/);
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
  assert.doesNotMatch(insert.sql.split('DO UPDATE SET')[1], /actual_opening_count|order_count/);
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
  const targetOpening = execs.find((entry) => /target_opening_count = EXCLUDED\.target_opening_count/.test(entry.sql));
  const targetOrder = execs.find((entry) => /target_order_count = EXCLUDED\.target_order_count/.test(entry.sql));
  const actualWrite = execs.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.deepEqual(targetOpening.params, ['2026-03', 1002, 3001, 12, 0]);
  assert.deepEqual(targetOrder.params, ['2026-03', 1002, 3001, 0, 20]);
  assert.deepEqual(actualWrite.params, ['2026-03', 1002, 3001, '500000.00', 9, 16]);
  assert.match(actualWrite.sql, /actual_opening_count = EXCLUDED\.actual_opening_count/);
  assert.match(actualWrite.sql, /order_count = EXCLUDED\.order_count/);
  assert.doesNotMatch(actualWrite.sql.split('DO UPDATE SET')[1], /recovered_amount_yuan/);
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

test('saveTarget: CRM-owned future target and not-yet-due actual are both rejected', async () => {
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

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 2);
  assert.match(result.errors[0].message, /CRM 统一提供/);
  assert.match(result.errors[1].message, /D-1 报告月 2026-07/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO biz_target_monthly')), false);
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
  // 退款冲减由统一退款事实驱动，成本保存不再触碰 refund_amount_yuan。
  assert.match(upsert.sql, /operations_amount_yuan, labor_amount_yuan\)/);
  assert.doesNotMatch(upsert.sql, /refund_amount_yuan/);
  assert.match(upsert.sql, /ON CONFLICT \(year_month, channel_id\) DO UPDATE SET operations_amount_yuan = EXCLUDED\.operations_amount_yuan/);
  assert.deepEqual(upsert.params, ['2026-03', 3001, 500000, 200000]);
});

test('saveCost: 仅编辑运营成本时保留尚未配置的人力成本 NULL', async () => {
  const { conn, execs } = makeConn(() => []);
  await saveCost(conn, [{ channel_id: 3003, year_month: '2026-07', operations_amount_wan: 18, labor_amount_wan: null }]);
  const upsert = execs.find((entry) => /INSERT INTO biz_channel_cost_monthly/.test(entry.sql));
  assert.deepEqual(upsert.params, ['2026-07', 3003, 180000, null]);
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
  // 传入的 refund_amount_wan 被忽略：退款冲减不再经成本保存落库。
  assert.deepEqual(costInsert.params, ['2026-03', 3100, 120000, 40000]);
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
  assert.match(upsert.sql, /ON CONFLICT \(year_month, cost_type\) DO UPDATE SET amount_yuan = EXCLUDED\.amount_yuan/);
  assert.deepEqual(upsert.params, ['2026-03', 'marketing', 530000]);
});

test('saveLabor: 销售部人力由四个渠道汇总，不允许单独落库', async () => {
  const { conn, execs } = makeConn(() => []);
  const result = await saveLabor(conn, [{ cost_type: 'sales', year_month: '2026-03', amount_wan: 53 }]);
  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.equal(execs.some((e) => e.sql.startsWith('INSERT INTO biz_labor_cost_monthly')), false);
});

test('saveLabor: 交付部人力成本可独立维护，销售汇总仍保持只读', async () => {
  const { conn, execs } = makeConn(() => []);
  const result = await saveLabor(conn, [
    { cost_type: 'delivery', year_month: '2026-07', amount_wan: 31.5 },
    { cost_type: 'sales', year_month: '2026-07', amount_wan: 99 },
  ]);

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  const writes = execs.filter((entry) => entry.sql.startsWith('INSERT INTO biz_labor_cost_monthly'));
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].params, ['2026-07', 'delivery', 315000]);
  assert.match(result.errors[0].message, /销售汇总只读/);
});

test('saveLabor: INSERT 依赖自增 labor_cost_id', async () => {
  const { conn, execs } = makeConn(() => []);
  await saveLabor(conn, [{ cost_type: 'marketing', year_month: '2026-04', amount_wan: 27 }]);
  const ins = execs.find((e) => e.sql.startsWith('INSERT'));
  assert.ok(ins);
  assert.match(ins.sql, /INSERT INTO biz_labor_cost_monthly \(year_month, cost_type, amount_yuan\)/);
});

test('saveOrg: 未改变部门与销售角色时不重算 channel_key，且不碰 external_bi_user_id', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1002, department_code: 'online-sales', parent_id: 1001 }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) {
      return [{ staff_id: 2001, department_id: 1002, channel_key: 'online', is_sales: 1, is_delivery: 0, is_success: 0, is_enabled: 1 }];
    }
    return [];
  });
  const r = await saveOrg(conn, [
    { staff_id: 2001, department_id: '1002', is_sales: true, is_enabled: false },
    { staff_id: 2002, department_id: 'new-dept-1', is_sales: false, is_enabled: true },
  ]);
  assert.equal(r.written, 1);
  assert.equal(r.skipped, 1);
  const update = execs.find((e) => e.sql.startsWith('UPDATE'));
  assert.ok(update);
  assert.match(update.sql, /SET department_id = \?, is_sales = \?, is_enabled = \? WHERE staff_id = \?/);
  assert.doesNotMatch(update.sql, /channel_key/);
  assert.doesNotMatch(update.sql, /external_bi_user_id/);
  assert.deepEqual(update.params, ['1002', 1, 0, 2001]);
});

test('saveOrg: 只改姓名时保留无法由当前部门映射出的既有 channel_key', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1009, department_code: 'custom-sales', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) {
      return [{
        staff_id: 2009,
        staff_code: 'S-2009',
        staff_name: '旧姓名',
        department_id: 1009,
        channel_key: 'partner-custom',
        is_sales: 1,
        is_delivery: 0,
        is_success: 0,
        is_enabled: 1,
      }];
    }
    return [];
  });

  const result = await saveOrg(conn, [{
    staff_id: 2009,
    staff_name: '新姓名',
    department_id: 1009,
    is_sales: 1,
    is_delivery: 0,
    is_success: 0,
    is_enabled: 1,
  }]);

  assert.equal(result.written, 1);
  const update = execs.find((entry) => entry.sql.startsWith('UPDATE dim_staff'));
  assert.doesNotMatch(update.sql, /channel_key/);
  assert.equal(update.params.includes('partner-custom'), false);
});

test('saveOrg: 新增组织后映射临时 department_id 给人员', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'online-sales', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) {
      return [{ staff_id: 2001, department_id: 1001, is_sales: 1, is_delivery: 0, is_success: 0, is_enabled: 1 }];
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
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1002, department_code: 'online-sales', parent_id: 1001 }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) {
      return [{ staff_id: 2001, department_id: 1002, is_sales: 1, is_delivery: 0, is_success: 0, is_enabled: 1 }];
    }
    return [];
  });
  const r = await saveOrg(conn, [
    { staff_id: 2001, department_id: '1002', is_sales: false, is_enabled: true },
  ]);

  assert.equal(r.written, 1);
  const update = execs.find((e) => e.sql.startsWith('UPDATE dim_staff'));
  assert.deepEqual(update.params, ['1002', null, 0, 1, 2001]);
});

test('saveOrg: 新增组织使用 UI 提交的合法唯一 department_code', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) return [];
    return [];
  });

  const result = await saveOrg(conn, [], [{
    department_id: 'new-dept-1',
    department_code: 'delivery-success',
    department_name: '交付成功部',
    parent_id: 1001,
    is_enabled: 1,
  }]);

  assert.equal(result.written, 1);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO dim_department'));
  assert.deepEqual(insert.params, ['delivery-success', '交付成功部', '1001', 1]);
  assert.equal(execs.some((entry) => entry.sql === 'UPDATE dim_department SET department_code = ? WHERE department_id = ?'), false);
});

test('saveOrg: 新增组织拒绝非法或重复 department_code', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) return [];
    return [];
  });

  const result = await saveOrg(conn, [], [
    { department_id: 'new-dept-1', department_code: '总部 销售', department_name: '非法编码', parent_id: 1001 },
    { department_id: 'new-dept-2', department_code: 'HEADQUARTERS', department_name: '重复编码', parent_id: 1001 },
  ]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 2);
  assert.match(result.errors[0].message, /只能包含/);
  assert.match(result.errors[1].message, /已存在/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO dim_department')), false);
});

test('saveOrg: 可编辑部门及人员完整主数据，绩效字段保持只读且不改历史事实', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) {
      return [{
        staff_id: 2001,
        staff_code: 'S-OLD',
        staff_name: '旧姓名',
        department_id: 1002,
        channel_key: 'online',
        is_sales: 1,
        is_delivery: 0,
        is_success: 0,
        is_enabled: 1,
      }];
    }
    return [];
  });

  const result = await saveOrg(conn, [{
    staff_id: 2001,
    staff_code: 'S-NEW',
    staff_name: '新姓名',
    department_id: 1002,
    is_sales: 1,
    is_delivery: 1,
    is_success: 1,
    is_enabled: 1,
    salesOrderCount: 999,
    salesRecoveredWan: 999,
    deliveryOrderCount: 999,
    deliveryValueWan: 999,
  }], [{
    department_id: 1002,
    department_name: '线上业务部',
    parent_id: 1001,
    is_enabled: 1,
  }]);

  assert.equal(result.written, 2);
  const departmentUpdate = execs.find((entry) => entry.sql.startsWith('UPDATE dim_department SET department_name'));
  assert.deepEqual(departmentUpdate.params, ['线上业务部', '1001', 1, 1002]);
  const staffUpdate = execs.find((entry) => entry.sql.startsWith('UPDATE dim_staff'));
  assert.match(staffUpdate.sql, /is_delivery = \?/);
  assert.match(staffUpdate.sql, /is_success = \?/);
  assert.match(staffUpdate.sql, /staff_code = \?/);
  assert.match(staffUpdate.sql, /staff_name = \?/);
  assert.doesNotMatch(staffUpdate.sql, /salesOrderCount|salesRecoveredWan|deliveryOrderCount|deliveryValueWan/);
  assert.equal(execs.some((entry) => /UPDATE fact_|INSERT INTO fact_/.test(entry.sql)), false);
});

test('saveOrg: 可新增带完整角色的人员并复用新增部门临时 ID', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) return [];
    return [];
  });

  const result = await saveOrg(conn, [{
    staff_id: 'new-staff-1',
    staff_code: 'DEL-CS-01',
    staff_name: '新增同事',
    department_id: 'new-dept-1',
    is_sales: 0,
    is_delivery: 1,
    is_success: 1,
    is_enabled: 1,
  }], [{ department_id: 'new-dept-1', department_name: '交付与成功部', parent_id: 1001, is_enabled: 1 }]);

  assert.equal(result.written, 2);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO dim_staff'));
  assert.deepEqual(insert.params, ['DEL-CS-01', '新增同事', '1100', null, 0, 1, 1, 1]);
  assert.doesNotMatch(insert.sql, /staff_id/);
});

test('saveOrg: 不存在的稳定人员主键不会被误报为已写入', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    return [];
  });

  const result = await saveOrg(conn, [{
    staff_id: 9999,
    staff_name: '不存在人员',
    department_id: 1001,
    is_enabled: 1,
  }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /人员不存在/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('UPDATE dim_staff')), false);
});

test('saveOrg: 新增人员未提供编码时自动生成 staff_<ID> 稳定编码', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [{ department_id: 1002, department_code: 'online-sales', parent_id: null }];
    }
    if (sql.startsWith('SELECT staff_id, staff_code')) return [];
    return [];
  });

  const result = await saveOrg(conn, [{
    staff_id: 'new-staff-1',
    staff_name: '免编码新增',
    department_id: 1002,
    is_sales: 1,
    is_enabled: 1,
  }], []);

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 0);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO dim_staff'));
  assert.match(insert.sql, /CONCAT\('pending_', REPLACE\(gen_random_uuid\(\)::text, '-', ''\)\)/);
  const codeUpdate = execs.find((entry) => entry.sql === 'UPDATE dim_staff SET staff_code = ? WHERE staff_id = ?');
  assert.ok(codeUpdate, '自动生成后应回写 staff_<ID> 稳定编码');
  assert.deepEqual(codeUpdate.params, ['staff_2100', '2100']);
});

test('saveDelivery: 更新/新增订单并新增工程师月目标', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    if (sql.includes('WHERE delivery_order_id = ?')) {
      return [{ delivery_order_id: 910001, record_uid: '00000000-0000-4000-8000-000000009101', delivery_order_code: 'DEL-001', delivery_date: '2026-07-01', knowledge_base_configured: 0 }];
    }
    if (sql.startsWith('SELECT delivery_order_id FROM fact_delivery_order WHERE delivery_order_code')) return [];
    if (sql.startsWith('SELECT record_uid FROM fact_delivery_order WHERE delivery_order_code')) {
      return [{ record_uid: '00000000-0000-4000-8000-000000009102' }];
    }
    return [];
  });

  const result = await saveDelivery(conn, {
    orders: [{
      deliveryId: '910001',
      deliveryCode: 'DEL-001',
      deliveryDate: '2026-07-08',
      engineerId: '2101',
      customerName: '甲客户',
      orderValueWan: 12.34,
      knowledgebaseConfig: true,
    }, {
      deliveryId: 'new-delivery-1',
      deliveryCode: 'DEL-002',
      deliveryDate: '2026-07-09',
      engineerId: '2101',
      customerName: '乙客户',
      orderValueWan: 8,
      knowledgebaseConfig: false,
    }],
    targets: [{ yearMonth: '2026-07', engineerId: '2101', targetOrders: 18 }],
  }, { year: 2026 });

  assert.equal(result.written, 3);
  assert.equal(result.skipped, 0);
  const update = execs.find((entry) => entry.sql.startsWith('UPDATE fact_delivery_order'));
  assert.deepEqual(update.params, ['2026-07-08', '2101', '甲客户', 123400, 1, '910001']);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO fact_delivery_order'));
  assert.deepEqual(insert.params, ['DEL-002', '2026-07-09', '2101', '乙客户', 80000, 0]);
  const target = execs.find((entry) => entry.sql.startsWith('INSERT INTO biz_delivery_target_monthly'));
  assert.doesNotMatch(target.sql, /ON DUPLICATE KEY UPDATE/);
  assert.deepEqual(target.params, ['2026-07', '2101', 18]);
  const headReset = execs.find((entry) => entry.sql.startsWith('UPDATE business_daily_record_head h'));
  assert.match(headReset.sql, /current_hash = NULL/);
  assert.deepEqual(headReset.params, [
    'delivery_order',
    'business',
    '00000000-0000-4000-8000-000000009101',
    '00000000-0000-4000-8000-000000009102',
  ]);
  assert.ok(execs.some((entry) => entry.sql.startsWith('INSERT INTO business_daily_dataset_state')));
});

test('saveDelivery: 正式维护写单后原子 supersede 待同步修正并重置旧 head 哈希', async () => {
  const recordUid = '00000000-0000-4000-8000-000000009111';
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    if (sql.includes('WHERE delivery_order_id = ?')) {
      return [{ delivery_order_id: 910001, record_uid: recordUid, delivery_order_code: 'DEL-001', delivery_date: '2026-07-01', knowledge_base_configured: 1 }];
    }
    if (sql.startsWith('SELECT CAST(item.item_id AS TEXT)')) {
      return [{ item_id: 7001, change_set_id: 701, dataset_key: 'delivery_order', record_uid: recordUid }];
    }
    return [];
  });

  const result = await saveDelivery(conn, { orders: [{
    deliveryId: 910001,
    deliveryCode: 'DEL-001',
    deliveryDate: '2026-07-08',
    engineerId: 2101,
    customerName: '维护覆盖客户',
    orderValueWan: 2,
    knowledgebaseConfig: true,
  }] }, { year: 2026, actorUserId: '501' });

  assert.equal(result.written, 1);
  const factIndex = execs.findIndex((entry) => entry.sql.startsWith('UPDATE fact_delivery_order'));
  const itemIndex = execs.findIndex((entry) => entry.sql.startsWith('UPDATE business_daily_change_item'));
  const headIndex = execs.findIndex((entry) => entry.sql.startsWith('UPDATE business_daily_record_head h'));
  assert.ok(factIndex >= 0 && factIndex < itemIndex && itemIndex < headIndex);
  assert.deepEqual(execs[itemIndex].params, ['maintenance-delivery', '501', null, '7001']);
  assert.match(execs[headIndex].sql, /version = h\.version \+ 1/);
  assert.match(execs[headIndex].sql, /current_hash = NULL/);
  assert.match(execs[headIndex].sql, /last_change_set_id = NULL/);
});

test('saveDelivery: 已有月目标按 delivery_target_id 原位 UPDATE 月份与工程师', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [
        { staff_id: 2101, staff_name: '陈晨' },
        { staff_id: 2102, staff_name: '赵晴' },
      ];
    }
    if (sql.includes('FROM biz_delivery_target_monthly') && sql.includes('WHERE delivery_target_id = ?')) {
      return [{ delivery_target_id: 7001, year_month: '2026-06', engineer_id: 2101 }];
    }
    return [];
  });

  const result = await saveDelivery(conn, { targets: [{
    deliveryTargetId: 7001,
    yearMonth: '2026-07',
    engineerId: 2102,
    targetOrders: 20,
  }] }, { year: 2026 });

  assert.equal(result.written, 1);
  const update = execs.find((entry) => entry.sql.startsWith('UPDATE biz_delivery_target_monthly'));
  assert.deepEqual(update.params, ['2026-07', '2102', 20, 7001]);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO biz_delivery_target_monthly')), false);
});

test('saveDelivery: 月目标改键与其他稳定 ID 冲突时拒绝且不遗留旧/新双行', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    if (sql.includes('FROM biz_delivery_target_monthly') && sql.includes('WHERE delivery_target_id = ?')) {
      return [{ delivery_target_id: 7001, year_month: '2026-06', engineer_id: 2101 }];
    }
    if (sql.includes('WHERE year_month = ? AND engineer_id = ?')) {
      return [{ delivery_target_id: 7002 }];
    }
    return [];
  });

  const result = await saveDelivery(conn, { targets: [{
    deliveryTargetId: 7001,
    yearMonth: '2026-07',
    engineerId: 2101,
    targetOrders: 20,
  }] }, { year: 2026 });

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /已有交付目标/);
  assert.equal(execs.some((entry) => /^(UPDATE|INSERT INTO) biz_delivery_target_monthly/.test(entry.sql)), false);
});

test('saveDelivery: 缺失或非法维护年份在任何查询和写入前拒绝', async () => {
  const { conn, execs } = makeConn(() => []);
  await assert.rejects(
    () => saveDelivery(conn, { targets: [] }, { year: '' }),
    (error) => error?.code === 'DELIVERY_MAINTENANCE_YEAR_INVALID' && error?.statusCode === 400,
  );
  assert.deepEqual(execs, []);
});

test('saveDelivery: 稳定订单/目标 ID 不得从其他年份越权迁入所选年份', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    if (sql.includes('WHERE delivery_order_id = ?')) {
      return [{ delivery_order_id: 910001, delivery_date: '2025-12-31', delivery_order_code: 'DEL-001' }];
    }
    if (sql.includes('FROM biz_delivery_target_monthly') && sql.includes('WHERE delivery_target_id = ?')) {
      return [{ delivery_target_id: 7001, year_month: '2025-12', engineer_id: 2101 }];
    }
    return [];
  });

  const result = await saveDelivery(conn, {
    orders: [{
      deliveryId: 910001,
      deliveryCode: 'DEL-001',
      deliveryDate: '2026-01-01',
      engineerId: 2101,
      orderValueWan: 1,
    }],
    targets: [{ deliveryTargetId: 7001, yearMonth: '2026-01', engineerId: 2101, targetOrders: 1 }],
  }, { year: 2026 });

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 2);
  assert.equal(result.errors.every((error) => /拒绝跨年编辑/.test(error.message)), true);
  assert.equal(execs.some((entry) => /fact_delivery_order|biz_delivery_target_monthly/.test(entry.sql)), false);
});

test('saveDelivery: 稳定编码、维护年份、交付角色和目标整数均受校验', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    if (sql.includes('WHERE delivery_order_id = ?')) {
      return [{ delivery_order_id: 910001, delivery_order_code: 'DEL-001', delivery_date: '2026-07-01', knowledge_base_configured: 1 }];
    }
    return [];
  });

  const result = await saveDelivery(conn, {
    orders: [{
      deliveryId: 910001,
      deliveryCode: 'CHANGED',
      deliveryDate: '2026-07-08',
      engineerId: 2101,
      orderValueWan: 1,
    }, {
      deliveryId: 'new-delivery-2',
      deliveryCode: 'DEL-003',
      deliveryDate: '2027-01-01',
      engineerId: 9999,
      orderValueWan: 1,
    }],
    targets: [{ yearMonth: '2026-07', engineerId: 2101, targetOrders: 1.5 }],
  }, { year: 2026 });

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 3);
  assert.match(result.errors[0].message, /稳定业务键/);
  assert.equal(execs.some((entry) => /^(UPDATE|INSERT INTO) fact_delivery_order/.test(entry.sql)), false);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO biz_delivery_target_monthly')), false);
});

test('saveDelivery: 未来交付实绩禁止写入，但未来月份目标仍可维护', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql === 'SELECT staff_id, staff_name FROM dim_staff WHERE is_delivery = 1 AND is_enabled = 1') {
      return [{ staff_id: 2101, staff_name: '陈晨' }];
    }
    return [];
  });

  const result = await saveDelivery(conn, {
    orders: [{
      deliveryId: 'new-delivery-future',
      deliveryCode: 'DEL-FUTURE',
      deliveryDate: '2026-07-11',
      engineerId: 2101,
      customerName: '未来客户',
      orderValueWan: 1,
    }],
    targets: [{ yearMonth: '2026-08', engineerId: 2101, targetOrders: 8 }],
  }, { year: 2026, now: Date.parse('2026-07-10T08:00:00+08:00') });

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /未来日期不能录入交付实绩/);
  assert.equal(execs.some((entry) => /^(UPDATE|INSERT INTO) fact_delivery_order/.test(entry.sql)), false);
  assert.ok(execs.some((entry) => entry.sql.startsWith('INSERT INTO biz_delivery_target_monthly')));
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
  assert.match(upsert.sql, /ON CONFLICT \(source_code\) DO UPDATE SET[\s\S]*source_name = EXCLUDED\.source_name/);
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
