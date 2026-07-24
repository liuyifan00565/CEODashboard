import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCustomerCategory, displayNameFor, buildCategoryMix, buildReplyRateStats } from './customerCategory.js';

test('reads the category out of real merchant names', () => {
  assert.equal(classifyCustomerCategory('东宝空调旗舰店-宋宋&王总-BPO'), '家电');
  assert.equal(classifyCustomerCategory('猫人家纺旗舰店'), '家居家装');
  assert.equal(classifyCustomerCategory('张总客服基地-志明图书专营店'), '图书文教');
  assert.equal(classifyCustomerCategory('天台龙源泰汽车用品有限公司-汤锣挺'), '汽车汽配');
  assert.equal(classifyCustomerCategory('玺承福客ai-洪鸿德启航版对接群'), null);
});

test('does not let 星球 masquerade as a sports merchant', () => {
  // 「球」单字曾把「大头星球BIGHAT」误判成运动户外，是实测 Top25 里唯一的错判。
  assert.equal(classifyCustomerCategory('大头星球BIGHAT-BPO'), null);
  assert.equal(classifyCustomerCategory('临湘市天启渔具厂-方成'), '运动户外');
});

test('picks the segment that actually shows the category', () => {
  assert.equal(displayNameFor('兰亭-新易家家居专营店-陈淑萍', '家居家装'), '新易家家居专营店');
  assert.equal(displayNameFor('宁波塔塔-波咯咯母婴旗舰店-方奕敏', '母婴'), '波咯咯母婴旗舰店');
});

test('reports coverage honestly and flags the policy-sensitive block', () => {
  const mix = buildCategoryMix([
    { nick_name: '东宝空调旗舰店', deduct_points: 900000, avg_ai_reply_rate: 0.8 },
    { nick_name: '猫人家纺旗舰店', deduct_points: 100000, avg_ai_reply_rate: 0.6 },
    { nick_name: '13059270027', deduct_points: 500000, avg_ai_reply_rate: 0.5 },
  ], '2026-07-21');
  assert.equal(mix.coverage.classifiedCustomers, 2);
  assert.equal(mix.coverage.customerCoveragePercent, 66.7);
  assert.equal(mix.coverage.pointsCoveragePercent, 66.7);
  assert.deepEqual(mix.历来补贴敏感品类.categories, ['家电', '家居家装']);
  assert.match(mix.basis, /据客户名称关键词推测/);
});

test('returns null instead of a misleading empty structure', () => {
  assert.equal(buildCategoryMix([]), null);
  assert.equal(buildCategoryMix([{ nick_name: '13059270027', deduct_points: 1 }]), null);
});

test('measures reply rate on active customers only', () => {
  // 零用量客户回复率恒为 0，混进来会把「客户没在用」误算成「产品答不好」：
  // 实测活跃中位数 72.0%，而含零用量的全量均值只有 22.9%。
  const rows = [
    { nick_name: '东宝空调旗舰店', deduct_points: 900000, avg_ai_reply_rate: 0.8 },
    { nick_name: '品诚电器专营店', deduct_points: 100000, avg_ai_reply_rate: 0.7 },
    { nick_name: '中山市双旺电器有限公司', deduct_points: 0, avg_ai_reply_rate: 0 },
  ];
  const mix = buildCategoryMix(rows, '2026-07-21');
  const home = mix.categories.find((c) => c.category === '家电');
  assert.equal(home.customers, 3);
  assert.equal(home.activeCustomers, 2);
  assert.equal(home.activeAvgReplyRatePercent, 75);

  const stats = buildReplyRateStats(rows);
  assert.equal(stats.activeSampleSize, 2);
  assert.equal(stats.activeMeanPercent, 75);
  assert.equal(stats.allMeanPercent, 50);
});

test('scopes subsidy exposure to the actual 2026 SKU list, not the broad bucket', () => {
  // 实测教训：宽口径品类桶报 284 户/785.9 万点，而 2026 全国统一清单实际只命中 10 户/114.1 万点。
  // 家纺床品与汽配都不在家电6类/数码4类之内，按桶报敞口会把客户数夸大一个数量级。
  const mix = buildCategoryMix([
    { nick_name: '东宝空调旗舰店', deduct_points: 900000, avg_ai_reply_rate: 0.8 },
    { nick_name: '星河手机旗舰店', deduct_points: 500000, avg_ai_reply_rate: 0.7 },
    { nick_name: '猫人家纺旗舰店', deduct_points: 1673152, avg_ai_reply_rate: 0.6 },
    { nick_name: '天台龙源泰汽车用品有限公司', deduct_points: 218000, avg_ai_reply_rate: 0.5 },
  ], '2026-07-21');

  // 空调与手机分别落入政策对应分组；家纺与汽配落在宽口径桶里但不在清单内。
  assert.equal(mix.当年补贴清单命中.客户数, 2);
  assert.equal(mix.当年补贴清单命中.分组.家电6类.客户数, 1);
  assert.deepEqual(mix.当年补贴清单命中.分组.家电6类.代表客户, ['东宝空调旗舰店']);
  assert.equal(mix.当年补贴清单命中.分组.数码智能4类.客户数, 1);
  assert.deepEqual(mix.当年补贴清单命中.分组.数码智能4类.代表客户, ['星河手机旗舰店']);
  assert.equal(mix.历来补贴敏感品类.customers, 4);
  assert.match(mix.历来补贴敏感品类.严禁误用, /不是当年的补贴敞口/);
  assert.match(mix.当年补贴清单命中.未能判定, /能效与价格字段/);
});

test('labels consumption as cumulative, since the snapshot is a running total', () => {
  // 同一客户 07-19→07-21 由 149.4 万涨到 167.3 万，说明 deduct_points 是累计值；
  // 之前标成「月耗」会让 CEO 以为那是当月消耗。
  const mix = buildCategoryMix([
    { nick_name: '东宝空调旗舰店', deduct_points: 900000, avg_ai_reply_rate: 0.8 },
  ], '2026-07-21');
  assert.equal(mix.categories[0].cumulativeDeductWan, 90);
  assert.equal(mix.categories[0].deductWan, undefined);
});
