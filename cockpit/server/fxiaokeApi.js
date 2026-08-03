// 更新时间: 2026-07-23 15:40:00 CST
// 更新内容: 新增纷享销客 OpenAPI 客户端。采用旧版传参方式（公共参数放 body）：
//          本企业员工无数字版员工ID，新版 header 的 x-fs-userid 无法通过校验，只有旧版
//          的 currentOpenUserId 接受 FSUID_ 形式。

const TOKEN_PATH = 'cgi/corpAccessToken/get/V2';
const DESCRIBE_PATH = 'cgi/crm/v2/object/describe';
const QUERY_PATH = 'cgi/crm/v2/data/query';

const DEFAULT_DOMAIN = 'open.fxiaoke.com';
const PAGE_SIZE = 100;
// 官方频次限制为单接口 100 次 / 20 秒，留出余量。
const REQUEST_INTERVAL_MS = 300;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 从环境变量读纷享销客配置，与 computeApiConfigFromEnv 同风格。 */
export function fxiaokeConfigFromEnv() {
  return {
    domain: process.env.FXIAOKE_DOMAIN || DEFAULT_DOMAIN,
    appId: process.env.FXIAOKE_APP_ID || '',
    appSecret: process.env.FXIAOKE_APP_SECRET || '',
    permanentCode: process.env.FXIAOKE_PERMANENT_CODE || '',
    currentOpenUserId: process.env.FXIAOKE_USER_ID || '',
    targetGoalRuleId: process.env.FXIAOKE_TARGET_GOAL_RULE_ID || '',
  };
}

const ENV_KEYS = Object.freeze({
  appId: 'FXIAOKE_APP_ID',
  appSecret: 'FXIAOKE_APP_SECRET',
  permanentCode: 'FXIAOKE_PERMANENT_CODE',
  currentOpenUserId: 'FXIAOKE_USER_ID',
});

export function assertFxiaokeConfig(config) {
  const missing = Object.keys(ENV_KEYS).filter((key) => !config[key]);
  if (missing.length) {
    throw new Error(`缺少纷享销客配置：${missing.map((key) => ENV_KEYS[key]).join('、')}`);
  }
}

async function postJson(config, path, body, fetchImpl = fetch) {
  const url = `https://${config.domain}/${path}?thirdTraceId=${crypto.randomUUID()}`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (payload?.errorCode !== 0) {
    throw new Error(`纷享销客接口 ${path} 返回错误：${payload?.errorCode} ${payload?.errorMessage}`);
  }
  return payload;
}

/** 换取企业访问凭证。0-6600 秒内重复调用返回同一 token，无需自行缓存。 */
export async function createFxiaokeSession(config, fetchImpl = fetch) {
  assertFxiaokeConfig(config);
  const token = await postJson(config, TOKEN_PATH, {
    appId: config.appId,
    appSecret: config.appSecret,
    permanentCode: config.permanentCode,
  }, fetchImpl);

  return {
    config,
    fetchImpl,
    base: {
      corpAccessToken: token.corpAccessToken,
      corpId: token.corpId,
      currentOpenUserId: config.currentOpenUserId,
    },
  };
}

/** 取对象字段结构。返回 { fieldApiName: { label, type, options } }。 */
export async function describeObject(session, apiName) {
  const payload = await postJson(session.config, DESCRIBE_PATH, {
    ...session.base,
    data: { apiName },
  }, session.fetchImpl);
  return payload?.data?.describe?.fields ?? {};
}

/** 分页拉取对象全量数据。 */
export async function queryObjectRecords(session, apiName, { pageSize = PAGE_SIZE } = {}) {
  const records = [];
  let offset = 0;
  let total = 0;

  for (;;) {
    const payload = await postJson(session.config, QUERY_PATH, {
      ...session.base,
      data: {
        dataObjectApiName: apiName,
        search_query_info: { limit: pageSize, offset },
      },
    }, session.fetchImpl);

    const page = payload?.data?.dataList ?? [];
    total = Number(payload?.data?.total ?? page.length);
    records.push(...page);
    offset += page.length;

    if (page.length < pageSize || offset >= total) break;
    await sleep(REQUEST_INTERVAL_MS);
  }

  return { total, records };
}
