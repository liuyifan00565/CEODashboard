// 更新时间: 2026-07-20 10:30:00 CST
// 更新内容: 回归覆盖积分本地快照的完整性、窗口一致性与时效性校验。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assessComputeDbReadiness,
  handleComputeCustomersRequest,
  handleComputeDataRequest,
  MAX_COMPUTE_CUSTOMER_PAGE_SIZE,
} from './computeDb.js';

const NOW = new Date('2026-07-20T10:00:00+08:00');

function completeInput(overrides = {}) {
  return {
    sourceState: {
      platformDate: '2026-07-19',
      customerSummaryDate: '2026-07-19',
      usageDate: '2026-07-19',
      customerSnapshotDate: '2026-07-19',
      ...overrides.sourceState,
    },
    overview: {
      total_customers: 12,
      ...overrides.overview,
    },
  };
}

test('accepts a complete and recent compute database snapshot', () => {
  assert.deepEqual(assessComputeDbReadiness(completeInput(), { now: NOW }), {
    status: 'ready',
    latestDate: '2026-07-19',
    message: '',
  });
});

test('allows one bounded request to load the complete compute customer set', async () => {
  let receivedOptions = null;
  let statusCode = null;
  let responseBody = '';
  const req = { url: '/api/compute-customers?page=1&pageSize=999999' };
  const res = {
    writeHead(code) { statusCode = code; },
    end(body) { responseBody = body; },
  };

  await handleComputeCustomersRequest(req, res, {
    loadPage: async (options) => {
      receivedOptions = options;
      return { rows: [], total: 0, ...options };
    },
  });

  assert.equal(MAX_COMPUTE_CUSTOMER_PAGE_SIZE, 10_000);
  assert.deepEqual(receivedOptions, { page: 1, pageSize: 10_000 });
  assert.equal(statusCode, 200);
  assert.equal(JSON.parse(responseBody).pageSize, 10_000);
});

test('rejects a legacy trend when platform and customer summaries are missing', () => {
  const readiness = assessComputeDbReadiness({
    sourceState: {
      platformDate: '',
      customerSummaryDate: '',
      usageDate: '2026-06-30',
      customerSnapshotDate: '',
    },
    overview: null,
  }, { now: NOW });

  assert.equal(readiness.status, 'incomplete');
  assert.equal(readiness.latestDate, '2026-06-30');
  assert.match(readiness.message, /缺少平台汇总、客户汇总/);
  assert.match(readiness.message, /npm run sync:compute/);
});

test('rejects complete compute data that is older than two Beijing calendar days', () => {
  const readiness = assessComputeDbReadiness(completeInput({
    sourceState: {
      platformDate: '2026-06-30',
      customerSummaryDate: '2026-06-30',
      usageDate: '2026-06-30',
      customerSnapshotDate: '2026-06-30',
    },
  }), { now: NOW });

  assert.equal(readiness.status, 'stale');
  assert.equal(readiness.latestDate, '2026-06-30');
  assert.match(readiness.message, /至少应更新到 2026-07-18/);
});

test('rejects compute sources whose latest windows do not match', () => {
  const readiness = assessComputeDbReadiness(completeInput({
    sourceState: { customerSnapshotDate: '2026-07-18' },
  }), { now: NOW });

  assert.equal(readiness.status, 'inconsistent');
  assert.match(readiness.message, /数据窗口不一致/);
});

test('allows an empty customer snapshot when the summary reports no customers', () => {
  const readiness = assessComputeDbReadiness(completeInput({
    sourceState: { customerSnapshotDate: '' },
    overview: { total_customers: 0 },
  }), { now: NOW });

  assert.equal(readiness.status, 'ready');
});

test('compute data endpoint returns 503 without leaking partial metrics', async () => {
  const chunks = [];
  let statusCode = null;
  const res = {
    headersSent: false,
    writeHead(code) {
      statusCode = code;
      this.headersSent = true;
    },
    end(body) { chunks.push(body); },
  };

  await handleComputeDataRequest({}, res, {
    loadSnapshot: async () => ({
      computeSyncStatus: {
        status: 'incomplete',
        latestDate: '2026-06-30',
        message: '积分同步数据不完整，请运行 npm run sync:compute。',
      },
      computeOverview: { totalCapacity: 0 },
      computeUsageTrend: [{ range: '2026-06-30', usage: 522 }],
    }),
  });

  assert.equal(statusCode, 503);
  assert.deepEqual(JSON.parse(chunks[0]), {
    error: '积分同步数据不完整，请运行 npm run sync:compute。',
    syncStatus: {
      status: 'incomplete',
      latestDate: '2026-06-30',
      message: '积分同步数据不完整，请运行 npm run sync:compute。',
    },
  });
});

test('compute data endpoint exposes the exact health comparison when the snapshot is ready', async () => {
  const chunks = [];
  let statusCode = null;
  const res = {
    headersSent: false,
    writeHead(code) {
      statusCode = code;
      this.headersSent = true;
    },
    end(body) { chunks.push(body); },
  };
  const computeHealthComparison = {
    asOfDate: '2026-07-31',
    baselineDate: '2026-06-30',
    baselineScore: 47,
    scoreVersion: 1,
  };

  await handleComputeDataRequest({}, res, {
    loadSnapshot: async () => ({
      computeSyncStatus: { status: 'ready', latestDate: '2026-07-31', message: '' },
      computeOverview: { totalCapacity: 100 },
      computeHealthComparison,
    }),
  });

  assert.equal(statusCode, 200);
  assert.deepEqual(JSON.parse(chunks[0]).computeHealthComparison, computeHealthComparison);
});
