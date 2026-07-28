import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCurrentCustomerEndpoint,
  buildCurrentCustomerRequestBody,
  currentCustomerConfigFromEnv,
  loadCurrentCustomers,
  normalizeCurrentCustomerRow,
} from './currentCustomersApi.js';

test('reads the live customer endpoint from server-only compute API variables', () => {
  assert.deepEqual(currentCustomerConfigFromEnv({
    COMPUTE_API_BASE_URL: 'https://pre.zhihuige.cc/csrc',
    COMPUTE_API_TOKEN: 'secret-token',
    CURRENT_CUSTOMER_LIST_PATH: '/api/customers/list',
  }), {
    baseUrl: 'https://pre.zhihuige.cc/csrc',
    token: 'secret-token',
    listPath: '/api/customers/list',
  });
});

test('joins a csrc base and endpoint without duplicating the shared segment', () => {
  assert.equal(
    buildCurrentCustomerEndpoint(
      'https://pre.zhihuige.cc/csrc/',
      '/csrc/api/v1/customer-management/get-list',
    ),
    'https://pre.zhihuige.cc/csrc/api/v1/customer-management/get-list',
  );
  assert.equal(
    buildCurrentCustomerEndpoint(
      'https://pre.zhihuige.cc/csrc',
      '/api/v1/customer-management/get-list',
    ),
    'https://pre.zhihuige.cc/csrc/api/v1/customer-management/get-list',
  );
});

test('builds the upstream customer filters and caps page size', () => {
  assert.deepEqual(buildCurrentCustomerRequestBody({
    page: '2',
    pageSize: '500',
    searchField: 'company_name',
    query: '示例企业',
    level: '9',
    sortType: '10',
  }), {
    page: 2,
    page_size: 100,
    search_nick_name: '',
    search_phone: '',
    search_user_name: '',
    search_shop_name: '',
    sales_manager: '',
    customer_manager: '',
    industry_category: '',
    company_name: '示例企业',
    level: 9,
    sort_type: 10,
  });
});

test('normalizes current customer rows without returning upstream-only structures', () => {
  assert.deepEqual(normalizeCurrentCustomerRow({
    id: 12,
    user_id: 176592,
    shop_count: 3,
    nick_name: '负责人',
    company_name: '示例企业',
    industry_category: '服饰',
    level: 9,
    sales_manager: '销售甲',
    customer_manager: '客成乙',
    assigned_accounts: [{ account_name: '店铺一' }, { nick_name: '店铺二' }],
    balance_power: 1800000,
    total_usage_yesterday: 1200,
    total_usage_before_yesterday: 1000,
    total_usage_last_7_days: 9000,
    created_at: '2026-07-27 10:00:00',
    phone: '138****0000',
    status: 1,
    remark: '<p>重点客户</p><img src="example.png">',
    service_expiration_time: '2027-07-27',
  }), {
    id: '12',
    snapshotAccountKey: '12',
    userId: 176592,
    shopCount: 3,
    owner: '负责人',
    company: '示例企业',
    industry: '服饰',
    accountLevel: 9,
    accountType: '启航版',
    salesOwner: '销售甲',
    successOwner: '客成乙',
    assignedAccounts: ['店铺一', '店铺二'],
    balance: 1800000,
    yesterdayUsage: 1200,
    previousDayUsage: 1000,
    last7DaysUsage: 9000,
    openedAt: '2026-07-27 10:00:00',
    phone: '138****0000',
    status: 1,
    remark: '重点客户[图片]',
    expiresAt: '2027-07-27',
  });
});

test('posts to the live customer endpoint with x-token and maps the response', async () => {
  const calls = [];
  const result = await loadCurrentCustomers({
    baseUrl: 'https://pre.zhihuige.cc/csrc',
    token: 'secret-token',
    request: { page: 1, pageSize: 20 },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status_code: 200,
          data: {
            total: 5728,
            list: [{ id: 1, nick_name: '客户甲', level: 2, status: 1 }],
          },
        }),
      };
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://pre.zhihuige.cc/csrc/api/v1/customer-management/get-list');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['x-token'], 'secret-token');
  assert.equal(JSON.parse(calls[0].options.body).page_size, 20);
  assert.equal(result.total, 5728);
  assert.equal(result.rows[0].owner, '客户甲');
  assert.equal(JSON.stringify(result).includes('secret-token'), false);
});
