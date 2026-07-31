import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';

import { handleMaintenanceImportRequest, persistTarget, persistActual, maintenanceImportStatus, resolveMaintenanceActor } from './maintenanceImport.js';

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
      return [{}];
    },
  };
  return { conn, execs };
}

const targetRow = {
  department_name: '线上销售部',
  target_month: '2026-07',
  target_amount_yuan: 100,
  target_opening_count: 10,
  target_order_count: 20,
};

test('persistTarget inserts organization target into biz_target_monthly', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    if (sql.includes('FROM biz_target_monthly')) return [];
    return [];
  });

  const result = await persistTarget(conn, [targetRow]);

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 0);
  assert.deepEqual(result.pendingNewStaff, []);
  assert.deepEqual(result.errors, []);

  const insert = execs.find((e) => e.sql.startsWith('INSERT INTO biz_target_monthly'));
  assert.ok(insert);
  assert.match(insert.sql, /ON CONFLICT \(year_month, department_target_scope_id\) DO UPDATE SET[\s\S]*target_opening_count = EXCLUDED\.target_opening_count/);
  assert.doesNotMatch(insert.sql, /target_id/);
  assert.deepEqual(insert.params, ['2026-07', 1002, 3001, 1000000, 10, 20]);
});

test('persistTarget preserves optional opening/order targets when their Excel cells are blank', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  await persistTarget(conn, [{
    department_name: '线上销售部',
    target_month: '2026-07',
    target_amount_yuan: 100,
    target_opening_count: '',
    target_order_count: undefined,
  }]);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO biz_target_monthly'));
  assert.deepEqual(insert.params, ['2026-07', 1002, 3001, 1000000]);
  assert.doesNotMatch(insert.sql.split('DO UPDATE SET')[1], /target_opening_count|target_order_count/);
});

test('persistTarget rejects unknown organization', async () => {
  const { conn, execs } = makeConn(() => []);

  const result = await persistTarget(conn, [targetRow]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].field, 'department_name');
  assert.equal(execs.length, 0);
});

test('persistActual atomically upserts organization actual completion into monthly override', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
    actual_opening_count: 7,
    order_count: 12,
  }]);

  assert.equal(result.written, 1);
  assert.equal(result.skipped, 0);
  assert.deepEqual(result.errors, []);

  const insert = execs.find((e) => e.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.ok(insert);
  assert.match(insert.sql, /ON CONFLICT \(year_month, department_id\) DO UPDATE SET/);
  assert.deepEqual(insert.params, ['2026-07', 1002, 3001, 885000, 7, 12]);
  const invalidation = execs.find((entry) => entry.sql.startsWith('INSERT INTO business_daily_dataset_state'));
  assert.deepEqual(invalidation.params, ['revenue_daily', 'business']);
});

test('persistActual rejects completed amount below all sales recovery in the channel', async () => {
  const { conn, execs } = makeConn((sql, params) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    if (sql.includes('AS sales_recovery_floor_yuan')) {
      assert.deepEqual(params, ['2026-07', '2026-07', 3001]);
      return [{ sales_recovery_floor_yuan: '900000.50' }];
    }
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 90,
    actual_opening_count: 7,
    order_count: 12,
  }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /销售人员回款合计为 90\.0001 万/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('persistActual rejects actual months after the D-1 report month', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) {
      return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    }
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-08',
    recovered_amount_yuan: 88.5,
  }], { now: Date.parse('2026-07-17T04:00:00.000Z') });

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /D-1 报告月 2026-07/);
  assert.equal(execs.length, 0);
});

test('persistActual rejects imports that authoritative company facts would ignore', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('FROM v_revenue_gross_canonical')) return [{ source_kind: 'company_monthly' }];
    return [];
  });
  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
    actual_opening_count: 7,
    order_count: 12,
  }]);
  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /不会被看板采用/);
  assert.equal(execs.length, 0);
});

test('persistActual imports writable amount while preserving authoritative opening/order facts', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('COUNT(*) AS source_row_count')) {
      return [{ source_row_count: 4, recovered_amount_yuan: '730000.00', actual_opening_count: 5, order_count: 6 }];
    }
    if (sql.includes('FROM v_revenue_gross_canonical')) return [{ source_kind: 'daily' }];
    if (sql.includes('FROM fact_opening_account_daily')) return [{ has_facts: 1 }];
    if (sql.includes('FROM fact_revenue_order')) return [{ has_facts: 1 }];
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });
  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
    actual_opening_count: 7,
    order_count: 12,
  }]);
  assert.equal(result.written, 1);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /开户日事实/);
  assert.match(result.errors[0].message, /真实订单明细/);
  const insert = execs.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override'));
  assert.deepEqual(insert.params, ['2026-07', 1002, 3001, 885000, 5, 6]);
  assert.doesNotMatch(insert.sql.split('DO UPDATE SET')[1], /actual_opening_count|order_count/);
});

test('persistActual rejects a first partial Excel actual row without an authoritative daily baseline', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql === 'SELECT department_id, department_code, parent_id FROM dim_department') {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
  }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /无法从当前权威日报取得/);
  assert.equal(execs.some((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_monthly_override')), false);
});

test('persistActual never alters schema during a business request', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) return [{ id: 1002, name: '线上销售部', department_code: 'online-sales', parent_id: 1001 }];
    if (sql.includes('COUNT(*) AS source_row_count')) {
      return [{ source_row_count: 1, recovered_amount_yuan: '100000.00', actual_opening_count: 2, order_count: 3 }];
    }
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [
        { department_id: 1001, department_code: 'headquarters', parent_id: null },
        { department_id: 1002, department_code: 'online-sales', parent_id: 1001 },
      ];
    }
    if (sql.includes('FROM dim_channel')) return [{ id: 3001 }];
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '线上销售部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
  }]);

  assert.equal(result.written, 1);
  assert.equal(execs.some((e) => /ALTER TABLE/i.test(e.sql)), false);
});

test('persistActual skips parent organization without one enabled channel', async () => {
  const { conn, execs } = makeConn((sql) => {
    if (sql.includes('FROM dim_department WHERE department_name')) {
      return [{ id: 1001, name: '总部', department_code: 'headquarters', parent_id: null }];
    }
    if (sql.includes('SELECT department_id, department_code, parent_id FROM dim_department')) {
      return [{ department_id: 1001, department_code: 'headquarters', parent_id: null }];
    }
    return [];
  });

  const result = await persistActual(conn, [{
    department_name: '总部',
    actual_month: '2026-07',
    recovered_amount_yuan: 88.5,
  }]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.equal(result.errors[0].field, 'department_name');
  assert.match(result.errors[0].message, /无法唯一映射到启用经营渠道/);
  assert.equal(execs.length, 0);
});

test('maintenanceImportStatus: rollback and zero-write imports are non-200', () => {
  assert.equal(maintenanceImportStatus({ failed: true, statusCode: 500, written: 0 }), 500);
  assert.equal(maintenanceImportStatus({ written: 0, createdStaff: 0, errors: [{ message: '全部跳过' }] }), 422);
  assert.equal(maintenanceImportStatus({ written: 2, createdStaff: 0 }), 200);
  assert.equal(maintenanceImportStatus({
    imports: [
      { written: 1 },
      { failed: true, statusCode: 500, written: 0 },
    ],
    written: 1,
  }), 500);
  assert.equal(maintenanceImportStatus({
    imports: [
      { written: 1 },
      { written: 0, errors: [] },
      { written: 0, errors: [] },
    ],
    written: 1,
    createdStaff: 0,
  }), 200);
});

test('resolveMaintenanceActor uses only the authenticated user and falls back from blank display name', () => {
  assert.equal(resolveMaintenanceActor({ displayName: ' 维护管理员 ', username: 'admin' }), '维护管理员');
  assert.equal(resolveMaintenanceActor({ displayName: '   ', username: 'admin' }), 'admin');
  assert.equal(resolveMaintenanceActor(null), '');
});

test('multi-import rejects an invalid worksheet before writing any valid worksheet', async () => {
  const req = Readable.from([Buffer.from(JSON.stringify({
    imports: [
      { pageKey: 'unknown-maintenance', rows: [{}] },
      {
        pageKey: 'target-maintenance',
        rows: [{ department_name: '销售部', target_month: '2026-07', target_amount_yuan: 10 }],
      },
    ],
  }))]);
  req.user = { username: 'admin', visiblePages: ['target-maintenance', 'unknown-maintenance'] };
  const response = { status: 0, payload: null };
  const res = {
    writeHead(status) { response.status = status; },
    end(body) { response.payload = JSON.parse(body); },
  };

  await handleMaintenanceImportRequest(req, res);

  assert.equal(response.status, 400);
  assert.equal(response.payload.written, 0);
  assert.equal(response.payload.imports.find((item) => item.pageKey === 'target-maintenance').accepted, 1);
  assert.match(response.payload.error, /整批未写入/);
});
