// 更新时间: 2026-07-21 CST
// 更新内容: 锁定全量导入、范围清除的受保护数据边界和空组织展示契约。
// 更新时间: 2026-07-17 19:20:00 CST
// 更新内容: 侧边栏新增经营月份控件，交付看板改为受控月份，并保持无全局顶部栏布局。
// 更新时间: 2026-07-17 CST
// 更新内容: 覆盖数据更新看板语义状态卡片、筛选胶囊和响应式布局。
// 更新时间: 2026-07-16 23:48:00 CST
// 更新内容: 覆盖积分经营判断小卡用图标和选中态表示可筛选，移除点击提示文字。
// 更新时间: 2026-07-16 23:32:00 CST
// 更新内容: 覆盖懒加载页面切换不再显示正在加载页面文字占位。
// 更新时间: 2026-07-16 20:58:00 CST
// 更新内容: 覆盖积分页零用量经营判断不再引用 distribution 参数，并移除回款内联目标文字。
// 更新时间: 2026-07-16 20:42:00 CST
// 更新内容: 覆盖积分页经营判断排除免费版、个人版和试用版，并锁定回款目标内联显示。
// 更新时间: 2026-07-16 18:55:00 CST
// 更新内容: 覆盖积分页高低用量和低余额全版本统计，并锁定趋势滑动条15天窗口。
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readlinkSync } from 'node:fs';
import test from 'node:test';

const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
const agentInstructionsUrl = new URL('../../AGENTS.md', import.meta.url);
const agentInstructionsTarget = (() => {
  try {
    return readlinkSync(agentInstructionsUrl);
  } catch {
    return readFileSync(agentInstructionsUrl, 'utf8').trim();
  }
})();
const mockSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');
const dashboardCss = readFileSync(new URL('./dashboard.css', import.meta.url), 'utf8');
const indexCss = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const agentInstructionsGuidance = readFileSync(new URL('../../agent-docs/instructions.md', import.meta.url), 'utf8');
const kpiModalSource = readFileSync(new URL('./components/KpiModal.jsx', import.meta.url), 'utf8');
const kpiModalCss = readFileSync(new URL('./components/KpiModal.css', import.meta.url), 'utf8');
const monthlyTrendSource = readFileSync(new URL('./components/MonthlyTrend.jsx', import.meta.url), 'utf8');
const eChartSource = readFileSync(new URL('./components/EChart.jsx', import.meta.url), 'utf8');
const aiAnalysisWidgetCss = readFileSync(new URL('./components/AIAnalysisWidget.css', import.meta.url), 'utf8');
const aiAnalysisWidgetSource = readFileSync(new URL('./components/AIAnalysisWidget.jsx', import.meta.url), 'utf8');
const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');
const deliveryPanelCss = readFileSync(new URL('./components/DeliveryPanel.css', import.meta.url), 'utf8');
const channelPanelSource = readFileSync(new URL('./components/ChannelMemberModal.jsx', import.meta.url), 'utf8');
const channelPanelCss = readFileSync(new URL('./components/ChannelMemberModal.css', import.meta.url), 'utf8');
const operatingOverviewUrl = new URL('./components/OperatingOverview.jsx', import.meta.url);
const operatingOverviewCssUrl = new URL('./components/OperatingOverview.css', import.meta.url);
const operatingOverviewSource = existsSync(operatingOverviewUrl) ? readFileSync(operatingOverviewUrl, 'utf8') : '';
const operatingOverviewCss = existsSync(operatingOverviewCssUrl) ? readFileSync(operatingOverviewCssUrl, 'utf8') : '';
const sidebarCss = readFileSync(new URL('./components/Sidebar.css', import.meta.url), 'utf8');
const openingMetricCardsCss = readFileSync(new URL('./components/OpeningMetricCards.css', import.meta.url), 'utf8');
const computePageSource = readFileSync(new URL('./components/ComputeUsagePage.jsx', import.meta.url), 'utf8');
const computePageCss = readFileSync(new URL('./components/ComputeUsagePage.css', import.meta.url), 'utf8');
const maintenancePageSource = readFileSync(new URL('./components/MaintenancePage.jsx', import.meta.url), 'utf8');
const updateMonitorPageSource = maintenancePageSource.match(
  /const UpdateMonitorMaintenancePage[\s\S]*?(?=const PresaleTrialMaintenancePage)/,
)?.[0] ?? '';
const maintenancePageCss = readFileSync(new URL('./components/MaintenancePage.css', import.meta.url), 'utf8');
const maintenanceImportDialogSource = readFileSync(new URL('./components/MaintenanceImportDialog.jsx', import.meta.url), 'utf8');
const searchResultBorderSource = readFileSync(new URL('./components/SearchResultBorder.jsx', import.meta.url), 'utf8');
const sidebarSource = readFileSync(new URL('./components/Sidebar.jsx', import.meta.url), 'utf8');
const permissionsSource = readFileSync(new URL('./lib/permissions.js', import.meta.url), 'utf8');
const expandableSearchSource = readFileSync(new URL('./components/ExpandableSearch.jsx', import.meta.url), 'utf8');
const glassSurfaceCss = readFileSync(new URL('./components/GlassSurface/GlassSurface.css', import.meta.url), 'utf8');
const uiRulesGuidance = readFileSync(new URL('../../agent-docs/ui-rules.md', import.meta.url), 'utf8');

function cssRuleBody(source, selector) {
  const normalizedSource = source.replace(/\r\n/g, '\n');
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return normalizedSource.match(new RegExp(`${escapedSelector}\\s*\\{(?<body>[\\s\\S]*?)\\n\\}`))?.groups.body ?? '';
}

const sidebarInvocationPattern = /<Sidebar[\s\S]*?items=\{sidebarItems\}[\s\S]*?active=\{sidebarActive\}[\s\S]*?onChange=\{handleSidebarChange\}[\s\S]*?transitionKey=\{sidebarTransitionKey\}[\s\S]*?brandTitle="福客经营驾驶舱"[\s\S]*?brandMeta=\{sidebarBrandMeta\}[\s\S]*?accountLabel=\{sidebarAccountLabel\}[\s\S]*?onLogout=\{handleLogout\}[\s\S]*?\/>/;

test('keeps the overview on a fixed operating story layout', () => {
  assert.doesNotMatch(appSource, /DraggableKpiLayer/);
  assert.doesNotMatch(appSource, /DraggablePanelLayer/);
  assert.match(appSource, /<OperatingOverview[\s\S]*?searchTerm=\{searchTerm\}[\s\S]*?\/>/);
  assert.match(operatingOverviewSource, /className="op-overview"/);
  assert.match(operatingOverviewCss, /\.op-overview\s*\{[\s\S]*?display:\s*grid;/);
  assert.doesNotMatch(appSource, /recoveryKpiCards/);
  assert.doesNotMatch(appSource, /const gridClassName = activeMenu === 'overview'/);
  assert.doesNotMatch(appSource, /className=\{gridClassName\}/);
});

test('renders compute usage analysis as an independent dashboard page', () => {
  assert.match(appSource, /const loadComputeUsagePageChunk = \(\) => import\('\.\/components\/ComputeUsagePage'\);/);
  assert.match(appSource, /const ComputeUsagePage = memo\(lazy\(loadComputeUsagePageChunk\)\);/);
  assert.match(appSource, /const isComputePage = activeMenu === 'compute';/);
  assert.match(appSource, /isComputePage \? null : isDeliveryPage/);
  assert.match(appSource, /<ComputeUsagePage[\s\S]*?searchTerm=\{isComputePage \? searchTerm : ''\}[\s\S]*?dim="day"[\s\S]*?dateRange=\{COMPUTE_DATE_RANGE\}[\s\S]*?computeDataState=\{computeDataState\}[\s\S]*?customerSyncState=\{computeCustomerSyncState\}[\s\S]*?\/>/);
  assert.match(appSource, /: \(\s*<>\s*<OperatingOverview[\s\S]*?searchTerm=\{searchTerm\}/);
});

test('keeps the preloaded compute page mounted while switching dashboard menus', () => {
  assert.match(appSource, /className=\{`dash-preloaded-compute\$\{isComputePage \? ' dash-preloaded-compute--active' : ''\}`\}/);
  assert.match(appSource, /aria-hidden=\{!isComputePage\}/);
  assert.match(appSource, /searchTerm=\{isComputePage \? searchTerm : ''\}/);
  assert.match(appSource, /const COMPUTE_DATE_RANGE = Object\.freeze\(\[\]\);/);
  assert.match(appSource, /isComputePage \? null : isDeliveryPage/);
  assert.doesNotMatch(appSource, /className="dash-content" ref=\{gridRef\} key=\{contentKey\}/);
  assert.match(dashboardCss, /\.dash-preloaded-compute\s*\{[\s\S]*?position:absolute;[\s\S]*?visibility:hidden;/);
  assert.match(dashboardCss, /\.dash-preloaded-compute--active\s*\{[\s\S]*?position:relative;[\s\S]*?visibility:visible;/);
});

test('uses the shared glass system for the compute synchronization error', () => {
  assert.match(computePageCss, /\.cpu-sync--error\s*\{[\s\S]*?border:\s*1px solid var\(--line-2\);[\s\S]*?background:\s*transparent;[\s\S]*?backdrop-filter:\s*var\(--glass-blur\);[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
  assert.match(computePageCss, /\.cpu-sync--error span\s*\{[\s\S]*?color:\s*var\(--warn\);/);
});

test('uses neutral dark glass backgrounds without BorderGlow sweep for top compute KPI cards', () => {
  const computeKpiBlock = cssRuleBody(computePageCss, '.cpu-kpi');
  const computeTrendPanelBlock = cssRuleBody(computePageCss, '.cpu-panel');

  assert.doesNotMatch(computePageSource, /import BorderGlow from '\.\/BorderGlow\/BorderGlow';/);
  assert.doesNotMatch(computePageSource, /<BorderGlow/);
  assert.match(computePageSource, /<article className=\{`cpu-kpi cpu-kpi--\$\{tone\}\$\{active \? ' cpu-kpi--match' : ''\}`\}>/);
  assert.match(computePageCss, /\.cpu-kpi \{[\s\S]*?background:\s*var\(--dashboard-card-bg\);[\s\S]*?border:\s*1px solid var\(--dashboard-card-border\);[\s\S]*?border-radius:\s*16px;[\s\S]*?box-shadow:\s*var\(--dashboard-card-shadow\);/);
  assert.match(computeKpiBlock, /backdrop-filter:\s*var\(--dashboard-card-blur\);/);
  assert.match(computeTrendPanelBlock, /background:\s*var\(--dashboard-card-bg\);/);
  assert.match(computeTrendPanelBlock, /border:\s*1px solid var\(--dashboard-card-border\);/);
  assert.doesNotMatch(computeKpiBlock, /#101012/);
  assert.doesNotMatch(computeKpiBlock, /radial-gradient\(circle at 82% 12%/);
  assert.doesNotMatch(computePageCss, /\.cpu-kpi::before/);
  assert.doesNotMatch(computePageCss, /cpu-kpi-glow/);
  assert.doesNotMatch(computePageCss, /cpuAiBorderSweep/);
  assert.doesNotMatch(computePageCss, /--edge-proximity/);
  assert.doesNotMatch(computePageSource, /cpu-kpi--pink-flow/);
  assert.doesNotMatch(computePageCss, /cpu-kpi--pink-flow/);
  assert.doesNotMatch(computePageCss, /cpuPinkFlow/);
  assert.doesNotMatch(computePageCss, /conic-gradient\(\s*from var\(--cpu-flow-angle\)/);
});

test('uses low-usage health logic and a low-balance customer card in compute overview', () => {
  assert.match(computePageSource, /const LOW_USAGE_POINTS = 2000;/);
  assert.match(computePageSource, /const JUDGEMENT_EXCLUDED_ACCOUNT_TYPES = \['免费版', '个人版', '试用版'\];/);
  // 经营判断口径同时剔除噪音账号——同屏 KPI 已声明扣掉 1.78 亿点已弃用，
  // 这里若不剔，56 个死号会被算进「零用量」交给客成去激活。
  assert.match(computePageSource, /const judgementAccount = !JUDGEMENT_EXCLUDED_ACCOUNT_TYPES\.some\(\(type\) => String\(row\.accountType \|\| ''\)\.includes\(type\)\)\s*&& !isNoiseAccount\(row\.owner \?\? row\.nickName, undefined, row\.opsRemark\);/);
  // 风险画像与健康分同窗口（近30天）。usage 是本月至今，混用会在每月初造出大规模误报。
  assert.match(computePageSource, /const usage = Number\(row\.usageWindow \?\? row\.usage\) \|\| 0;/);
  assert.match(computePageSource, /const lowBalance = judgementAccount && usage > 0 && \(balance <= LOW_BALANCE_POINTS \|\| balance \/ usage <= BALANCE_COVERAGE_RISK\);/);
  assert.match(computePageSource, /const lowUsage = judgementAccount && usage <= LOW_USAGE_POINTS;/);
  assert.match(computePageSource, /const zeroUsage = judgementAccount && usage <= 0;/);
  assert.match(computePageSource, /isLowUsage: lowUsage,/);
  assert.match(computePageSource, /isJudgementAccount: judgementAccount,/);
  assert.doesNotMatch(computePageSource, /highRiskCount = customerRows\.filter\(\(row\) => row\.isHighRisk\)\.length;/);
  assert.doesNotMatch(computePageSource, /const kpis = \[[\s\S]*?label:\s*'低余额客户'[\s\S]*?\];/);
  assert.doesNotMatch(computePageSource, /label: '高风险客户'/);
  // 归因下钻只切筛选，不覆盖用户已选的排序方式。
  assert.doesNotMatch(computePageSource, /setCustomerSort\(selected \? 'health-asc'/);
  assert.match(computePageSource, /customerPanelRef\.current\?\.scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.match(computePageSource, /已同步去重 \$\{formatInt\(customers\.length\)\} 条 · 接口总客户 \$\{formatInt\(overview\.customerCount\)\}/);
  assert.doesNotMatch(computePageSource, /field === 'accountType'\s*\? values\.filter\(\(value\) => isActionableAccountType\(value\)\)\s*:\s*values;/);
  assert.match(computePageSource, /\.\.\.values\.map\(\(value\) => \(\{ value, label: value \}\)\),/);
  assert.doesNotMatch(computePageSource, /非试用低用量客户/);
  // 五张卡：可用积分池 · 到期冻结 · 新增积分 · 消耗积分 · 在用账户数
  assert.match(computePageCss, /\.cpu-kpi-grid \{[\s\S]*?grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\);/);
  assert.match(computePageCss, /\.cpu-customer-segment/);
});

test('the executive judgement card and its segment filters are gone for good', () => {
  // 「经营判断」卡 2026-07-30 按业务要求整块删除。它是四个分群筛选
  //（高用量 / 低余额 / 低用量 / 零用量）唯一的入口，所以那套机制一并删掉，
  // 不留「有函数没入口」的死代码。
  assert.doesNotMatch(computePageSource, /cpu-command/);
  // 只查真正的规则头（选择器后紧跟 , 或 {），别把说明这段样式已删的注释也算进去。
  assert.doesNotMatch(computePageCss, /\.cpu-command[\w-]*\s*[,{]/);
  assert.doesNotMatch(computePageSource, /CUSTOMER_SEGMENT_FILTER|CUSTOMER_SEGMENT_META/);
  assert.doesNotMatch(computePageSource, /filterCustomerRowsBySegment|applyCustomerSegmentFilter/);
  assert.doesNotMatch(computePageSource, /executive\.(status|tone|cause|action|metrics|utilizationRate)/);
  assert.doesNotMatch(computePageSource, /SEARCH_KEYWORDS\.overview/);
  // 随之删掉的派生数：判定阶梯与它依赖的口径，以及只喂小卡的 formatSignedInt。
  assert.doesNotMatch(computePageSource, /formatSignedInt/);
  const executiveBody = computePageSource.match(/function buildExecutiveSnapshot[\s\S]*?\n\}/)?.[0] ?? '';
  assert.doesNotMatch(executiveBody, /lowUsageRate|lowReplyCount|averageCustomerUsage|usageDeltaLabel|utilizationRate/);
  // 但 KPI 卡还要的那几个必须留着，且五个 is* 判据一个都不能动——
  // 它们仍是「在用账户数」的口径与明细表风险标签的来源。
  assert.match(computePageSource, /function buildExecutiveSnapshot\(\{ overview, trend, customerRows \}\)/);
  assert.match(computePageSource, /const zeroUsage = customerRows\.filter\(\(row\) => row\.isZeroUsage\)\.length;/);
  assert.match(computePageSource, /const judgementAccountCount = customerRows\.filter\(\(row\) => row\.isJudgementAccount\)\.length;/);
  assert.match(computePageSource, /const lowUsage = judgementAccount && usage <= LOW_USAGE_POINTS;/);
  assert.match(computePageSource, /isHighUsage: highUsage,/);
  // 「清除」仍要能一次清掉整条筛选链（列筛选 + 五个下钻入口）。
  assert.match(computePageSource, /function clearCustomerSegmentFilter\(\)[\s\S]*?setCustomerTrialFilter\(''\);[\s\S]*?setCustomerCrossFilter\(null\);/);
});

test('removes the compute page inner title and ratio header block', () => {
  assert.doesNotMatch(computePageSource, /cpu-eyebrow/);
  assert.doesNotMatch(computePageSource, /cpu-head/);
  assert.doesNotMatch(computePageCss, /\.cpu-head/);
  assert.doesNotMatch(computePageSource, /Compute Usage/);
  assert.doesNotMatch(computePageSource, /近30日消耗、容量与客户用量结构/);
  assert.doesNotMatch(computePageSource, /日用量环比/);
  assert.doesNotMatch(computePageSource, /previousTrend/);
  assert.doesNotMatch(computePageSource, /<p>/);
  assert.match(computePageCss, /\.cpu-page \{[\s\S]*?margin-top:\s*0;/);
});

test('keeps only compute usage in the compute trend chart with clear non-fluorescent value labels', () => {
  assert.match(computePageSource, /data:\s*\['算力用量'\]/);
  assert.match(computePageSource, /sub="积分用量"/);
  const usageTrendSource = computePageSource.match(/function buildTrendOption[\s\S]*?function buildCapacityTrendOption/)?.[0] ?? '';
  assert.doesNotMatch(computePageSource, /同步观察总容量/);
  assert.match(computePageSource, /itemWidth:\s*18/);
  assert.match(computePageSource, /itemHeight:\s*12/);
  assert.match(computePageSource, /itemGap:\s*22/);
  assert.match(computePageSource, /textStyle:\s*\{[\s\S]*?color:\s*txt,[\s\S]*?fontSize:\s*18,[\s\S]*?fontWeight:\s*850,[\s\S]*?textShadowColor:\s*usePlainChartText \? 'transparent' : 'rgba\(0,0,0,\.55\)',[\s\S]*?textShadowBlur:\s*usePlainChartText \? 0 : 8,[\s\S]*?\}/);
  assert.match(computePageSource, /name:\s*'算力用量'[\s\S]*?type:\s*'bar'/);
  assert.match(computePageSource, /const TREND_BREAKDOWN_SERIES = \[[\s\S]*?OCR识别[\s\S]*?VOC分析[\s\S]*?视频识别[\s\S]*?回复拦截[\s\S]*?对话测试[\s\S]*?\];/);
  assert.match(usageTrendSource, /Math\.max\(0, \(Number\(point\.usagePoints\) \|\| 0\) - typed\)/);
  assert.match(usageTrendSource, /label:\s*'主对话消耗'/);
  assert.match(usageTrendSource, /\.\.\.breakdownData\.map\(\(meta\) => tooltipRow/);
  assert.match(usageTrendSource, /points >= 10000 \? `\$\{\(points \/ 10000\)\.toFixed\(2\)\} 万点` : `\$\{formatInt\(points\)\} 点`/);
  assert.match(usageTrendSource, /占当日 \$\{formatPct\(percentOf\(value, total\)\)\}/);
  assert.match(usageTrendSource, /emphasis:\s*\{ itemStyle:\s*\{ color:\s*usageBarColor \} \}/);
  assert.doesNotMatch(usageTrendSource, /emphasis:\s*\{ itemStyle:\s*\{ color:\s*'#ffffff' \} \}/);
  assert.match(usageTrendSource, /type:\s*'line'[\s\S]*?smooth:\s*true[\s\S]*?symbol:\s*'circle'[\s\S]*?symbolSize:\s*7/);
  assert.match(computePageSource, /const usagePeakLineColor = tokens\.semanticGoal;/);
  assert.match(computePageSource, /const usagePeakLabelColor = tokens\.chartText;/);
  assert.match(computePageSource, /const maxUsage = Math\.max\(\.\.\.usage\);/);
  assert.match(computePageSource, /const usagePeakLineData = usage\.map\(\(value\) => \(\{/);
  assert.match(computePageSource, /label:\s*\{[\s\S]*?show:\s*true[\s\S]*?color:\s*usagePeakLabelColor,[\s\S]*?fontWeight:\s*780,[\s\S]*?formatter:\s*\(params\) => formatWan\(params\.value\)[\s\S]*?textBorderColor:\s*usePlainChartText \? 'transparent' : 'rgba\(13,0,22,\.82\)'[\s\S]*?textShadowColor:\s*usePlainChartText \? 'transparent' : 'rgba\(0,0,0,\.82\)'/);
  assert.doesNotMatch(computePageSource, /label:\s*value === maxUsage \?/);
  assert.doesNotMatch(computePageSource, /textShadowColor:\s*'rgba\(255,74,255,\.78\)'/);
  assert.match(computePageSource, /lineStyle:\s*\{ color: usagePeakLineColor, width: 2\.4[\s\S]*?shadowBlur: 14[\s\S]*?shadowColor: 'rgba\(224,164,92,\.26\)'/);
  assert.match(computePageSource, /itemStyle:\s*\{[\s\S]*?color:\s*usagePeakLineColor,[\s\S]*?borderColor:\s*'#ffffff'/);
  assert.match(computePageSource, /barCategoryGap:\s*'42%'/);
  assert.doesNotMatch(computePageSource, /目标用量/);
  assert.doesNotMatch(computePageSource, /完成率%/);
  assert.doesNotMatch(computePageSource, /label:\s*'完成率'/);
  assert.doesNotMatch(computePageSource, /barGap:\s*'-100%'/);
  assert.doesNotMatch(usageTrendSource, /yAxisIndex:\s*1/);
  assert.doesNotMatch(computePageSource, /const completionColor = '#f472b6';/);
  assert.doesNotMatch(computePageSource, /#dfff00/);
  assert.doesNotMatch(computePageSource, /#ff4d5f/);
  assert.match(computePageSource, /axisLabel:\s*\{ color: faint, fontSize: 12, interval: 0, hideOverlap: false, margin: 12 \}/);
  assert.match(computePageSource, /xAxis:\s*\{ axisLabel:\s*\{ interval: 0, hideOverlap: false, fontSize: 11 \} \}/);
  assert.doesNotMatch(computePageSource, /stack:\s*'usage'/);
  assert.doesNotMatch(computePageSource, /name:\s*'总容量'[\s\S]*?type:\s*'line'/);
});

test('keeps search in the compact sidebar while data keeps default monthly filters', () => {
  assert.doesNotMatch(appSource, /import ThemeToggle/);
  assert.doesNotMatch(appSource, /import DateRangePicker/);
  assert.doesNotMatch(appSource, /import Segmented/);
  assert.doesNotMatch(appSource, /const DIM_OPTS = \[/);
  assert.doesNotMatch(appSource, /COMPUTE_PERIOD_OPTS/);
  assert.doesNotMatch(appSource, /computePeriod/);
  assert.match(appSource, /const dim = 'month';/);
  assert.match(appSource, /const dateRange = DEFAULT_FILTER_RANGE;/);
  assert.match(appSource, /<div className="dash-sidebar-search">\s*<ExpandableSearch[\s\S]*?placement="sidebar"[\s\S]*?onChange=\{setSearchTerm\}[\s\S]*?currentIndex=\{searchStats\.current\}[\s\S]*?totalResults=\{searchStats\.total\}[\s\S]*?onNext=\{jumpToNextSearchResult\}[\s\S]*?\/>\s*<\/div>/);
  assert.doesNotMatch(appSource, /className="dash-topbar"/);
  assert.match(dashboardCss, /\.search-wrap--sidebar:not\(\.search-wrap--expanded\) \.search-ico\s*\{[\s\S]*?display:flex;[\s\S]*?align-items:center;[\s\S]*?justify-content:flex-start;/);
  assert.doesNotMatch(appSource, /aria-label="更新数据"/);
  assert.doesNotMatch(appSource, /<span>更新数据<\/span>/);
  assert.doesNotMatch(appSource, /<DateRangePicker/);
  assert.doesNotMatch(appSource, /<Segmented options=\{DIM_OPTS\}/);
  assert.doesNotMatch(appSource, /<ThemeToggle/);
  assert.match(appSource, /<ComputeUsagePage[\s\S]*?searchTerm=\{isComputePage \? searchTerm : ''\}[\s\S]*?dim="day"[\s\S]*?dateRange=\{COMPUTE_DATE_RANGE\}[\s\S]*?computeDataState=\{computeDataState\}[\s\S]*?customerSyncState=\{computeCustomerSyncState\}[\s\S]*?\/>/);
  assert.match(computePageSource, /export default function ComputeUsagePage\(\{[\s\S]*?searchTerm = '',[\s\S]*?dim = 'month',[\s\S]*?dateRange = \[\],[\s\S]*?computeDataState = \{ status: 'ready', error: '' \},[\s\S]*?customerSyncState = \{ status: 'idle', total: 0 \},[\s\S]*?\}\)/);
  assert.match(computePageSource, /const periodLabel = DIM_TREND_LABELS\[dim\] \?\? DIM_TREND_LABELS\.month;/);
  assert.match(computePageSource, /const trend = getComputeUsageTrend\(\{ dim, dateRange \}\);/);
});

test('keeps overview card placement stable when search result wrappers appear', () => {
  assert.match(searchResultBorderSource, /export default function SearchResultBorder\(\{ active, children, className = '' \}\)/);
  assert.match(operatingOverviewSource, /<SearchResultBorder active=\{matchesSearchTerm\(progressKeywords, searchTerm\)\} className="op-search-result op-search-result--progress">/);
  assert.match(operatingOverviewSource, /<SearchResultBorder active=\{matchesSearchTerm\(ANNUAL_KEYWORDS, searchTerm\)\} className="op-search-result op-search-result--annual">/);
  assert.doesNotMatch(operatingOverviewSource, /CHANNEL_KEYWORDS/);
  assert.doesNotMatch(operatingOverviewSource, /op-search-result--channel/);
  assert.match(cssRuleBody(operatingOverviewCss, '.op-search-result--progress'), /grid-area:\s*progress;/);
  assert.match(cssRuleBody(operatingOverviewCss, '.op-search-result--annual'), /grid-area:\s*annual;/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-search-result--channel/);
});

test('separates the FuKe brand from a compact account action row', () => {
  const sidebarBrandBlock = cssRuleBody(sidebarCss, '.sb-brand');
  const sidebarLogoBlock = cssRuleBody(sidebarCss, '.sb-brand-logo');
  const sidebarCopyBlock = cssRuleBody(sidebarCss, '.sb-brand-copy');
  const sidebarTitleBlock = cssRuleBody(sidebarCss, '.sb-brand-copy b');
  const sidebarMetaBlock = cssRuleBody(sidebarCss, '.sb-brand-copy small');
  const sidebarAccountBlock = cssRuleBody(sidebarCss, '.sb-account');
  const sidebarLogoutBlock = cssRuleBody(sidebarCss, '.sb-account-logout');
  const mainBlock = cssRuleBody(dashboardCss, '.dash-main');

  assert.match(mockSource, /monthLabel: currentMonthLabel\(\)/);
  assert.doesNotMatch(mockSource, /monthLabel: '2026年6月'/);
  assert.match(appSource, /import LoginPage from '\.\/components\/LoginPage';/);
  assert.match(appSource, /import \{ AUTH_REFRESH_EVENT, fetchCurrentUser, logout \} from '\.\/lib\/auth';/);
  assert.doesNotMatch(appSource, /const LOGIN_DISABLED_USER/);
  assert.match(appSource, /const \[authState, setAuthState\] = useState\(\{ status: 'loading', user: null \}\);/);
  assert.match(appSource, /function formatBusinessAsOfDate\(value = ''\)[\s\S]*?return `数据截至 \$\{Number\(match\[1\]\)\}月\$\{Number\(match\[2\]\)\}日`;/);
  assert.match(appSource, /const sidebarBrandMeta = formatBusinessAsOfDate\(analysisMeta\.businessAsOfDate\)[\s\S]*?META\.monthLabel : '经营数据'/);
  assert.match(appSource, /const sidebarAccountLabel = authState\.user\?\.displayName \|\| authState\.user\?\.username \|\| '';/);
  assert.match(appSource, /fetchCurrentUser\(\)/);
  assert.match(appSource, /await logout\(\)/);
  assert.doesNotMatch(appSource, /const sidebarBrandMeta = `\$\{META\.monthLabel\} · \$\{activeContextLabel\}`;/);
  assert.match(appSource, /brandTitle="福客经营驾驶舱"/);
  assert.match(appSource, /brandMeta=\{sidebarBrandMeta\}/);
  assert.match(appSource, /accountLabel=\{sidebarAccountLabel\}/);
  assert.match(sidebarSource, /import MetallicPaint from '\.\/MetallicPaint\/MetallicPaint';/);
  assert.match(sidebarSource, /brandTitle = '福客经营驾驶舱'/);
  assert.match(sidebarSource, /brandMeta = ''/);
  assert.match(sidebarSource, /accountLabel = ''/);
  assert.match(sidebarSource, /<div className="sb-brand" aria-label=\{`\$\{brandTitle\}\$\{brandMeta \? ` \$\{brandMeta\}` : ''\}`\}>/);
  assert.match(sidebarSource, /<span className="sb-brand-logo" aria-hidden="true">[\s\S]*?<MetallicPaint[\s\S]*?imageSrc="\/logo-black\.png"[\s\S]*?\/>[\s\S]*?<\/span>/);
  assert.match(sidebarSource, /<b>\{brandTitle\}<\/b>/);
  assert.match(sidebarSource, /\{brandMeta && <small>\{brandMeta\}<\/small>\}/);
  assert.match(sidebarSource, /<div className="sb-account" aria-label=\{accountLabel \? `账号 \$\{accountLabel\}` : '账号操作'\}>/);
  assert.match(sidebarSource, /className=\{`sb-account-theme sb-account-theme--\$\{themeIconModifier\}`\}/);
  assert.match(sidebarSource, /const nextTheme = theme === 'dark' \? 'midnight' : theme === 'midnight' \? 'light' : 'dark';/);
  assert.match(sidebarSource, /className="sb-account-logout"[\s\S]*?aria-label="退出登录"[\s\S]*?<AppIcon name="logout"/);
  assert.match(sidebarBrandBlock, /min-height:\s*48px;/);
  assert.doesNotMatch(sidebarBrandBlock, /border-bottom:/);
  assert.match(sidebarLogoBlock, /width:\s*34px;/);
  assert.match(sidebarLogoBlock, /height:\s*26px;/);
  assert.match(sidebarCopyBlock, /flex:\s*1 1 auto;/);
  assert.match(sidebarCopyBlock, /width:\s*auto;/);
  assert.match(sidebarTitleBlock, /font-size:\s*14px;/);
  assert.match(sidebarTitleBlock, /font-weight:\s*760;/);
  assert.match(sidebarMetaBlock, /display:\s*block;/);
  assert.match(sidebarMetaBlock, /text-align:\s*left;/);
  assert.match(sidebarAccountBlock, /grid-template-columns:\s*28px minmax\(0,1fr\) 30px;/);
  assert.match(sidebarAccountBlock, /border-bottom:\s*1px solid var\(--line\);/);
  assert.match(sidebarLogoutBlock, /width:\s*30px;/);
  assert.match(sidebarLogoutBlock, /background:\s*transparent;/);
  assert.match(mainBlock, /padding:\s*18px clamp\(12px,2vw,28px\) 24px;/);
  assert.doesNotMatch(dashboardCss, /\.dash-topbar/);
  assert.doesNotMatch(appSource, /import MetallicPaint from '\.\/components\/MetallicPaint\/MetallicPaint';/);
  assert.doesNotMatch(appSource, /brandMode|brandIdentityText|BRAND_FULL_ENTER_SCROLL|secondaryGridRef/);
  assert.doesNotMatch(appSource, /className=\{`brand-glass brand-glass--\$\{brandMode\}`\}/);
  assert.doesNotMatch(dashboardCss, /\.dash-topbar \.brand-glass/);
  assert.doesNotMatch(dashboardCss, /\.dash-topbar \.brand-copy/);
  assert.doesNotMatch(appSource, /<div className="dash-title-block">/);
  assert.doesNotMatch(dashboardCss, /\.dash-title-block/);
  assert.doesNotMatch(appSource, /className="dash-page-context"/);
  assert.doesNotMatch(dashboardCss, /\.dash-page-context/);
  assert.doesNotMatch(appSource, /const activeContextLabel/);
  assert.doesNotMatch(appSource, /<small>\{META\.monthLabel\}｜\{activeContextLabel\}<\/small>/);
  assert.doesNotMatch(appSource, /<small>\{META\.monthLabel\} \| \{activeContextLabel\}<\/small>/);
  assert.doesNotMatch(appSource, /福客 · CEO 经营驾驶舱/);
  assert.doesNotMatch(appSource, /\{META\.monthLabel\} · \{activeMenu === 'overview' \? '月度视角' : activeMenuLabel\}/);
});

test('restores login gate and hides data maintenance for roles without maintenance access', () => {
  assert.match(permissionsSource, /return user\.permissions\?\.\[permission\] === true;/);
  // 数据维护入口只看该账号有没有可打开的维护页，不再只看角色权限位。
  assert.match(permissionsSource, /export function canUseMaintenance\(user, maintenanceItems\) \{[\s\S]*?!item\.hidden && canOpenMaintenancePage\(user, item\.key\)/);
  assert.match(appSource, /const sidebarItems = maintenanceMode\s*\? \(isSystemPage\(activeMaintenanceMenu\)\s*\? buildSystemMenu\(authState\.user\)\s*: buildMaintenanceMenu\(MAINTENANCE_MENU, authState\.user\)\)\s*:\s*buildDashboardMenu\(MENU, MAINTENANCE_MENU, authState\.user\);/);
  assert.match(appSource, /if \(nextMenu === 'data-maintenance'\) \{[\s\S]*?if \(!nextMaintenancePage\) return;[\s\S]*?setMaintenanceMode\(true\);/);
  assert.match(appSource, /if \(authState\.status === 'unauthenticated'\) \{[\s\S]*?<LoginPage onLoggedIn=\{\(user\) => \{ setAuthError\(''\); setAuthState\(\{ status: 'authenticated', user \}\); \}\} \/>/);
  assert.match(appSource, /if \(authState\.status === 'error'\) \{[\s\S]*?role="alert"[\s\S]*?\{authError\}[\s\S]*?onClick=\{refreshIdentity\}>重新尝试<\/button>/);
  assert.match(appSource, /async function handleLogout\(\) \{[\s\S]*?await logout\(\);[\s\S]*?setAuthState\(\{ status: 'unauthenticated', user: null \}\);/);
});

test('adds a dashboard maintenance entry and a compact sidebar return item that swaps the navigation', () => {
  assert.match(appSource, /import \{[\s\S]*?META,[\s\S]*?MENU,[\s\S]*?MAINTENANCE_MENU,[\s\S]*?getDashboardChannelKey,[\s\S]*?\} from '\.\/data\/mock';/);
  assert.doesNotMatch(appSource, /getDashboardMenuLabel\(activeMenu\)/);
  assert.match(appSource, /const DEFAULT_MAINTENANCE_MENU = MAINTENANCE_MENU\[0\]\?\.key \?\? 'update-monitor-maintenance';/);
  assert.match(permissionsSource, /\{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' \}/);
  assert.match(permissionsSource, /items\.push\(\.\.\.menuItems[\s\S]*?\.filter\(\(item\) => !item\.requiredPermission \|\| hasPermission\(user, item\.requiredPermission\)\)[\s\S]*?\.map\(\(item\) => \(\{ \.\.\.item, section: item\.section \?\? '数据维护' \}\)\)\);/);
  assert.match(appSource, /const \[maintenanceMode,\s*setMaintenanceMode\] = useState\(false\);/);
  assert.match(appSource, /const \[activeMaintenanceMenu,\s*setActiveMaintenanceMenu\] = useState\(DEFAULT_MAINTENANCE_MENU\);/);
  assert.match(appSource, /const sidebarItems = maintenanceMode\s*\? \(isSystemPage\(activeMaintenanceMenu\)\s*\? buildSystemMenu\(authState\.user\)\s*: buildMaintenanceMenu\(MAINTENANCE_MENU, authState\.user\)\)\s*:\s*buildDashboardMenu\(MENU, MAINTENANCE_MENU, authState\.user\);/);
  assert.match(appSource, /const sidebarActive = maintenanceMode \? activeMaintenanceMenu : activeMenu;/);
  assert.match(appSource, /const sidebarTransitionKey = maintenanceMode \? 'maintenance' : 'dashboard';/);
  assert.doesNotMatch(appSource, /`数据维护 · \$\{activeMaintenanceLabel\}`/);
  assert.match(appSource, /function handleSidebarChange\(nextMenu\) \{[\s\S]*?if \(nextMenu === 'data-maintenance'\) \{[\s\S]*?setMaintenanceMode\(true\);[\s\S]*?setActiveMaintenanceMenu\(nextMaintenancePage\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?if \(nextMenu === 'dashboard-home'\) \{[\s\S]*?handleMaintenanceBack\(\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?if \(maintenanceMode\) \{[\s\S]*?setActiveMaintenanceMenu\(nextMenu\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?handleMenuChange\(nextMenu\);[\s\S]*?\}/);
  assert.match(appSource, /if \(nextMenu === 'system-management'\) \{[\s\S]*?const nextSystemPage = buildSystemMenu\(authState\.user\)[\s\S]*?\.find\(\(item\) => item\.key !== 'dashboard-home'\)\?\.key;[\s\S]*?if \(!nextSystemPage\) return;[\s\S]*?setActiveMaintenanceMenu\(nextSystemPage\);/);
  assert.doesNotMatch(appSource, /function handleMaintenanceModeToggle\(\)/);
  assert.match(appSource, sidebarInvocationPattern);
  assert.doesNotMatch(appSource, /className="maintenance-back-glass"/);
  assert.doesNotMatch(appSource, /dash-maintenance-switch--sidebar/);
  assert.doesNotMatch(appSource, /aria-label="返回主界面"/);
  assert.doesNotMatch(appSource, /className="maintenance-glass"/);
  assert.match(appSource, /<div className="dash-sidebar-search">\s*<ExpandableSearch\s*placement="sidebar"/);
  assert.doesNotMatch(appSource, /aria-label="更新数据"/);
  assert.doesNotMatch(appSource, /<span>更新数据<\/span>/);
  assert.doesNotMatch(appSource, /className=\{`dash-maintenance-switch\$\{maintenanceMode \? ' dash-maintenance-switch--active' : ''\}`\}/);
  assert.doesNotMatch(appSource, /aria-pressed=\{maintenanceMode\}/);
  assert.doesNotMatch(appSource, /\{maintenanceMode \? '返回主界面' : '更新数据'\}/);
  assert.doesNotMatch(appSource, /dash-maintenance-switch__icon/);
  assert.doesNotMatch(dashboardCss, /\.dash-tools \.maintenance-glass/);
  assert.doesNotMatch(dashboardCss, /\.dash-topbar \.maintenance-glass\{[\s\S]*?margin-left:auto;/);
  assert.doesNotMatch(dashboardCss, /\.dash-topbar \.maintenance-glass \.glass-surface__content/);
  assert.doesNotMatch(dashboardCss, /maintenance-back-glass/);
  assert.doesNotMatch(dashboardCss, /dash-maintenance-switch/);
  assert.doesNotMatch(dashboardCss, /dash-maintenance-switch--sidebar/);
  assert.doesNotMatch(dashboardCss, /dash-maintenance-switch--active/);
  assert.equal(agentInstructionsTarget, 'agent-docs/instructions.md');
  assert.match(agentInstructionsGuidance, /agent-docs\/ui-rules\.md/);
  assert.match(uiRulesGuidance, /Cards\/buttons reuse the existing glass system/);
});

test('softens the shared glass controls so navigation and top tools stay restrained', () => {
  assert.doesNotMatch(appSource, /className=\{`brand-glass brand-glass--\$\{brandMode\}`\}/);
  assert.match(sidebarSource, /<span className="sb-brand-logo" aria-hidden="true">/);
  assert.match(sidebarSource, /<GlassSurface[\s\S]*?brightness=\{46\}[\s\S]*?blur=\{12\}[\s\S]*?displace=\{0\.22\}[\s\S]*?backgroundOpacity=\{0\.052\}[\s\S]*?distortionScale=\{-44\}[\s\S]*?className="sb-glass"/);
  assert.match(expandableSearchSource, /brightness=\{48\}[\s\S]*?blur=\{7\}[\s\S]*?displace=\{0\.35\}[\s\S]*?backgroundOpacity=\{0\.035\}[\s\S]*?distortionScale=\{-60\}/);
  assert.match(glassSurfaceCss, /\.glass-surface--svg\s*\{[\s\S]*?box-shadow:[\s\S]*?inset 0 0 0 1px[\s\S]*?inset 0 1px 0 rgba\(255, 255, 255, 0\.10\)[\s\S]*?0px 10px 30px rgba\(17, 17, 26, 0\.08\);/);
  assert.doesNotMatch(glassSurfaceCss, /0px 16px 56px rgba\(17, 17, 26, 0\.05\) inset/);
});

test('uses a 220px icon and text management sidebar with restrained hierarchy', () => {
  const sidebarItemBlock = cssRuleBody(sidebarCss, '.sb-item');
  const sidebarNameBlock = cssRuleBody(sidebarCss, '.sb-name');
  const sidebarSectionBlock = cssRuleBody(sidebarCss, '.sb-section-title');

  assert.match(permissionsSource, /buildDashboardMenu[\s\S]*?key: 'data-maintenance'[\s\S]*?section: '系统'/);
  assert.doesNotMatch(appSource, /search-history|搜索记录/);
  assert.doesNotMatch(appSource, /channel-analysis/);
  assert.doesNotMatch(appSource, /customer-conversion/);
  assert.doesNotMatch(appSource, /name: '渠道分析'/);
  assert.doesNotMatch(appSource, /name: '客户转化'/);
  assert.match(permissionsSource, /function buildMaintenanceMenu\(menuItems, user\) \{[\s\S]*?section: item\.section \?\? '数据维护'/);
  assert.match(dashboardCss, /\.dash-aside\{[\s\S]*?width:220px;[\s\S]*?padding:18px 12px;/);
  assert.match(sidebarSource, /<nav className=\{`sb-root sb-root--\$\{visiblePhase\}`\} aria-label="主导航" data-transition-key=\{transitionKey\}>/);
  assert.match(sidebarSource, /<button[\s\S]*?type="button"[\s\S]*?className=\{`sb-item\$\{item\.key === visibleActive \? ' sb-item--active' : ''\}`\}[\s\S]*?aria-label=\{item\.name\}[\s\S]*?title=\{item\.name\}/);
  assert.match(sidebarSource, /<span className="sb-section-title">\{section\.title\}<\/span>/);
  assert.match(sidebarSource, /disabled=\{Boolean\(item\.disabled\)\}/);
  assert.match(sidebarCss, /\.sb-root\s*\{[\s\S]*?width:\s*100%;[\s\S]*?padding:\s*12px;/);
  assert.match(sidebarItemBlock, /justify-content:\s*flex-start;/);
  assert.match(sidebarItemBlock, /gap:\s*10px;/);
  assert.match(sidebarItemBlock, /height:\s*44px;/);
  assert.match(sidebarItemBlock, /border-radius:\s*12px;/);
  assert.match(sidebarNameBlock, /font-size:\s*14px;/);
  assert.match(sidebarNameBlock, /font-weight:\s*500;/);
  assert.match(sidebarNameBlock, /color:\s*var\(--muted\);/);
  assert.match(sidebarSectionBlock, /font-size:\s*12px;/);
  assert.match(sidebarSectionBlock, /color:\s*var\(--faint\);/);
  assert.match(sidebarSectionBlock, /letter-spacing:\s*\.08em;/);
  assert.match(sidebarCss, /\.sb-icon\s*\{[\s\S]*?width:\s*16px;[\s\S]*?height:\s*16px;/);
  assert.match(sidebarCss, /\.sb-item--active\s*\{[\s\S]*?background:\s*rgba\(255,255,255,\.065\);[\s\S]*?border-color:\s*rgba\(255,255,255,\.08\);/);
  assert.match(sidebarCss, /\.sb-item--active::before\s*\{[\s\S]*?width:\s*3px;[\s\S]*?height:\s*18px;[\s\S]*?background:\s*var\(--accent-mid\);/);
  assert.doesNotMatch(sidebarNameBlock, /position:\s*absolute/);
  assert.doesNotMatch(sidebarNameBlock, /opacity:\s*0/);
  assert.doesNotMatch(sidebarSource, /<div className="sb-title">导航<\/div>/);
});

test('smooths the sidebar swap between dashboard and data maintenance modes', () => {
  assert.match(appSource, /const sidebarTransitionKey = maintenanceMode \? 'maintenance' : 'dashboard';/);
  assert.match(appSource, sidebarInvocationPattern);
  assert.match(sidebarSource, /const SIDEBAR_LEAVE_MS = 110;/);
  assert.match(sidebarSource, /const SIDEBAR_ENTER_MS = 220;/);
  assert.match(sidebarSource, /export default function Sidebar\(\{[\s\S]*?items = \[\],[\s\S]*?active,[\s\S]*?onChange,[\s\S]*?transitionKey = 'default',[\s\S]*?brandTitle = '福客经营驾驶舱',[\s\S]*?brandMeta = '',[\s\S]*?\}\)/);
  assert.match(sidebarSource, /phase: 'leaving'/);
  assert.match(sidebarSource, /phase: 'entering'/);
  assert.match(sidebarSource, /const visiblePhase = transitionState\.transitionKey === transitionKey \? transitionState\.phase : 'leaving';/);
  assert.match(sidebarSource, /className=\{`sb-root sb-root--\$\{visiblePhase\}`\}/);
  assert.match(sidebarCss, /\.sb-root\s*\{[\s\S]*?min-height:\s*274px;[\s\S]*?transition:\s*min-height \.28s cubic-bezier\(\.22,1,\.36,1\);/);
  assert.match(sidebarCss, /\.sb-root--leaving \.sb-list-item,\s*[\s\S]*?\.sb-root--leaving \.sb-section-title\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?filter:\s*blur\(2px\);[\s\S]*?transform:\s*translateY\(7px\) scale\(\.992\);/);
  assert.match(sidebarCss, /\.sb-root--entering \.sb-list-item\s*\{[\s\S]*?animation:\s*sbNavItemIn \.3s cubic-bezier\(\.22,1,\.36,1\) both;/);
  assert.match(sidebarCss, /\.sb-item::before\s*\{[\s\S]*?transition:\s*opacity \.26s cubic-bezier\(\.22,1,\.36,1\), transform \.26s cubic-bezier\(\.22,1,\.36,1\);/);
  assert.match(sidebarCss, /@keyframes sbNavItemIn/);
  assert.match(sidebarCss, /@media \(prefers-reduced-motion: reduce\)/);
});

test('renders data maintenance as independent pages instead of the dashboard grid', () => {
  assert.match(appSource, /const loadMaintenancePageChunk = \(\) => import\('\.\/components\/MaintenancePage'\);/);
  assert.match(appSource, /const MaintenancePage = lazy\(loadMaintenancePageChunk\);/);
  assert.match(appSource, /const isMaintenancePage = maintenanceMode;/);
  assert.match(appSource, /function handleMaintenanceBack\(\) \{[\s\S]*?setMaintenanceMode\(false\);[\s\S]*?setActiveMenu\(firstVisibleDashboardPage\(authState\.user\) \|\| 'overview'\);[\s\S]*?setActiveMaintenanceMenu\(DEFAULT_MAINTENANCE_MENU\);[\s\S]*?\}/);
  assert.match(appSource, /const \[dashboardDataVersion, setDashboardDataVersion\] = useState\(0\);/);
  assert.match(appSource, /authState\.status,[\s\S]*?dashboardDataVersion,[\s\S]*?\]\);/);
  assert.doesNotMatch(appSource, /analysisMonthRequest|analysisRequestVersion|analysisSwitchState/);
  assert.doesNotMatch(appSource, /loadComputeData\(\)[\s\S]*?dashboardDataState\.status,[\s\S]*?dashboardDataVersion,[\s\S]*?\]\);/);
  // 客户概览页已于 2026-07-29 下线，日数据修正与客户数据导入已于 2026-07-30 下线。
  assert.match(appSource, /isMaintenancePage \? \([\s\S]*?activeMaintenanceMenu === 'admin-data'[\s\S]*?<AdminDataPage[\s\S]*?activeMaintenanceMenu === 'admin-accounts'[\s\S]*?<AdminAccountsPage[\s\S]*?<MaintenancePage[\s\S]*?activePage=\{activeMaintenanceMenu\}[\s\S]*?onBack=\{handleMaintenanceBack\}[\s\S]*?\)\s*\) : !hasVisibleDashboardPage \? \(/);
  assert.doesNotMatch(appSource, /DailyDataCorrectionPage|CustomerWorkbookMaintenancePage/);
  assert.match(maintenancePageSource, /export default function MaintenancePage\(\{[\s\S]*?activePage = 'target-maintenance',[\s\S]*?user,[\s\S]*?onDataChanged,[\s\S]*?\}\)/);
  assert.match(maintenancePageSource, /function handleImported\(\) \{[\s\S]*?onDataChanged\?\.\(\);/);
  assert.match(maintenancePageSource, /setDataVersion\(\(v\) => v \+ 1\);[\s\S]*?markSaved\(\);[\s\S]*?onDataChanged\?\.\(\);/);
  assert.match(maintenancePageSource, /const PAGE_RENDERERS = \{/);
  assert.match(maintenancePageSource, /'target-maintenance': TargetMaintenancePage/);
  assert.match(maintenancePageSource, /'cost-maintenance': CostMaintenancePage/);
  assert.match(maintenancePageSource, /'org-maintenance': OrgMaintenancePage/);
  assert.match(maintenancePageSource, /'channel-maintenance': BusinessCategoryMaintenancePage/);
  assert.match(maintenancePageSource, /这里只维护经营统计使用的业务大类，不维护渠道来源/);
  assert.match(maintenancePageSource, /'presale-trial-maintenance': PresaleTrialMaintenancePage/);
  assert.match(maintenancePageSource, /'delivery-maintenance': DeliveryMaintenancePage/);
});

test('admin clear calendar exposes an accessible continuous range picker', () => {
  const source = readFileSync(new URL('./components/AdminDataRangeCalendar.jsx', import.meta.url), 'utf8');
  assert.match(source, /role="grid"/);
  assert.match(source, /aria-pressed=/);
  assert.match(source, /buildAdminDataClearCalendarDays/);
  assert.match(source, /applyAdminDataClearDate/);
  assert.match(source, /上一个月/);
  assert.match(source, /下一个月/);
});

test('admin data clear panel previews and submits an explicit scope', () => {
  const panel = readFileSync(new URL('./components/AdminDataClearPanel.jsx', import.meta.url), 'utf8');
  const page = readFileSync(new URL('./components/AdminDataPage.jsx', import.meta.url), 'utf8');
  const schema = readFileSync(new URL('./lib/adminDataClearSchema.js', import.meta.url), 'utf8');
  assert.match(panel, /\/api\/admin\/data\/clear\/preview/);
  assert.match(panel, /\/api\/admin\/data\/clear/);
  assert.match(panel, /ADMIN_DATA_CLEAR_GROUPS/);
  assert.match(panel, /ADMIN_DATA_CLEAR_CONFIRMATION/);
  assert.match(panel, /月度数据将按整月删除/);
  assert.match(panel, /预计删除/);
  assert.match(panel, /当前密码/);
  assert.match(panel, /const currentPreview = isAdminDataClearPreviewComplete\(preview, range, selectedKeys\) \? preview : null;/);
  assert.match(panel, /const canSubmit = canOpenDialog[\s\S]*?phrase === ADMIN_DATA_CLEAR_CONFIRMATION;/);
  assert.match(panel, /previewIsCurrent && currentPreview\.totalRows === 0/);
  assert.match(panel, /所选范围暂无数据/);
  assert.match(panel, /按范围清空业务数据/);
  assert.match(panel, /外部同步积分事实始终保留/);
  assert.match(panel, /previewToken: currentPreview\.previewToken/);
  assert.match(schema, /业务目标（不含积分）/);
  assert.doesNotMatch(schema, /key: 'compute'/);
  assert.match(page, /<AdminDataClearPanel onDataChanged=\{onDataChanged\}/);
  assert.match(page, /const canClear = user\?\.role === 'super_admin'\s*&& hasPermission\(user, PERMISSIONS\.CLEAR_DATA\);/);
  assert.match(page, /id="admin-clear-all-title"/);
  assert.match(page, /\/api\/admin\/data\/clear-all\/preview/);
  assert.match(page, /authAwareFetch\('\/api\/admin\/data\/clear-all'/);
  assert.doesNotMatch(page, /一键清空/);
});

test('admin data clear panel rejects obsolete preview writes and centralizes secret cleanup', () => {
  const panel = readFileSync(new URL('./components/AdminDataClearPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /isAdminDataClearPreviewComplete/);
  assert.match(panel, /if \(!isAdminDataClearPreviewComplete\(body, \{ startDate, endDate \}, selectedKeys\)\) throw new Error/);
  assert.doesNotMatch(panel, /function previewMatchesScope/);
  assert.match(panel, /import \{ useEffect, useMemo, useRef, useState \} from 'react';/);
  assert.match(panel, /const previewRequestRef = useRef\(0\);/);
  assert.match(panel, /const requestId = previewRequestRef\.current \+ 1;\s*previewRequestRef\.current = requestId;/);
  assert.match(panel, /let active = true;\s*const isCurrentRequest = \(\) => active && previewRequestRef\.current === requestId;/);
  assert.match(panel, /const body = await responseJson\(response\);\s*if \(!isCurrentRequest\(\)\) return;[\s\S]*?if \(!isCurrentRequest\(\)\) return;\s*setPreview\(body\);\s*if \(!isCurrentRequest\(\)\) return;\s*setPreviewStatus\('ready'\);/);
  assert.match(panel, /\.catch\(\(error\) => \{\s*if \(!isCurrentRequest\(\)\) return;[\s\S]*?setPreviewStatus\('error'\);\s*if \(!isCurrentRequest\(\)\) return;\s*setPreviewMessage/);
  assert.match(panel, /return \(\) => \{\s*active = false;\s*controller\.abort\(\);\s*\};/);
  assert.match(panel, /function handleDialogClose\(\) \{\s*setPassword\(''\);\s*setPhrase\(''\);\s*setDialogOpen\(false\);\s*\}/);
  assert.match(panel, /onClose=\{handleDialogClose\}/);
  assert.equal((panel.match(/onClick=\{handleDialogClose\}/g) || []).length, 2);
  assert.match(panel, /if \(body\?\.code === 'INVALID_CURRENT_PASSWORD'\) setPassword\(''\);/);
  assert.match(panel, /\} catch \(error\) \{\s*setSubmitStatus\('error'\);\s*setSubmitMessage\(error\.message \|\| '清除失败'\);\s*\}/);
});

test('keeps lazy page switches silent without the loading page text', () => {
  assert.match(appSource, /const loadDeliveryPanelChunk = \(\) => import\('\.\/components\/DeliveryPanel'\);/);
  assert.match(appSource, /const DeliveryPanel = lazy\(loadDeliveryPanelChunk\);/);
  assert.match(appSource, /<Suspense fallback=\{null\}>[\s\S]*?\{isMaintenancePage \? \(/);
  assert.doesNotMatch(appSource, /正在加载页面/);
  assert.doesNotMatch(appSource, /<main className="dash-data-state" role="status"><b>正在加载页面<\/b><\/main>/);
});

test('adds an actionable data update monitor page to maintenance mode', () => {
  assert.match(mockSource, /\{ key: 'update-monitor-maintenance', name: '数据更新看板', icon: 'monitor' \}/);
  assert.match(maintenancePageSource, /const READONLY_MAINTENANCE_PAGES = new Set\(\['update-monitor-maintenance'\]\);/);
  assert.match(maintenancePageSource, /const UpdateMonitorMaintenancePage = forwardRef\(function UpdateMonitorMaintenancePage/);
  assert.match(maintenancePageSource, /'update-monitor-maintenance': UpdateMonitorMaintenancePage/);
  assert.match(maintenancePageSource, /export default function MaintenancePage\(\{[\s\S]*?user,[\s\S]*?onDataChanged,[\s\S]*?\}\)/);
  assert.match(
    maintenancePageSource,
    /case 'update-monitor-maintenance': return \{[\s\S]*?monitor: d,[\s\S]*?lastLoadedAt,[\s\S]*?user,[\s\S]*?onRefreshMonitor: \(\) => setDataVersion\(\(v\) => v \+ 1\),[\s\S]*?onDataChanged,[\s\S]*?onComputeSyncComplete,[\s\S]*?onNavigatePage,[\s\S]*?\};/,
  );
  assert.doesNotMatch(updateMonitorPageSource, /<CrmSyncControl/);
  assert.match(updateMonitorPageSource, /const crmSync = useCrmSync\(\{/);
  assert.match(updateMonitorPageSource, /async function syncPlatformData\(\)/);
  assert.match(updateMonitorPageSource, /authAwareFetch\('\/api\/compute-sync'/);
  assert.match(updateMonitorPageSource, /更新全部正式 API 数据/);
  assert.match(updateMonitorPageSource, /<th>更新<\/th>/);
  assert.match(updateMonitorPageSource, /onClick=\{\(\) => updateGroup\(group\)\}/);
  assert.match(updateMonitorPageSource, /\{group\.updateLabel\}/);
  assert.match(appSource, /<MaintenancePage[\s\S]*?activePage=\{activeMaintenanceMenu\}[\s\S]*?user=\{authState\.user\}/);
  assert.match(appSource, /<MaintenancePage[\s\S]*?onComputeSyncComplete=\{handleComputeSyncComplete\}[\s\S]*?onNavigatePage=\{handleSidebarChange\}/);
  assert.match(maintenancePageSource, /const isReadonlyPage = READONLY_MAINTENANCE_PAGES\.has\(activePage\);/);
  assert.match(maintenancePageSource, /showWriteActions=\{!isReadonlyPage\}/);
  assert.match(maintenancePageSource, /数据组更新状态/);
  assert.match(
    maintenancePageSource,
    /\{ key: 'increase', label: '已到数' \},\s*\n\s*\{ key: 'stale', label: '更新延迟' \},\s*\n\s*\{ key: 'empty', label: '暂无数据' \},\s*\n\s*\{ key: 'error', label: '检查异常' \}/,
  );
  assert.match(maintenancePageSource, /return Number\(summary\.updated \|\| 0\) \+ Number\(summary\.currentMonth \|\| 0\);/);
  assert.match(maintenancePageSource, /const UPDATE_MONITOR_REFRESH_MS = 60 \* 60 \* 1000;/);
  assert.match(maintenancePageSource, /function formatUpdateMonitorAge\(value, nowMs = Date\.now\(\)\)/);
  assert.match(maintenancePageSource, /function isUpdateMonitorGroupInFilter\(group, key\)/);
  assert.match(maintenancePageSource, /key === 'increase'\) return group\.status === 'updated' \|\| group\.status === 'current_month';/);
  assert.match(maintenancePageSource, /const \[selectedFilters, setSelectedFilters\] = useState\(\[\]\);/);
  assert.match(maintenancePageSource, /selectedFilters\.some\(\(key\) => isUpdateMonitorGroupInFilter\(group, key\)\)/);
  assert.match(maintenancePageSource, /function toggleStatusFilter\(key\)/);
  assert.match(maintenancePageSource, /className="mnt-update-summary-card-head"/);
  assert.match(maintenancePageSource, /className="mnt-update-summary-filter" aria-hidden="true"/);
  assert.match(maintenancePageSource, /\{selected \? '✓ 已筛选' : '＋ 筛选'\}/);
  assert.match(maintenancePageSource, /className="mnt-update-summary-value"/);
  assert.match(maintenancePageSource, /className="mnt-update-summary-unit">个数据组<\/span>/);
  assert.match(maintenancePageSource, /className="mnt-update-summary-check"/);
  assert.match(maintenancePageSource, /type="checkbox"/);
  assert.doesNotMatch(maintenancePageSource, /aria-pressed=\{selected\}/);
  assert.doesNotMatch(maintenancePageSource, /mnt-update-summary-description/);
  const updateSummaryCardBlock = cssRuleBody(maintenancePageCss, '.mnt-update-summary-card');
  assert.match(updateSummaryCardBlock, /border:\s*1px solid var\(--line-2\);/);
  assert.match(updateSummaryCardBlock, /background:\s*transparent;/);
  assert.match(updateSummaryCardBlock, /backdrop-filter:\s*var\(--glass-blur\);/);
  assert.match(updateSummaryCardBlock, /box-shadow:\s*var\(--glass-shadow\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card::before\s*\{[\s\S]*?background:\s*var\(--mnt-update-tone\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card--increase\s*\{\s*--mnt-update-tone:\s*var\(--semantic-success-muted\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card--stale\s*\{\s*--mnt-update-tone:\s*var\(--semantic-warning\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card--empty\s*\{\s*--mnt-update-tone:\s*var\(--muted\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card--error\s*\{\s*--mnt-update-tone:\s*var\(--semantic-risk\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-check\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?clip:\s*rect\(0,\s*0,\s*0,\s*0\);/);
  assert.match(maintenancePageCss, /@media \(max-width:\s*720px\)\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(maintenancePageSource, /数据拉取 \$\{formatUpdateMonitorAge\(lastLoadedAt \|\| monitor\?\.checkedAt, relativeNow\)\}/);
  assert.match(maintenancePageSource, /window\.setInterval\(\(\) => \{\s*\n\s*setDataVersion\(\(v\) => v \+ 1\);\s*\n\s*\}, UPDATE_MONITOR_REFRESH_MS\)/);
  assert.match(maintenancePageSource, /setLastLoadedAt\(new Date\(\)\.toISOString\(\)\);/);
  assert.match(maintenancePageSource, /const pageRenderKey = activePage === 'update-monitor-maintenance'\s*\n\s*\? `\$\{activePage\}-\$\{year\}`\s*\n\s*: `\$\{activePage\}-\$\{year\}-\$\{dataVersion\}-\$\{data\?\.reportingDate \|\| ''\}`;/);
  assert.match(maintenancePageSource, /key=\{pageRenderKey\}/);
  assert.match(maintenancePageSource, /visibleGroups\.map/);
  assert.doesNotMatch(maintenancePageSource, /mnt-update-name-meta/);
  // 按钮文案只认后端 updateLabel，前端不再按 syncKey/updateTarget 重推一份。
  assert.match(maintenancePageSource, /\{group\.updateLabel\}/);
  assert.doesNotMatch(maintenancePageSource, /function groupActionLabel/);
  assert.doesNotMatch(updateMonitorPageSource, /<th>数据表<\/th>/);
  assert.doesNotMatch(updateMonitorPageSource, /<td><code>\{group\.table\}<\/code><\/td>/);
  assert.doesNotMatch(maintenancePageSource, /UPDATE_MONITOR_FILTER_OPTIONS/);
  assert.doesNotMatch(maintenancePageSource, /statusFilter/);
  assert.doesNotMatch(maintenancePageSource, /className="mnt-update-filterbar"/);
  assert.doesNotMatch(maintenancePageSource, /\{ key: 'updated', label: '今日已更新' \}/);
  assert.doesNotMatch(maintenancePageSource, /\{ key: 'currentMonth', label: '本月有数据' \}/);
  assert.match(maintenancePageSource, /mnt-update-status--updated/);
  assert.doesNotMatch(maintenancePageSource, /function getUpdateSignal\(status\)/);
  assert.doesNotMatch(maintenancePageSource, /UpdateMonitorBeacon/);
  assert.doesNotMatch(maintenancePageSource, /mnt-update-beacon/);
  assert.doesNotMatch(maintenancePageSource, /mnt-update-signal/);
  assert.match(maintenancePageCss, /\.mnt-update-summary\s*\{/);
  assert.match(maintenancePageCss, /grid-template-columns: repeat\(4, minmax\(88px, 1fr\)\)/);
  assert.doesNotMatch(maintenancePageCss, /grid-template-columns: repeat\(2, minmax\(120px, 1fr\)\)/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-value strong\s*\{[\s\S]*?color: var\(--mnt-update-tone\);/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card--selected/);
  assert.match(maintenancePageCss, /justify-content: space-between/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-card \.mnt-update-summary-card-head\s*\{[\s\S]*?display: flex;[\s\S]*?justify-content: space-between;[\s\S]*?width: 100%;/);
  assert.match(maintenancePageCss, /\.mnt-update-summary-check\s*\{/);
  assert.doesNotMatch(maintenancePageCss, /\.mnt-update-filterbar\s*\{/);
  assert.match(maintenancePageCss, /width: 150px/);
  assert.match(maintenancePageCss, /\.mnt-update-status--updated\s*\{[\s\S]*?color: var\(--good\);/);
  assert.doesNotMatch(maintenancePageCss, /mnt-update-beacon/);
  assert.doesNotMatch(maintenancePageCss, /mnt-update-signal/);
  assert.match(maintenancePageCss, /\.mnt-update-status--stale,\s*\n\.mnt-update-status--error/);
  assert.doesNotMatch(maintenancePageCss, /@keyframes mntUpdateBeaconPulse/);
});

test('builds the target and cost maintenance pages from reference matrix content', () => {
  assert.match(maintenancePageSource, /MAINTENANCE_PERIOD_COLUMNS/);
  assert.match(maintenancePageSource, /import \{ fetchMaintenanceData \} from '\.\.\/data\/maintenanceLiveData\.js';/);
  assert.match(maintenancePageSource, /case 'target-maintenance': return \{ rows: d\.rows, orgTree: d\.orgTree, actualWritePolicy: d\.actualWritePolicy, reportingDate: d\.reportingDate \};/);
  assert.match(maintenancePageSource, /下载模板/);
  assert.match(maintenancePageSource, /Excel导入/);
  assert.match(maintenancePageSource, /保存目标/);
  assert.match(maintenancePageSource, /年度目标/);
  assert.match(maintenancePageSource, /目标维护/);
  assert.match(maintenancePageSource, /case 'cost-maintenance': return \{ costChannels: d\.channels, costRows: d\.rows, laborRows: d\.laborRows \};/);
  assert.match(maintenancePageSource, /业务大类成本维护/);
  assert.match(maintenancePageSource, /部门人力成本/);
  assert.match(maintenancePageSource, /交付部人力成本/);
  assert.match(maintenancePageSource, /销售自动汇总 \/ 市场与交付独立填写/);
  assert.match(maintenancePageSource, /handleDepartmentLaborEdit\(row\.id, column\.key, e\.target\.value\)/);
  assert.match(maintenancePageSource, /handleCostFieldEdit\(row\.id, column\.key, 'operations'/);
  assert.match(maintenancePageSource, /handleCostFieldEdit\(row\.id, column\.key, 'labor'/);
  assert.match(maintenancePageSource, /保存成本/);
});

test('cost maintenance cells: editable costs plus readonly refund and 费比, no deals or revenue lines', () => {
  assert.doesNotMatch(maintenancePageSource, /<div className="mnt-mini-line">赢单 \{formatWan\(period\.actual\)\}<\/div>/);
  // 成交单数已移除；毛回款/净回款也不再展示（ROI 已删除，改用费比）；退款冲减为只读事实。
  assert.doesNotMatch(maintenancePageSource, /成交 \{period\.deals\} 单/);
  assert.doesNotMatch(maintenancePageSource, /<span>收入调整<\/span>/);
  assert.doesNotMatch(maintenancePageSource, /毛回款 \{formatWan\(period\.actual\)\}/);
  assert.doesNotMatch(maintenancePageSource, /净回款 \{formatWan\(period\.netRecovered\)\}/);
  assert.doesNotMatch(maintenancePageSource, /formatRoiDisplay|period\.roi/);
  assert.match(maintenancePageSource, /<span>运营<\/span>[\s\S]*?<span>人力<\/span>[\s\S]*?合计 \{formatWanOrDash\(period\.totalCost\)\}[\s\S]*?退款冲减 \{formatWanOrDash\(period\.refund\)\}[\s\S]*?费比 \{formatCostRatioDisplay\(period\)\}/);
});

test('omits template download controls from the import dialog', () => {
  assert.doesNotMatch(maintenanceImportDialogSource, /downloadTemplateBundle/);
  assert.doesNotMatch(maintenanceImportDialogSource, /handleDownloadTemplate/);
  assert.doesNotMatch(maintenanceImportDialogSource, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); handleDownloadTemplate\(\); \}\}/);
  assert.doesNotMatch(maintenanceImportDialogSource, /onClick=\{handleDownloadTemplate\}/);
});

test('keeps target maintenance completed amount and percent on one line', () => {
  assert.match(maintenancePageSource, /function formatWanCompact\(value\) \{[\s\S]*?return formatWan\(value\)\.replace\(\/\\s\+\/g, ''\);[\s\S]*?\}/);
  assert.match(maintenancePageSource, /function ProgressLine\(\{ period \}\) \{[\s\S]*?const progressText = period\?\.target \? formatPct\(period\.pct\) : '未设目标';[\s\S]*?<div className="mnt-mini-line">完成\{formatWanCompact\(period\?\.actual\)\} · \{progressText\}<\/div>/);
  assert.doesNotMatch(maintenancePageSource, /mnt-mini-line--pct/);
  assert.doesNotMatch(maintenancePageCss, /\.mnt-mini-line--pct/);
});

test('keeps target maintenance periods in one scrollable table without pinned summary columns', () => {
  assert.match(maintenancePageSource, /import \{[\s\S]*?MAINTENANCE_PERIOD_COLUMNS/);
  assert.match(maintenancePageSource, /import \{ buildTargetPlanningColumns, describeFuturePlanningWindow \} from '\.\.\/lib\/targetPlanningPeriod\.js';/);
  assert.match(maintenancePageSource, /const targetPeriodColumns = useMemo\(\(\) => buildTargetPlanningColumns\(/);
  assert.doesNotMatch(maintenancePageSource, /TARGET_FIXED_PERIOD_COLUMNS/);
  assert.doesNotMatch(maintenancePageSource, /TARGET_SCROLL_PERIOD_COLUMNS/);
  assert.doesNotMatch(maintenancePageSource, /targetPinned/);
  assert.doesNotMatch(maintenancePageSource, /pinnedQuarterColumns/);
  assert.doesNotMatch(maintenancePageSource, /fixedKeys/);
  assert.doesNotMatch(maintenancePageSource, /quarterKey/);
  assert.match(maintenancePageSource, /data-target-current-month=\{column\.targetCurrentMonth \? 'true' : undefined\}/);
  assert.match(maintenancePageSource, /data-target-phase=\{column\.targetPhase \|\| undefined\}/);
});

test('builds the organization maintenance page separately from business category controls', () => {
  const orgPageSource = maintenancePageSource.match(/const OrgMaintenancePage[\s\S]*?(?=const BusinessCategoryMaintenancePage)/)?.[0] ?? '';
  assert.match(maintenancePageSource, /case 'org-maintenance': return \{ departments: d\.departments, users: d\.users, performanceYear: d\.performanceYear \};/);
  assert.match(maintenancePageSource, /新增组织/);
  assert.match(maintenancePageSource, /新增人员/);
  assert.doesNotMatch(maintenancePageSource, /更新 BI 销售人员/);
  assert.match(maintenancePageSource, /BI组织架构/);
  assert.match(maintenancePageSource, /人员与业务角色/);
  // 编码由系统自动维护，组织页不再展示"人员编码"列。
  assert.doesNotMatch(maintenancePageSource, /人员编码/);
  assert.match(maintenancePageSource, /销售<\/label>/);
  assert.match(maintenancePageSource, /交付<\/label>/);
  assert.match(maintenancePageSource, /客户成功<\/label>/);
  assert.match(maintenancePageSource, /业绩来自事实表，只读不可手改/);
  assert.doesNotMatch(orgPageSource, /新增大类|新增来源|卫瓴线索来源/);
});

test('keeps cost maintenance sticky first columns opaque while horizontally scrolling', () => {
  const matrixWrapBlock = cssRuleBody(maintenancePageCss, '.mnt-matrix-wrap');
  const sharedFirstColumnIndex = maintenancePageCss.indexOf('.mnt-matrix th:first-child,');
  const costFirstColumnIndex = maintenancePageCss.indexOf('.mnt-matrix--cost th:first-child,');

  // sticky 名称列把主题 tint 叠在 var(--bg) 上，既能随主题变亮，也保持真正不透明。
  assert.match(matrixWrapBlock, /--mnt-cost-sticky-bg:\s*linear-gradient\(var\(--table-sticky-overlay\), var\(--table-sticky-overlay\)\), var\(--bg\);/);
  assert.ok(costFirstColumnIndex > sharedFirstColumnIndex);
  assert.match(maintenancePageCss, /\.mnt-matrix--cost th:first-child,\s*[\s\S]*?\.mnt-matrix--labor td:first-child \{[\s\S]*?background:\s*var\(--mnt-cost-sticky-bg\);[\s\S]*?backdrop-filter:\s*blur\(14px\);/);
  assert.match(maintenancePageCss, /\.mnt-matrix--cost tbody tr:hover td:first-child,\s*[\s\S]*?\.mnt-matrix--labor tbody tr:hover td:first-child \{[\s\S]*?background:\s*var\(--mnt-cost-sticky-hover-bg\);/);
  assert.match(maintenancePageCss, /\.mnt-matrix--cost tbody tr\.mnt-row--selected td:first-child,\s*[\s\S]*?\.mnt-matrix--labor tbody tr\.mnt-row--selected td:first-child \{[\s\S]*?background:\s*var\(--mnt-cost-sticky-selected-bg\);/);
});

test('keeps maintenance sticky table headers opaque while vertically scrolling', () => {
  const headBlock = cssRuleBody(maintenancePageCss, '.mnt-matrix th,\n.mnt-user-table th');

  // <th> 上的 backdrop-filter 不生效，表头必须把主题 tint 叠加铺在 var(--bg) 上，否则滚上去的数据行会透出来。
  assert.match(headBlock, /background:\s*linear-gradient\(var\(--table-header-overlay\), var\(--table-header-overlay\)\), var\(--bg\);/);
  assert.doesNotMatch(headBlock, /backdrop-filter:/);
  assert.match(cssRuleBody(maintenancePageCss, '.mnt-matrix th:first-child'), /background:\s*linear-gradient\(var\(--table-sticky-overlay\), var\(--table-sticky-overlay\)\), var\(--bg\);/);
  assert.match(cssRuleBody(maintenancePageCss, '.mnt-matrix--target th:first-child'), /background:\s*linear-gradient\(var\(--table-header-overlay\), var\(--table-header-overlay\)\), var\(--bg\);/);
});

test('lifts midnight table headers and sticky columns without changing the other themes', () => {
  assert.match(indexCss, /:root,\s*:root\[data-theme="dark"\][\s\S]*?--table-header-overlay:rgba\(0,0,0,\.16\);[\s\S]*?--table-sticky-overlay:rgba\(0,0,0,\.14\);/);
  assert.match(indexCss, /:root\[data-theme="midnight"\][\s\S]*?--table-header-overlay:rgba\(151,163,255,\.13\);[\s\S]*?--table-sticky-overlay:rgba\(151,163,255,\.09\);/);
  assert.match(indexCss, /:root\[data-theme="light"\][\s\S]*?--table-header-overlay:rgba\(0,0,0,\.16\);[\s\S]*?--table-sticky-overlay:rgba\(0,0,0,\.14\);/);
});

test('keeps the maintenance year dropdown compact in the toolbar', () => {
  const yearControlBlock = cssRuleBody(maintenancePageCss, '.mnt-toolbar .mnt-year-control');

  assert.match(maintenancePageSource, /className="mnt-control mnt-year-control" value=\{year\} onChange=\{handleYearChange\} aria-label="目标年份"/);
  assert.match(maintenancePageSource, /className="mnt-control mnt-year-control" value=\{year\} onChange=\{handleYearChange\} aria-label="成本维护年份"/);
  assert.match(yearControlBlock, /width:\s*116px;/);
  assert.match(yearControlBlock, /flex-basis:\s*116px;/);
});

test('uses GlassSelect for maintenance and import dropdown controls', () => {
  assert.match(maintenancePageSource, /import GlassSelect from '\.\/GlassSelect\.jsx';/);
  assert.match(maintenanceImportDialogSource, /import GlassSelect from '\.\/GlassSelect\.jsx';/);
  assert.doesNotMatch(maintenancePageSource, /<select[\s>]/);
  assert.doesNotMatch(maintenancePageSource, /<option[\s>]/);
  assert.doesNotMatch(maintenanceImportDialogSource, /<select[\s>]/);
  assert.doesNotMatch(maintenanceImportDialogSource, /<option[\s>]/);
  assert.match(maintenancePageSource, /const departmentChoices = useMemo\(\(\) => makeSelectOptions\(departments\), \[departments\]\);/);
  assert.match(maintenancePageSource, /aria-label=\{`\$\{user\.name\}所属组织`\} options=\{departmentChoices\}/);
  assert.match(maintenanceImportDialogSource, /const sheetOptions = useMemo\(/);
  assert.match(maintenanceImportDialogSource, /aria-label="选择工作表" options=\{sheetOptions\}/);
});

test('uses fixed 15-day compute trend sliders that only pan left and right', () => {
  assert.doesNotMatch(computePageSource, /const MIN_VISIBLE_TREND_BARS = 3;/);
  assert.match(computePageSource, /const DEFAULT_VISIBLE_TREND_DAYS = 15;/);
  assert.match(computePageSource, /const showSlider = days\.length > DEFAULT_VISIBLE_TREND_DAYS;/);
  assert.match(computePageSource, /function getTrendZoomRange\(pointCount\) \{/);
  assert.match(computePageSource, /const lastIndex = Math\.max\(0, pointCount - 1\);/);
  assert.match(computePageSource, /const sliderValueSpan = Math\.min\(DEFAULT_VISIBLE_TREND_DAYS - 1, lastIndex\);/);
  assert.match(computePageSource, /const sliderStartValue = Math\.max\(0, lastIndex - sliderValueSpan\);/);
  assert.match(computePageSource, /const sliderEndValue = lastIndex;/);
  assert.match(computePageSource, /sliderValueSpan,/);
  assert.match(computePageSource, /const \{ sliderStartValue, sliderEndValue, sliderValueSpan \} = getTrendZoomRange\(days\.length\);/);
  assert.equal((computePageSource.match(/getTrendZoomRange\(days\.length\)/g) ?? []).length, 2);
  assert.equal((computePageSource.match(/zoomLock:\s*true/g) ?? []).length, 4);
  assert.match(computePageSource, /dataZoom: showSlider \? \[/);
  assert.equal((computePageSource.match(/startValue:\s*sliderStartValue/g) ?? []).length, 4);
  assert.match(computePageSource, /endValue:\s*sliderEndValue/);
  assert.equal((computePageSource.match(/minValueSpan:\s*sliderValueSpan/g) ?? []).length, 4);
  assert.equal((computePageSource.match(/maxValueSpan:\s*sliderValueSpan/g) ?? []).length, 4);
  assert.doesNotMatch(computePageSource, /maxValueSpan,/);
  assert.doesNotMatch(computePageSource, /minValueSpan,\s*\n\s*maxValueSpan,\s*\n\s*zoomLock:\s*false/);
  assert.doesNotMatch(computePageSource, /sliderWindowSpan/);
  assert.doesNotMatch(computePageSource, /zoomLock:\s*false/);
  assert.match(computePageSource, /realtime:\s*true/);
  assert.match(computePageSource, /borderColor:\s*'rgba\(155,123,255,\.30\)'/);
  assert.match(computePageSource, /fillerColor:\s*'rgba\(224,164,92,\.16\)'/);
  assert.match(computePageSource, /shadowColor:\s*'rgba\(224,164,92,\.28\)'/);
  assert.match(computePageSource, /shadowBlur:\s*16/);
  assert.match(computePageSource, /className="cpu-trend-echart"/);
  assert.match(computePageCss, /\.cpu-trend-chart \{[\s\S]*?position:\s*relative;/);
  assert.match(computePageCss, /\.cpu-trend-echart \{[\s\S]*?height:\s*100% !important;/);
  assert.doesNotMatch(computePageCss, /\.cpu-trend-chart > div,\s*[\s\S]*?height:\s*100% !important;/);
  assert.doesNotMatch(computePageSource, /cpu-trend-slider-glow/);
  assert.doesNotMatch(computePageCss, /cpu-trend-slider-glow/);
  assert.doesNotMatch(computePageCss, /cpuSliderGlow/);
  assert.match(computePageSource, /type:\s*'slider'[\s\S]*?showDetail:\s*false[\s\S]*?brushSelect:\s*false/);
  assert.match(computePageSource, /grid:\s*\{ top: 42, left: 10, right: 12, bottom: showSlider \? 44 : 8, containLabel: true \}/);
  assert.match(computePageSource, /const trend = getComputeUsageTrend\(\{ dim, dateRange \}\);/);
  assert.match(computePageCss, /grid-template-areas:\s*"trend trend"\s*"capacity capacity"\s*"health health"\s*"version usage";/);
  assert.match(computePageCss, /\.cpu-panel--trend \{[\s\S]*?min-height:\s*560px;/);
  assert.match(computePageCss, /\.cpu-trend-chart \{[\s\S]*?min-height:\s*420px;/);
});

test('adds a linked full-width compute supply-demand card below usage trend', () => {
  assert.match(computePageSource, /function buildCapacityTrendOption\(\{ trend, tokens \}\)/);
  assert.match(computePageSource, /const capacityColor = tokens\.semanticCapacity;/);
  assert.match(computePageSource, /capacity:\s*point\.capacity \?\? 0/);
  assert.match(computePageSource, /const buckets = buildChronologicalTrendPoints\(trend\);/);
  // 两张趋势图共用同一个时序化助手，保证日期顺序一致。
  assert.equal((computePageSource.match(/const buckets = buildChronologicalTrendPoints\(trend\);/g) ?? []).length, 2);
  assert.match(computePageSource, /function buildChronologicalTrendPoints\(trend\) \{[\s\S]*?return buildTrendPoints\(trend\)\.reverse\(\);[\s\S]*?\}/);
  // 容量线用当日真实值，**不再**按今天的 KPI 反向拉伸整段历史。
  // 旧写法 capacityScale = totalCapacity / trend[0].capacity 会把 2026-07-21 当天
  // 真实的 280,014 万点显示成 297,275 万点（放大 6.16%），图上没有一天是真数。
  assert.match(computePageSource, /const capacity = buckets\.map\(\(point\) => Math\.round\(point\.capacity\)\);/);
  assert.doesNotMatch(computePageSource, /capacityScale/);
  assert.match(computePageSource, /const usage = buckets\.map\(\(point\) => Number\(point\.usage\) \|\| 0\);/);
  assert.match(computePageSource, /const utilization = buckets\.map\(\(point, index\) => percentOf\(usage\[index\], capacity\[index\]\)\);/);
  assert.match(computePageSource, /const capacityTrendOption = useMemo\([\s\S]*?buildCapacityTrendOption\(\{ trend, tokens \}\),[\s\S]*?\[trend, tokens\]/);
  assert.match(computePageSource, /title=\{`\$\{periodLabel\}积分供需关系`\}/);
  // 两个数不同源（KPI 取 getPlatformBoard.total，日序列取 last_30_day_pool[].pool，
  // 实测差约 6%），差异写在图注里，不靠拉伸历史藏起来。
  assert.match(computePageSource, /sub="容量池取当日真实余额（与上方「可用积分池」不同源，约差 6%）· 利用率为日耗占池比"/);
  assert.match(computePageSource, /className="cpu-panel--capacity-trend"/);
  assert.match(computePageSource, /className="cpu-capacity-chart"/);
  assert.match(computePageSource, /className="cpu-capacity-echart"/);
  assert.match(computePageSource, /option=\{capacityTrendOption\}/);
  assert.match(computePageSource, /name:\s*'积分总容量'[\s\S]*?type:\s*'line'[\s\S]*?smooth:\s*true[\s\S]*?areaStyle:/);
  assert.match(computePageSource, /name:\s*'算力用量'[\s\S]*?type:\s*'bar'/);
  assert.match(computePageSource, /name:\s*'利用率'[\s\S]*?type:\s*'line'[\s\S]*?yAxisIndex:\s*1/);
  assert.match(computePageSource, /tooltipRow\(\{ color: utilizationColor, label: '利用率', value: formatPct\(utilizationValue\) \}\)/);
  assert.match(computePageSource, /fillerColor:\s*'rgba\(126,167,255,\.22\)'/);
  assert.match(computePageSource, /borderColor:\s*'rgba\(126,167,255,\.34\)'/);
  assert.match(computePageSource, /shadowColor:\s*'rgba\(126,167,255,\.42\)'/);
  assert.match(computePageCss, /\.cpu-panel--capacity-trend \{[\s\S]*?grid-area:\s*capacity;[\s\S]*?min-height:\s*430px;/);
  assert.match(computePageCss, /\.cpu-capacity-chart \{[\s\S]*?min-height:\s*300px;/);
  assert.match(computePageCss, /\.cpu-capacity-echart \{[\s\S]*?height:\s*100% !important;/);
});

test('uses the overview half-ring palette for compute donut charts', () => {
  assert.match(computePageSource, /const COMPUTE_RING_COLORS = \[[\s\S]*?CATEGORICAL\.violet[\s\S]*?CATEGORICAL\.cyan[\s\S]*?CATEGORICAL\.magenta[\s\S]*?CATEGORICAL\.amber[\s\S]*?CATEGORICAL\.slateFaint[\s\S]*?CATEGORICAL\.violetSoft[\s\S]*?CATEGORICAL\.blue[\s\S]*?CATEGORICAL\.slate/);
  assert.doesNotMatch(computePageSource, /const COMPUTE_RING_COLORS = \[[\s\S]*?'#9EDCFF'[\s\S]*?\];/);
  assert.match(computePageSource, /function applyComputeRingPalette\(data\)/);
  assert.match(computePageSource, /sort\(\(a, b\) => b\.value - a\.value\)/);
  assert.match(computePageSource, /const versionPieData = useMemo\(\s*\(\) => applyComputeRingPalette\(versions\),/);
  assert.match(computePageSource, /const distributionPieData = useMemo\(\s*\(\) => applyComputeRingPalette\(distribution\),/);
  assert.match(computePageSource, /buildPieOption\(\{ data: versionPieData, tokens, unitLabel: '消耗权重', naturalLabelLayout: true \}\)/);
  assert.match(computePageSource, /buildPieOption\(\{ data: distributionPieData, tokens, unitLabel: '客户占比权重' \}\)/);
  assert.match(computePageSource, /label:\s*\{[\s\S]*?overflow:\s*'none',[\s\S]*?formatter:\s*formatComputePieLabel/);
  assert.match(computePageSource, /name:\s*\{[\s\S]*?overflow:\s*'none'/);
  assert.match(computePageSource, /value:\s*\{[\s\S]*?overflow:\s*'none'/);
  assert.doesNotMatch(computePageSource, /name:\s*\{[\s\S]*?width:\s*170/);
  assert.doesNotMatch(computePageSource, /value:\s*\{[\s\S]*?width:\s*170/);
  assert.match(computePageSource, /borderRadius:\s*8,[\s\S]*?borderColor:\s*'rgba\(255, 255, 255, \.12\)'[\s\S]*?borderWidth:\s*2,[\s\S]*?shadowBlur:\s*22,[\s\S]*?shadowColor:\s*'rgba\(0, 0, 0, \.32\)'/);
  assert.doesNotMatch(computePageSource, /borderColor:\s*'rgba\(12,12,13,\.72\)'/);
});

test('surfaces compute KPI cards and customer actions', () => {
  // 首屏五张卡：可用积分池 · 到期冻结 · 新增积分 · 消耗积分 · 在用账户数。
  // 「算力利用率」与「年化利用率」都已删——两者与「到期冻结」回答同一个问题
  // （预付的积分用不用得掉），却因为按整池、整年、可互相调剂来算而给出更乐观的答案；
  // 同屏两个差 2.4 倍的答案会让人不信这一整行。年化唯一值钱的那半句
  // 「几年烧完 vs 合同中位几年」保留，移到「到期冻结」的 meta。
  assert.doesNotMatch(computePageSource, /label:\s*'算力利用率'/);
  assert.doesNotMatch(computePageSource, /label:\s*'年化利用率'/);
  assert.match(computePageSource, /label:\s*'到期冻结'/);
  assert.match(computePageSource, /label:\s*'新增积分'/);
  assert.match(computePageSource, /label:\s*'消耗积分'/);
  // 新增与消耗必须相邻，净增才不用心算；顺序也锁住：新增在前、消耗在后。
  assert.match(computePageSource, /label:\s*'新增积分'[\s\S]*?label:\s*'消耗积分'/);
  assert.doesNotMatch(computePageSource, /label:\s*'消耗积分'[\s\S]*?label:\s*'新增积分'/);
  // 「几年烧完 · 合同中位」这行现在挂在到期冻结下面。
  assert.match(computePageSource, /label:\s*'到期冻结'[\s\S]*?按此速度 \$\{burnYears\.toFixed\(2\)\} 年烧完 · 合同中位/);
  // 四个金额主数字**逐位打印、不带单位**：业务要拿它和后台管理系统逐位核对，
  // 折算成「28.39 亿点」核不了。折算前先取整——积分是底层单位 ÷5 来的，可能带小数。
  assert.match(computePageSource, /function formatExactPoints\(value\) \{\s*return formatInt\(Math\.round\(Number\(value\) \|\| 0\)\);/);
  assert.match(computePageSource, /label:\s*'可用积分池',\s*value:\s*formatExactPoints\(overview\.totalCapacity\)/);
  assert.match(computePageSource, /label:\s*'到期冻结',\s*value:\s*frozenKpiReady \? formatExactPoints\(health\.totalFrozen\) : '—'/);
  assert.match(computePageSource, /label:\s*'新增积分',\s*value:\s*formatExactPoints\(addedPoints\)/);
  assert.match(computePageSource, /label:\s*'消耗积分',\s*value:\s*formatExactPoints\(overview\.consumedCapacity\)/);
  // 窗口口径统一为滚动 30 天，不再出现「本月至今」。
  assert.match(computePageSource, /const consumedWindowDays = Number\(overview\.consumedWindowDays\) \|\| TRAILING_WINDOW_DAYS;/);
  assert.match(computePageSource, /const consumedWindowLabel = `近 \$\{consumedWindowDays\} 天`;/);
  assert.doesNotMatch(computePageSource, /本月至今 \$\{consumedWindowDays\} 天/);
  assert.match(computePageSource, /function buildExecutiveSnapshot\(\{ overview, trend, customerRows \}\)/);
  assert.match(computePageSource, /const zeroUsage = customerRows\.filter\(\(row\) => row\.isZeroUsage\)\.length;/);
  assert.doesNotMatch(computePageSource, /function buildExecutiveSnapshot\(\{ overview, trend, customerRows \}\)[\s\S]*?getDistributionValue\(distribution/);
  assert.match(computePageSource, /const LOW_BALANCE_POINTS = 200000;/);
  assert.match(computePageSource, /const HIGH_USAGE_POINTS = 80000;/);
  // 低回复率阈值从引擎取，页面不再另写一个——曾经页面 60、引擎 55，
  // 同一行客户在「风险标签」列与「健康分标记」列被判成相反结论（86 家 1.76 亿点）。
  assert.match(computePageSource, /const LOW_REPLY_RATE = COMPUTE_HEALTH_CONFIG\.lowReplyRate;/);
  assert.match(computePageSource, /function buildCustomerRiskProfile\(row\)/);
  assert.match(computePageSource, /<th>风险标签<\/th>/);
  assert.match(computePageSource, /<th>建议动作<\/th>/);
  assert.match(computePageSource, /className=\{`cpu-risk-tag cpu-risk-tag--\$\{tag\.tone\}`\}/);
  assert.match(computePageSource, /className="cpu-table__action"/);
  assert.match(computePageSource, /const versionInsight = useMemo\(\(\) => buildVersionInsight\(versionPieData\), \[versionPieData\]\);/);
  assert.match(computePageSource, /const distributionInsight = useMemo\(\(\) => buildDistributionInsight\(distributionPieData\), \[distributionPieData\]\);/);
  assert.match(computePageCss, /\.cpu-panel \{[\s\S]*?background:\s*var\(--dashboard-card-bg\);[\s\S]*?border:\s*1px solid var\(--dashboard-card-border\);/);
  assert.match(computePageCss, /\.cpu-panel-insight \{/);
  assert.match(computePageCss, /\.cpu-risk-tag--risk \{/);
  assert.match(computePageCss, /\.cpu-table__action \{/);
});

test('waits for completed customer sync before showing customer-derived KPI data', () => {
  assert.match(computePageSource, /const customerKpisReady = customerSyncState\.status === 'done';/);
  assert.match(computePageSource, /const customerHealthReady = customerKpisReady \|\| customerSyncState\.status === 'error';/);
  assert.match(computePageSource, /!customerHealthReady \|\| !hasSevenDayUsage \|\| !healthWindowReady/);
  assert.match(computePageSource, /const frozenKpiReady = customerKpisReady && Boolean\(health\);/);
  assert.match(
    computePageSource,
    /const customerKpiStatus = customerSyncState\.status === 'error'[\s\S]*?'客户数据同步失败，暂不展示'[\s\S]*?customerKpisReady[\s\S]*?'等待近 7 天口径落库'[\s\S]*?'等待全量客户同步完成';/,
  );

  const frozenKpi = computePageSource.match(/label: '到期冻结',[\s\S]*?tone: 'reply'/)?.[0] ?? '';
  assert.match(frozenKpi, /value: frozenKpiReady \? formatExactPoints\(health\.totalFrozen\) : '—'/);
  assert.match(frozenKpi, /meta: frozenKpiReady[\s\S]*?: customerKpiStatus/);
  assert.match(frozenKpi, /metaTitle: frozenKpiReady && burnYears/);
  assert.match(frozenKpi, /extra: frozenKpiReady \? `账上 \$\{formatPoints\(health\.totalBalance\)\}` : undefined/);

  const activeKpi = computePageSource.match(/label: '在用账户数',[\s\S]*?tone: 'active'/)?.[0] ?? '';
  assert.match(activeKpi, /value: customerKpisReady \? formatInt\(executive\.activeAccountCount\) : '—'/);
  assert.match(activeKpi, /sub: customerKpisReady \? `占付费版账户 \$\{formatPct\(executive\.activeAccountRate\)\}` : undefined/);
  assert.match(activeKpi, /meta: customerKpisReady[\s\S]*?: customerKpiStatus/);
});

test('uses mutually exclusive table-header sorting and pagination in compute customer ranking', () => {
  assert.match(computePageSource, /CUSTOMER_SORT_FIELDS = \[/);
  assert.match(computePageSource, /key:\s*'usage'[\s\S]*?label:\s*'近30天用量'[\s\S]*?getValue:\s*\(row\) => row\.usageWindow \?\? row\.usage/);
  // 剩余合同必须可排序——按它排出来的头部就是最急的续约名单。
  assert.match(computePageSource, /key:\s*'expiry'[\s\S]*?label:\s*'剩余合同'[\s\S]*?getValue:\s*\(row\) => \(row\.health \? row\.health\.daysToExpiry : null\)/);
  assert.match(computePageSource, /key:\s*'balance'[\s\S]*?label:\s*'积分余额'[\s\S]*?getValue:\s*\(row\) => row\.balance/);
  assert.match(computePageSource, /key:\s*'reply'[\s\S]*?label:\s*'平均回复率'[\s\S]*?getValue:\s*\(row\) => row\.averageReplyRate/);
  assert.doesNotMatch(computePageSource, /算力用量 \/ 全部/);
  assert.doesNotMatch(computePageSource, /算力余额 \/ 全部/);
  assert.doesNotMatch(computePageSource, /平均回复率 \/ 全部/);
  assert.match(computePageSource, /CUSTOMER_SORT_DIRECTIONS = \{[\s\S]*?asc:\s*'升序'[\s\S]*?desc:\s*'降序'/);
  assert.match(computePageSource, /CUSTOMER_COLUMN_FILTER_ALL = 'all';/);
  assert.match(computePageSource, /CUSTOMER_COLUMN_FILTERS = \[/);
  assert.match(computePageSource, /key:\s*'accountType'[\s\S]*?label:\s*'账号类型'/);
  assert.match(computePageSource, /key:\s*'salesOwner'[\s\S]*?label:\s*'销售负责人'/);
  assert.match(computePageSource, /key:\s*'successOwner'[\s\S]*?label:\s*'客成负责人'/);
  assert.match(computePageSource, /function buildInitialCustomerColumnFilters\(\)/);
  assert.match(computePageSource, /function buildCustomerColumnFilterOptions\(rows,\s*field\)/);
  assert.match(computePageSource, /function filterCustomerRowsByColumnFilters\(rows,\s*filters\)/);
  assert.match(computePageSource, /const \[customerSort,\s*setCustomerSort\] = useState\('usage-desc'\);/);
  assert.match(computePageSource, /const \[customerColumnFilters,\s*setCustomerColumnFilters\] = useState\(\(\) => buildInitialCustomerColumnFilters\(\)\);/);
  assert.match(computePageSource, /const \[openCustomerColumnFilter,\s*setOpenCustomerColumnFilter\] = useState\(null\);/);
  assert.match(computePageSource, /function getCustomerSortState\(sortKey = 'usage-desc'\)/);
  assert.match(computePageSource, /const sortMultiplier = sortDirection === 'asc' \? 1 : -1;/);
  assert.match(computePageSource, /const columnFilteredCustomers = useMemo\(\s*\(\) => filterCustomerRowsByColumnFilters\(customerRows, customerColumnFilters\),/);
  // 列筛选之后依次应用试用、过期续约、未启用、归因、健康分档、优先处理与交叉格筛选。
  assert.match(
    computePageSource,
    /const filteredCustomers = useMemo\([\s\S]*?filterCustomerRowsByFormalNeverUsed\([\s\S]*?filterCustomerRowsByRenewal\(\s*filterCustomerRowsByTrial\(columnFilteredCustomers, customerTrialFilter\),\s*customerRenewalFilter\s*\),\s*customerFormalNeverUsedFilter/,
  );
  // 交叉表每一格可点下钻；停放行的沉淀档按余额算，与引擎 crossTable 的 frozenOf 同口径。
  assert.match(computePageSource, /function filterCustomerRowsByCross\(rows,\s*crossFilter\)/);
  assert.match(computePageSource, /onClick=\{\(\) => onSelectCross\(row\.key, cell\.key\)\}/);
  // 到期冻结是「先做谁」的排序键：分数量速率、沉淀量存量，速率排不出存量。
  assert.match(computePageSource, /key:\s*'frozen'[\s\S]*?label:\s*'到期冻结'[\s\S]*?getValue:\s*\(row\) => \(row\.health \? row\.health\.frozen : null\)/);
  assert.match(computePageSource, /const sortedCustomers = useMemo\(\s*\(\) => sortCustomerRows\(filteredCustomers, customerSort\),/);
  assert.match(computePageSource, /function CustomerSortableHeader\(/);
  assert.match(computePageSource, /const isActive = activeSortField\.key === sortFieldKey;/);
  assert.match(computePageSource, /aria-pressed=\{isActive\}/);
  assert.match(computePageSource, /onClick=\{\(\) => onSortChange\(sortFieldKey\)\}/);
  assert.doesNotMatch(computePageSource, /CUSTOMER_FILTER_ALL/);
  assert.doesNotMatch(computePageSource, /customerVersionFilter/);
  assert.doesNotMatch(computePageSource, /customerSalesFilter/);
  assert.doesNotMatch(computePageSource, /function buildCustomerFilterOptions/);
  assert.doesNotMatch(computePageSource, /function filterCustomerRows\(/);
  assert.match(computePageSource, /const DEFAULT_CUSTOMER_PAGE_SIZE = 20;/);
  assert.match(computePageSource, /const CUSTOMER_PAGE_SIZE_OPTIONS = \[10, 20, 50, 100, 200, 500\];/);
  assert.match(computePageSource, /const \[customerPage,\s*setCustomerPage\] = useState\(1\);/);
  assert.match(computePageSource, /const \[customerPageSize,\s*setCustomerPageSize\] = useState\(DEFAULT_CUSTOMER_PAGE_SIZE\);/);
  assert.match(computePageSource, /const \[customerPageSizeMenuOpen,\s*setCustomerPageSizeMenuOpen\] = useState\(false\);/);
  assert.match(computePageSource, /customerPageCount = Math\.max\(1, Math\.ceil\(customerTotal \/ customerPageSize\)\);/);
  assert.match(computePageSource, /customerPageRows\.map\(\(customer\) => \(/);
  assert.match(computePageSource, /className="cpu-customer-toolbar"/);
  assert.doesNotMatch(computePageSource, /className="cpu-customer-filters"/);
  assert.doesNotMatch(computePageSource, /className=\{`cpu-sort-card/);
  assert.doesNotMatch(computePageSource, /className="cpu-sort-card__arrows"/);
  assert.doesNotMatch(computePageSource, /className="cpu-select-field"/);
  assert.doesNotMatch(computePageSource, /className="cpu-select-control"/);
  assert.doesNotMatch(computePageSource, /<span className="cpu-control-label">使用版本:<\/span>/);
  assert.doesNotMatch(computePageSource, /aria-label="销售负责人"/);
  assert.match(computePageSource, /className="cpu-pagination"/);
  assert.match(computePageSource, /<CustomerColumnHeader\s+label="账号类型"\s+filterKey="accountType"/);
  assert.match(computePageSource, /<CustomerColumnHeader\s+label="销售负责人"\s+filterKey="salesOwner"/);
  assert.match(computePageSource, /<CustomerColumnHeader\s+label="客成负责人"\s+filterKey="successOwner"/);
  assert.match(computePageSource, /<CustomerSortableHeader\s+label="近30天用量"\s+sortFieldKey="usage"/);
  assert.match(computePageSource, /<CustomerSortableHeader\s+label="积分余额"\s+sortFieldKey="balance"/);
  assert.match(computePageSource, /<CustomerSortableHeader\s+label="平均回复率"\s+sortFieldKey="reply"/);
  assert.match(computePageSource, /className="cpu-th-filter"/);
  assert.match(computePageSource, /className=\{`cpu-column-filter/);
  assert.match(computePageSource, /className="cpu-column-filter__menu"/);
  assert.match(computePageSource, /className=\{`cpu-column-filter__option/);
  assert.match(computePageSource, /共 \{formatInt\(customerTotal\)\} 条/);
  assert.match(computePageSource, /className=\{`cpu-page-size-select/);
  assert.match(computePageSource, /className="cpu-page-size-menu"/);
  assert.match(computePageSource, /className=\{`cpu-page-size-option/);
  assert.match(computePageSource, /\{customerPageSize\}条\/页/);
  assert.doesNotMatch(computePageSource, /className=\{`cpu-page-size__button/);
  assert.match(computePageCss, /\.cpu-customer-toolbar \{/);
  assert.doesNotMatch(computePageCss, /\.cpu-customer-filters \{/);
  assert.doesNotMatch(computePageCss, /\.cpu-sort-card \{/);
  assert.match(computePageCss, /\.cpu-sort-header \{/);
  assert.match(computePageCss, /\.cpu-sort-header__button \{/);
  assert.match(computePageCss, /\.cpu-sort-header__button--active \{/);
  assert.match(computePageCss, /\.cpu-sort-header__arrow--active \{/);
  assert.doesNotMatch(computePageCss, /\.cpu-select-control \{/);
  assert.match(computePageCss, /\.cpu-page-size-select \{/);
  assert.match(computePageCss, /\.cpu-page-size-menu \{/);
  assert.match(computePageCss, /\.cpu-page-size-option--active \{/);
  assert.match(computePageCss, /\.cpu-th-filter \{/);
  assert.match(computePageCss, /\.cpu-column-filter__trigger \{/);
  assert.match(computePageCss, /\.cpu-column-filter__menu \{/);
  assert.match(computePageCss, /\.cpu-column-filter__option--active \{/);
  assert.doesNotMatch(computePageCss, /\.cpu-page-size__button/);
  assert.match(computePageCss, /\.cpu-pagination \{/);
  assert.match(computePageCss, /\.cpu-page-button--active/);
});

test('folds the health-score cross table and drops its methodology footnote', () => {
  // 交叉表默认折叠：4 行 × 6 列的下钻网格摊开比这张卡其余部分加起来还高，
  // 而多数时候只要客户数；余额与下钻提示只在标题行 hover / focus 时出现。
  assert.match(computePageSource, /<details className="cpu-hs-fold cpu-hs-cross"/);
  assert.doesNotMatch(computePageSource, /<details className="cpu-hs-fold cpu-hs-cross"[^>]*\sopen/);
  assert.match(computePageSource, /const crossTotal = health\.crossTable\.reduce\(/);
  assert.match(
    computePageSource,
    /className="cpu-hs-fold__primary"[\s\S]*?cpu-hs-fold__title">分档 × 积分余额[\s\S]*?cpu-hs-fold__count">参与打分 <b>\{formatInt\(crossTotal\.count\)\}<\/b> 家/,
  );
  assert.match(computePageSource, /className="cpu-hs-fold__details" aria-hidden="true"/);
  assert.match(computePageSource, /className="cpu-hs-fold__note"/);
  assert.match(computePageSource, /余额 \{formatExactPoints\(crossTotal\.balance\)\} 点，点击展开或收起交叉表/);
  assert.match(computePageCss, /\.cpu-hs-fold \{/);
  assert.match(computePageCss, /\.cpu-hs-fold__details \{[\s\S]*?max-height:\s*0;[\s\S]*?opacity:\s*0;[\s\S]*?transition:/);
  assert.match(
    computePageCss,
    /\.cpu-hs-fold > summary:hover \.cpu-hs-fold__details,[\s\S]*?\.cpu-hs-fold > summary:focus-visible \.cpu-hs-fold__details \{[\s\S]*?max-height:\s*44px;[\s\S]*?opacity:\s*1;/,
  );
  assert.match(computePageCss, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.cpu-hs-fold__details\s*\{[\s\S]*?transition:\s*none;/);
  assert.match(computePageCss, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.cpu-hs-fold > summary::before,[\s\S]*?transition:\s*none;/);
  assert.match(computePageCss, /\.cpu-hs-fold\[open\] > summary::before \{[\s\S]*?transform:\s*rotate\(45deg\);/);
  assert.match(computePageCss, /\.cpu-hs-cross__scroll \{[\s\S]*?overflow-x:\s*auto;/);
  // 「健康分只有两个维度…」那段方法论小字已删——它讲的是模型怎么算的，
  // 是给审计和交接看的，写在 lib/computeHealth.js 的注释里更合适。
  assert.doesNotMatch(computePageSource, /健康分只有两个维度/);
  assert.doesNotMatch(computePageSource, /festivalCoefficient/);
  // 分区靠分隔线 + 留白，**不给子块套边框**：给五块各加一个同款边框的做法
  // 只会让卡框里再叠五个一模一样的圆角矩形，读成五个并列的抽屉、没有主次。
  const healthSectionBlock = cssRuleBody(computePageCss, '.cpu-hs-section');
  assert.match(healthSectionBlock, /border-top:\s*1px solid var\(--line\);/);
  assert.doesNotMatch(healthSectionBlock, /border-radius|background/);
  // 每个分区标题自带一个中间档数字，形成 72+ → 20 → 13 三档。
  assert.match(computePageCss, /\.cpu-hs-section__figure \{[\s\S]*?font-size:\s*20px;/);
  assert.match(computePageSource, /className="cpu-hs-section__figure"/);
  assert.match(computePageSource, /className="cpu-hs-section cpu-hs-reasons"/);
  // 四档同排；默认只显示档名与户数，冻结额保留在单档的渐进披露与读屏文本中。
  assert.match(
    computePageCss,
    /\.cpu-hs-bands__legend \{[\s\S]*?grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-bands__chip \{[\s\S]*?position:\s*relative;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?gap:\s*0;/,
  );
  assert.match(computePageSource, /className="cpu-hs-bands__primary"/);
  assert.match(computePageSource, /className="cpu-hs-bands__secondary"/);
  assert.match(computePageSource, /className="cpu-hs-bands__secondary" aria-hidden="true"/);
  assert.match(computePageSource, /到期冻结 \{formatExactPoints\(band\.frozen\)\} 点，点击筛选/);
  assert.match(computePageCss, /\.cpu-hs-bands__secondary \{[\s\S]*?max-height:\s*0;[\s\S]*?opacity:\s*0;[\s\S]*?transition:/);
  assert.match(computePageCss, /\.cpu-hs-bands__chip:hover \.cpu-hs-bands__secondary,[\s\S]*?\.cpu-hs-bands__chip:focus-visible \.cpu-hs-bands__secondary \{[\s\S]*?max-height:\s*22px;[\s\S]*?opacity:\s*1;/);
});

test('health bands keep one count distribution and reveal expiry freeze per chip', () => {
  assert.match(
    computePageSource,
    /cpu-hs-bands__row-label">消耗户数[\s\S]*?flexGrow: band\.count/,
  );
  assert.doesNotMatch(computePageSource, /cpu-hs-bands__row-label">到期冻结额/);
  assert.doesNotMatch(computePageSource, /flexGrow: band\.frozen/);
  assert.match(
    computePageCss,
    /\.cpu-hs-bands__row\s*\{[\s\S]*?grid-template-columns:\s*72px minmax\(0,\s*1fr\);/,
  );
});

test('health card surfaces the structure contrast, top action and full-width reason table', () => {
  assert.match(computePageSource, /const bandFrozenTotal = scoredBands\.reduce\(/);
  assert.match(computePageSource, /const stuckBand = scoredBands\.find\(\(band\) => band\.key === 'stuck'\);/);
  assert.match(
    computePageSource,
    /cpu-hs-bands__takeaway[\s\S]*?percentOf\(stuckBand\.count, scoredCount\)[\s\S]*?percentOf\(stuckBand\.frozen, bandFrozenTotal\)/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs\s*\{[\s\S]*?grid-template-areas:\s*'hero bands'\s*'hero focus';/,
  );
  assert.match(
    computePageSource,
    /className="cpu-hs-focus__summary"[\s\S]*?cpu-hs-focus__title">优先处理[\s\S]*?formatInt\(health\.focus\.count\)[\s\S]*?<em>家<\/em>/,
  );
  assert.match(computePageSource, /className="cpu-hs-focus__details" aria-hidden="true"/);
  assert.match(computePageSource, /className="cpu-hs-focus__action"[\s\S]*?查看客户名单/);
  assert.match(computePageSource, /className="cpu-sr-only"[\s\S]*?到期冻结 \{formatExactPoints\(health\.focus\.frozen\)\} 点/);
  assert.match(
    computePageCss,
    /\.cpu-hs-reasons table\s*\{[\s\S]*?width:\s*100%;[\s\S]*?table-layout:\s*fixed;/,
  );
  assert.match(computePageCss, /\.cpu-hs-reasons thead th:nth-child\(4\)\s*\{\s*width:\s*48%;/);
  assert.match(computePageSource, /className="cpu-hs-reasons__count"/);
  assert.match(computePageSource, /className="cpu-hs-reasons__frozen/);
  assert.match(computePageCss, /\.cpu-hs-reasons td\.cpu-hs-reasons__count b \{[\s\S]*?font-size:\s*15px;[\s\S]*?font-weight:\s*840;/);
  assert.match(computePageCss, /\.cpu-hs-reasons td\.cpu-hs-reasons__frozen,[\s\S]*?color:\s*var\(--faint\);[\s\S]*?font-size:\s*12px;/);
  assert.match(computePageCss, /\.cpu-hs-reasons td\.cpu-hs-reasons__action \{[\s\S]*?color:\s*var\(--muted\);[\s\S]*?font-size:\s*12px;/);
});

test('weighted health score remains the only hero while priority treatment is secondary', () => {
  assert.match(
    computePageSource,
    /<div className="cpu-hs__hero">\s*<strong>\{health\.powerWeightedScore\}<\/strong>\s*<div className="cpu-hs__hero-meta">[\s\S]*?积分加权健康分[\s\S]*?整体\{weightedBand\.label\}/,
  );
  assert.match(computePageSource, /较上月同期[\s\S]*?\{comparisonView\.value\}/);
  assert.match(computePageSource, /comparisonView \? \([\s\S]*?className="cpu-hs__comparison"/);
  assert.doesNotMatch(computePageSource, /cpu-hs__scope|余额大的客户比小客户|按人头算是/);
  assert.match(
    computePageCss,
    /\.cpu-hs__hero strong\s*\{[\s\S]*?font-size:\s*clamp\(72px,\s*5\.4vw,\s*88px\);/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs__hero-label\s*\{[\s\S]*?font-size:\s*18px;[\s\S]*?font-weight:\s*800;/,
  );
  assert.match(
    computePageCss,
    /\.cpu-hs-focus__figure b\s*\{[\s\S]*?font-size:\s*20px;/,
  );
  assert.match(computePageCss, /\.cpu-hs-focus\s*\{[\s\S]*?border-top:\s*1px solid var\(--line\);[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--warn\);[\s\S]*?background:\s*var\(--glass-cell\);/);
  assert.match(computePageCss, /\.cpu-hs-focus__details\s*\{[\s\S]*?max-height:\s*0;[\s\S]*?opacity:\s*0;[\s\S]*?transition:/);
  assert.match(
    computePageCss,
    /\.cpu-hs-focus:hover \.cpu-hs-focus__details,[\s\S]*?\.cpu-hs-focus:focus-visible \.cpu-hs-focus__details\s*\{[\s\S]*?max-height:\s*160px;[\s\S]*?opacity:\s*1;/,
  );
  assert.match(
    computePageCss,
    /@media \(max-width:\s*760px\)[\s\S]*?\.cpu-hs-focus__details\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/,
  );
  assert.match(computePageCss, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.cpu-hs-focus__details,[\s\S]*?\.cpu-hs-fold__details\s*\{[\s\S]*?transition:\s*none;/);
});

test('trial summary groups drill down while detailed tiers remain on customer rows', () => {
  // CEO 卡只保留三组汇总，点击分段条筛选；明细行仍展示原七档结论。
  assert.match(computePageSource, /const TRIAL_SUMMARY_GROUPS = Object\.freeze\(\[/);
  assert.match(computePageSource, /key: 'qualified',[\s\S]*?tierKeys: \['growing', 'steady'\]/);
  assert.match(computePageSource, /key: 'risk',[\s\S]*?tierKeys: \['shrinking', 'intermittent', 'justStopped'\]/);
  assert.match(computePageSource, /key: 'unused',[\s\S]*?tierKeys: \['longStopped', 'neverUsed'\]/);
  assert.match(computePageSource, /function filterCustomerRowsByTrial\(rows,\s*trialFilter\)/);
  assert.match(computePageSource, /TRIAL_SUMMARY_GROUPS\.find\(\(group\) => group\.key === trialFilter\)/);
  assert.match(computePageSource, /tierKeys\.includes\(row\.trial\?\.tier\?\.key\)/);
  assert.match(computePageSource, /const \[customerTrialFilter,\s*setCustomerTrialFilter\] = useState\(''\);/);
  assert.match(computePageSource, /function applyCustomerTrialFilter\(nextTier\)/);
  assert.match(computePageSource, /activeTrial=\{customerTrialFilter\}/);
  assert.match(computePageSource, /onSelectTrial=\{applyCustomerTrialFilter\}/);
  assert.match(computePageSource, /onClick=\{\(\) => onSelectTrial\(group\.key\)\}/);
  // 与正式版四个筛选互斥：试用客户不进健康分口径，叠加必然筛空。
  assert.match(computePageSource, /function applyCustomerTrialFilter[\s\S]*?setCustomerBandFilter\(''\);[\s\S]*?setCustomerReasonFilter\(''\);[\s\S]*?setCustomerFocusFilter\(false\);[\s\S]*?setCustomerCrossFilter\(null\);/);
  assert.match(computePageSource, /function applyCustomerBandFilter[\s\S]*?setCustomerTrialFilter\(''\);/);
  assert.match(computePageSource, /function clearCustomerSegmentFilter[\s\S]*?setCustomerTrialFilter\(''\);/);
  // 试用组进筛选标签时带「试用·」前缀——它与正式版归因名同处一条标签，
  // 不标出处会读成同一套口径。
  assert.match(computePageSource, /试用·\$\{TRIAL_SUMMARY_GROUPS\.find/);
  // 明细表里试用行的标签/动作换成七档结论：此前五个判据都挂 judgementAccount，
  // 而该常量排除试用版，于是三千个试用客户一律兜底成「健康使用 · 保持观察」。
  assert.match(computePageSource, /function buildTrialRowProfile\(trial\)/);
  assert.match(computePageSource, /riskTags: \[\{ label: trial\.label, tone: TRIAL_TAG_TONES\[trial\.tone\] \?\? 'idle' \}\]/);
  assert.match(computePageSource, /action: trial\.action,/);
  assert.match(computePageSource, /\.\.\.\(trial \? buildTrialRowProfile\(trial\) : null\),/);
  // is* 判据必须保持原值——它们是经营判断小卡的计数口径，按业务定义排除试用版。
  assert.doesNotMatch(computePageSource, /buildTrialRowProfile[\s\S]{0,400}isZeroUsage/);
  assert.match(computePageSource, /const trialByKey = useMemo\(/);
  assert.match(computePageSource, /buildCustomerTableRows\(customers, healthByKey, trialByKey\)/);
  assert.match(computePageCss, /\.cpu-cr__segment\s*\{[\s\S]*?cursor:\s*pointer;/);
  assert.match(computePageCss, /\.cpu-cr__segment--active/);
  assert.match(computePageSource, /aria-describedby=\{`cpu-cr-tooltip-\$\{group\.key\}`\}/);
  assert.match(computePageSource, /className="cpu-cr__tooltip"[\s\S]*?role="tooltip"/);
  assert.match(computePageCss, /\.cpu-cr__tooltip\s*\{[\s\S]*?border-radius:\s*10px;[\s\S]*?opacity:\s*0;/);
  assert.match(computePageCss, /background:\s*color-mix\(in srgb, var\(--bg\) 94%, var\(--txt\) 6%\);/);
  assert.match(computePageSource, /groups\.length > 2[\s\S]*?cpu-cr__segment--tooltip-start/);
  assert.match(computePageCss, /\.cpu-cr__segment:hover \.cpu-cr__tooltip,[\s\S]*?\.cpu-cr__segment:focus-visible \.cpu-cr__tooltip/);
});

test('splits active customer health from conversion and renewal into sibling panels', () => {
  const healthPanelStart = computePageSource.indexOf('function HealthScorePanel');
  const conversionPanelStart = computePageSource.indexOf('function ConversionRenewalPanel');
  const nextComponentStart = computePageSource.indexOf('function CustomerColumnHeader');
  const healthPanelSource = computePageSource.slice(healthPanelStart, conversionPanelStart);
  const conversionPanelSource = computePageSource.slice(conversionPanelStart, nextComponentStart);

  assert.ok(healthPanelStart >= 0 && conversionPanelStart > healthPanelStart);
  assert.doesNotMatch(healthPanelSource, /试用转化|过期续约|正式版未启用/);
  assert.match(healthPanelSource, /title="客户健康分"/);
  assert.match(healthPanelSource, /合同有效、已启用的正式版客户/);
  assert.equal((conversionPanelSource.match(/<Panel/g) ?? []).length, 1);
  assert.match(conversionPanelSource, /title="客户转化与续约"/);
  assert.match(conversionPanelSource, /sub="试用转化 · 过期续约 · 正式版待激活"/);
  assert.match(conversionPanelSource, /id="cpu-trial-conversion-title">试用转化/);
  assert.match(conversionPanelSource, /id="cpu-expired-renewal-title">过期续约/);
  assert.match(conversionPanelSource, /id="cpu-formal-activation-title">正式版待激活/);
  assert.match(conversionPanelSource, />排查交付与初始化</);
  // 卡片内部不再调用浏览器原生 title 提示框；唯一 title= 是 Panel 的标题属性。
  assert.equal((conversionPanelSource.match(/\btitle=/g) ?? []).length, 1);
  assert.match(computePageSource, /<HealthScorePanel[\s\S]*?<ConversionRenewalPanel/);
  assert.match(computePageSource, /conversionRenewal:\s*\['客户转化与续约'/);
  assert.match(computePageCss, /\.cpu-cr\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(computePageCss, /\.cpu-cr__section \+ \.cpu-cr__section\s*\{[\s\S]*?border-left:\s*1px solid var\(--line\);/);
  assert.match(computePageCss, /@media \(max-width:\s*1180px\)[\s\S]*?\.cpu-cr\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});

test('conversion and renewal filters are mutually exclusive and annotate detail rows', () => {
  assert.match(computePageSource, /const candidates = \[\s*\['accountId', row\?\.accountId\],\s*\['userId', row\?\.userId\],\s*\['phone', row\?\.phone\],\s*\];/);
  assert.match(computePageSource, /return match \? `\$\{match\[0\]\}:\$\{String\(match\[1\]\)\.trim\(\)\}` : '';/);
  assert.equal((computePageSource.match(/\.filter\(\(\[key\]\) => key\)/g) ?? []).length, 2);
  assert.match(computePageSource, /const RENEWAL_SUMMARY_GROUPS = Object\.freeze\(\[/);
  assert.match(computePageSource, /key: 'priority',[\s\S]*?tierKeys: \['high', 'medium'\]/);
  assert.match(computePageSource, /key: 'lowPriority',[\s\S]*?tierKeys: \['low', 'veryLow'\]/);
  assert.match(computePageSource, /function filterCustomerRowsByRenewal\(rows,\s*renewalFilter\)/);
  assert.match(computePageSource, /RENEWAL_SUMMARY_GROUPS\.find\(\(group\) => group\.key === renewalFilter\)/);
  assert.match(computePageSource, /tierKeys\.includes\(row\.health\?\.renewalOpportunity\?\.tier\.key\)/);
  assert.doesNotMatch(computePageSource, /全部过期|onSelectRenewal\('all'\)|activeRenewal === 'all'|customerRenewalFilter === 'all'/);
  assert.match(computePageSource, /function filterCustomerRowsByFormalNeverUsed\(rows,\s*formalNeverUsedFilter\)/);
  assert.match(computePageSource, /Boolean\(row\.health\?\.neverUsed\)/);
  assert.match(computePageSource, /function applyCustomerRenewalFilter[\s\S]*?setCustomerFormalNeverUsedFilter\(false\);[\s\S]*?setCustomerTrialFilter\(''\);[\s\S]*?setCustomerBandFilter\(''\);/);
  assert.match(computePageSource, /function applyCustomerFormalNeverUsedFilter[\s\S]*?setCustomerRenewalFilter\(''\);[\s\S]*?setCustomerTrialFilter\(''\);[\s\S]*?setCustomerBandFilter\(''\);/);
  assert.match(computePageSource, /function clearCustomerSegmentFilter[\s\S]*?setCustomerRenewalFilter\(''\);[\s\S]*?setCustomerFormalNeverUsedFilter\(false\);/);
  assert.match(computePageSource, /onSelectRenewal=\{applyCustomerRenewalFilter\}/);
  assert.match(computePageSource, /onSelectFormalNeverUsed=\{applyCustomerFormalNeverUsedFilter\}/);
  assert.match(computePageSource, /已过期 \$\{formatInt\(customer\.health\.daysSinceExpiry\)\} 天/);
  assert.match(computePageSource, /续签机会分 \{formatInt\(customer\.health\.renewalOpportunity\.score\)\}/);
  assert.match(computePageSource, /customer\.health && !customer\.health\.neverUsed \? \(/);
  assert.match(computePageSource, /function buildRenewalRowProfile\(renewalOpportunity\)/);
  assert.match(computePageSource, /function buildFormalNeverUsedRowProfile\(\)/);
  assert.match(computePageSource, /优先争取 \{formatInt\(priorityRenewal\?\.count \?\? 0\)\} 家/);
  assert.match(computePageSource, /过期续约·\$\{RENEWAL_SUMMARY_GROUPS\.find/);
});

test('removes the two requested KPI subtitles without leaving empty subtitle nodes', () => {
  assert.doesNotMatch(computePageSource, /与后台看板同源 · 其中已弃用/);
  assert.doesNotMatch(computePageSource, /占账上 .*按各自剩余合同期逐客户算/);
  assert.match(computePageSource, /\{sub \? <span className="cpu-kpi__sub">\{sub\}<\/span> : null\}/);
});

test('removes the cumulative-window subtitles from added and consumed KPI cards', () => {
  assert.doesNotMatch(computePageSource, /sub:\s*`\$\{consumedWindowLabel\}累计新增`/);
  assert.doesNotMatch(computePageSource, /sub:\s*`\$\{consumedWindowLabel\}累计消耗`/);
});

test('second polish pass fixes health-card typography, alignment, layout and a11y', () => {
  // 归因表表体显式 13px——曾经全链无字号声明、裸继承浏览器默认 16px，
  // 比自己的 12px 表头还大，孪生的交叉表是 13px。
  assert.match(computePageCss, /\.cpu-hs-reasons th,\s*\.cpu-hs-reasons td \{[\s\S]*?font-size:\s*13px;/);
  // 「建议动作」列用 td 级选择器（0-2-1）压过共享右对齐（0-1-1）——
  // 类选择器（0-1-0）里的 text-align:left 曾是死声明，动作文字被推到行尾。
  assert.match(computePageCss, /\.cpu-hs-reasons td\.cpu-hs-reasons__action \{[\s\S]*?text-align:\s*left;[\s\S]*?white-space:\s*normal;/);
  // 两张表首列表头与行名同向左对齐（右对齐表头压在左对齐行名上会错开一整列）。
  assert.match(computePageCss, /\.cpu-hs-reasons thead th:first-child,\s*\.cpu-hs-reasons thead th:last-child \{\s*text-align:\s*left;/);
  assert.match(computePageCss, /\.cpu-hs-cross thead th:first-child \{\s*text-align:\s*left;/);
  // 宽屏两段式首屏：健康分是主台，结构分布在右，行动区降为分布下方的 toggle。
  assert.match(computePageCss, /\.cpu-hs \{[\s\S]*?grid-template-areas:\s*'hero bands'\s*'hero focus';/);
  assert.match(computePageSource, /activeFocus=\{customerFocusFilter\}/);
  assert.match(computePageSource, /aria-pressed=\{activeFocus\}/);
  assert.match(computePageCss, /\.cpu-hs-focus--active \{/);
  // 转化与续约不再作为健康卡内的并排或嵌套区块。
  assert.doesNotMatch(computePageSource, /cpu-hs-duo|cpu-hs-parkedline|cpu-hs-trial/);
  assert.doesNotMatch(computePageCss, /\.cpu-hs-duo|\.cpu-hs-parkedline|\.cpu-hs-trial/);
  // aria-label 会覆盖按钮内容（读屏只剩「筛选并跳转」、数据全丢）——
  // 带可见数据的按钮一律内容命名，动作提示走读屏专用 span。
  assert.doesNotMatch(computePageSource, /aria-label=\{`筛选\$\{band\.label\}客户并跳转到明细表`\}/);
  assert.match(computePageCss, /\.cpu-sr-only \{/);
  assert.match(computePageSource, /className="cpu-sr-only"/);
  // 中间两档走 index.css 登记的主题色：48% 透明叠亮色白底只有 2.0/2.5:1，
  // 亮色须混白加深，组件里不许再现调 color-mix。
  assert.match(computePageSource, /slow:\s*'var\(--hs-good-soft\)'/);
  assert.match(computePageSource, /settling:\s*'var\(--hs-warn-soft\)'/);
  assert.match(indexCss, /--hs-good-soft:color-mix/);
  // 归因表冻结为 0 的行显示「—」：余额即将耗尽的冻结按定义趋零，
  // 在钱的列挂「0 点」会被读成「没钱可救、放最后」，与「催充值」动作相反。
  // 判零用取整：frozen 是日均除法出来的浮点，===0 会被 0.3 点的碎值绕过。
  assert.match(computePageSource, /Math\.round\(item\.frozen\) === 0 \? \(/);
  // 图例第二行带「到期冻结」口径前缀——紧邻的交叉表金额是余额，同卡两种口径必须标注。
  assert.match(computePageSource, /<span>到期冻结<\/span>\s*<b>\{formatPoints\(band\.frozen\)\}<\/b>/);
  // 折叠条合计带「参与打分」限定词：crossTable 不含停放段，与 hero 总盘差 3700 万。
  assert.match(computePageSource, /参与打分 <b>\{formatInt\(crossTotal\.count\)\}<\/b> 家/);
});

test('makes every actionable-reason table row clickable while keeping the category button', () => {
  assert.match(computePageSource, /<caption>点击任意行可筛选并跳转到客户明细<\/caption>/);
  assert.match(
    computePageSource,
    /<tr[\s\S]*?onClick=\{\(\) => onSelectReason\(item\.reason\)\}[\s\S]*?<button/,
  );
  assert.equal(
    (computePageSource.match(/onClick=\{\(\) => onSelectReason\(item\.reason\)\}/g) ?? []).length,
    1,
  );
  assert.match(computePageCss, /\.cpu-hs-reasons tbody tr \{\s*cursor:\s*pointer;/);
});

test('moves the whole compute customer ranking table upward', () => {
  const customerTableWrapBlock = cssRuleBody(computePageCss, '.cpu-panel--customers .cpu-table-wrap');

  assert.match(customerTableWrapBlock, /margin-top:\s*-12px;/);
});

test('shows compute component consumption as a health panel', () => {
  assert.match(computePageSource, /getComputeResourceHealth/);
  assert.match(computePageSource, /const resourceHealth = getComputeResourceHealth\(\);/);
  assert.match(computePageSource, /SEARCH_KEYWORDS[\s\S]*?health:\s*\['构成', 'OCR', 'VOC', '视频', '拦截', '对话测试', '组件消耗'\]/);
  assert.match(computePageSource, /title="积分消耗构成"/);
  assert.match(computePageSource, /className="cpu-panel--health"/);
  assert.match(computePageCss, /\.cpu-panel--health \{[\s\S]*?grid-area:\s*health;/);
  assert.match(computePageCss, /\.cpu-health \{[\s\S]*?grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(computePageCss, /\.cpu-health-row__bar i \{[\s\S]*?min-width:\s*2px;/);
});

test('AI insight navigation locates overview sections and switches to the compute page', () => {
  assert.match(appSource, /const pendingAiInsightRef = useRef\(null\);/);
  assert.match(appSource, /function focusAiInsightTarget\(target\)/);
  assert.match(appSource, /querySelector\(`\[data-ai-insight-target="\$\{target\}"\]`\)/);
  assert.match(appSource, /classList\.add\('ai-insight-focus'\)/);
  assert.match(appSource, /const focusBlock = target === 'compute' \? 'start' : 'center';/);
  assert.match(appSource, /scrollIntoView\(\{ behavior: 'smooth', block: focusBlock \}\)/);
  assert.match(appSource, /function handleAiInsightNavigation\(target\)/);
  assert.match(appSource, /target === 'compute' \? 'compute' : 'overview'/);
  assert.match(appSource, /setActiveMenu\(targetMenu\)/);
  assert.match(appSource, /onNavigateInsight=\{handleAiInsightNavigation\}/);
  assert.match(appSource, /<AIAnalysisWidget[\s\S]*?computeDataState=\{computeDataState\}[\s\S]*?onNavigateInsight=\{handleAiInsightNavigation\}/);
  assert.match(appSource, /data-ai-insight-target="trend"/);
  assert.match(appSource, /data-ai-insight-target="versions"/);
  assert.match(operatingOverviewSource, /data-ai-insight-target="performance"/);
  assert.match(operatingOverviewSource, /data-ai-insight-target=\{insightTarget\}/);
  assert.match(operatingOverviewSource, /insightTarget="channels"/);
  assert.match(computePageSource, /data-ai-insight-target="compute"/);
  assert.match(dashboardCss, /\[data-ai-insight-target\]\s*\{[\s\S]*?scroll-margin-top:\s*96px;/);
  assert.match(dashboardCss, /\.ai-insight-focus\s*\{[\s\S]*?outline:[\s\S]*?var\(--line-2\)[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
});

test('centers the AI mascot launcher without assistant copy or a sidebar status card', () => {
  assert.match(appSource, /const AIAnalysisWidget = lazy\(\(\) => import\('\.\/components\/AIAnalysisWidget'\)\);/);
  const aiWidgetBlock = cssRuleBody(aiAnalysisWidgetCss, '.ai-widget');
  const aiBubbleBlock = cssRuleBody(aiAnalysisWidgetCss, '.ai-bubble');

  assert.doesNotMatch(aiAnalysisWidgetSource, /ai-status-copy/);
  assert.doesNotMatch(aiAnalysisWidgetSource, /<span>AI 助手<\/span>/);
  assert.doesNotMatch(aiAnalysisWidgetSource, /<b>经营分析<\/b>/);
  assert.match(aiWidgetBlock, /background:\s*transparent;/);
  assert.match(aiWidgetBlock, /border:\s*0;/);
  assert.match(aiWidgetBlock, /border-radius:\s*0;/);
  assert.match(aiWidgetBlock, /box-shadow:\s*none;/);
  assert.match(aiWidgetBlock, /justify-content:\s*center;/);
  assert.doesNotMatch(aiAnalysisWidgetCss, /\.ai-status-copy/);
  assert.match(aiBubbleBlock, /bottom:\s*152px;/);
  assert.match(aiAnalysisWidgetCss, /@media \(max-width: 760px\) \{[\s\S]*?\.ai-bubble\s*\{[\s\S]*?bottom:\s*168px;/);
  assert.match(aiAnalysisWidgetCss, /\.ai-card-wrap\s*\{[\s\S]*?left:\s*244px;/);
});

test('uses one fused operating story instead of duplicated monthly and yearly recovery cards', () => {
  assert.match(operatingOverviewSource, /const progressTitle = '本月回款总览';/);
  assert.match(operatingOverviewSource, /<h2>\{progressTitle\}<\/h2>/);
  assert.doesNotMatch(operatingOverviewSource, /<h1>2026年6月经营进度<\/h1>/);
  assert.doesNotMatch(operatingOverviewSource, /\$\{META\.monthLabel\}经营进度/);
  assert.doesNotMatch(operatingOverviewSource, /<span className="op-eyebrow">经营进度总览<\/span>/);
  assert.match(operatingOverviewSource, /本月回款/);
  assert.match(operatingOverviewSource, /className="op-summary-sub op-month-refund-note"/);
  assert.match(operatingOverviewSource, /退款\{formatWan\(KPI\.monthRefund \?\? 0\)\}万/);
  assert.match(operatingOverviewSource, /月度完成率/);
  assert.doesNotMatch(operatingOverviewSource, /formatPaceLead/);
  assert.doesNotMatch(operatingOverviewSource, /领先 7\.1%/);
  assert.doesNotMatch(operatingOverviewSource, /预计影响缺口 \{overviewMetrics\.riskImpactGap\}万/);
  assert.match(operatingOverviewSource, /目标缺口/);
  assert.match(operatingOverviewSource, /超额完成/);
  assert.match(operatingOverviewSource, /op-month-primary-fact--over/);
  assert.match(operatingOverviewSource, /\{targetStatusLabel\} \{formatWan\(targetStatusValue\)\}万/);
  assert.doesNotMatch(operatingOverviewSource, /<span>风险渠道<\/span>/);
  assert.match(operatingOverviewSource, /getChannelCompletionRows\('month'\)/);
  assert.match(operatingOverviewSource, /function MonthlyRecoveryStructure/);
  assert.match(operatingOverviewSource, /function OperatingSituation/);
  assert.match(operatingOverviewSource, /const MONTH_STRUCTURE_META = \{[\s\S]*?seriesName: '回款结构'/);
  assert.doesNotMatch(operatingOverviewSource, /<h2>\{periodMeta\.(?:chartName|seriesName)\}<\/h2>/);
  assert.doesNotMatch(operatingOverviewSource, /<span>单位：万元<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /title="本月回款结构"/);
  assert.match(operatingOverviewSource, /\{title && <h2 className="op-structure-title">\{title\}<\/h2>\}/);
  assert.match(operatingOverviewCss, /\.op-structure-title\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?top:\s*6px;[\s\S]*?font-size:\s*16px;/);
  assert.match(operatingOverviewSource, /<h2>经营情况<\/h2>/);
  assert.match(operatingOverviewSource, /实际回款 \/ 目标回款/);
  assert.match(operatingOverviewCss, /\.op-operating-head\s*\{[\s\S]*?transform:\s*translateY\(-6px\);/);
  assert.match(operatingOverviewCss, /\.op-operating-head > div\s*\{[\s\S]*?display:\s*flex;[\s\S]*?align-items:\s*baseline;[\s\S]*?gap:\s*6px;/);
  assert.match(operatingOverviewCss, /\.op-operating-head span\s*\{[\s\S]*?display:\s*inline;[\s\S]*?margin-top:\s*0;[\s\S]*?white-space:\s*nowrap;/);
  assert.match(operatingOverviewSource, /\{formatWan\(row\.recovered\)\} \/ \{formatWan\(row\.target\)\}万/);
  assert.match(operatingOverviewSource, /row\.risk && row\.gap > 0 && <span className="op-channel-gap">缺口 \{formatWan\(row\.gap\)\}万<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /className="op-channel-center"/);
  assert.doesNotMatch(operatingOverviewSource, /<b>\{formatPct\(structure\.completion\)\}<\/b>/);
  assert.doesNotMatch(operatingOverviewSource, /riskChannel\?\.name/);
  assert.doesNotMatch(operatingOverviewSource, /const riskChannel/);
  assert.doesNotMatch(operatingOverviewSource, /overviewMetrics\.monthJudgement/);
  assert.doesNotMatch(operatingOverviewSource, /function DetailLink/);
  assert.doesNotMatch(operatingOverviewSource, /className="op-detail-link"/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-detail-link/);
  assert.match(operatingOverviewSource, /className="op-panel op-panel--progress op-panel--clickable"[\s\S]*?role="button"[\s\S]*?onClick=\{\(\) => \{[\s\S]*?if \(monthKpiCard\) onOpenKpi\?\.\(monthKpiCard\);/);
  assert.match(operatingOverviewCss, /\.op-panel--clickable:hover,[\s\S]*?transform:\s*translateY\(-2px\)/);
  assert.match(channelPanelSource, /export default function ChannelMemberModal\(\{ channelKey, period = 'month', onClose \}\)/);
  assert.match(channelPanelSource, /const members = channelKey \? getSalesMemberRows\(channelKey, period\) : \[\];/);
  assert.match(operatingOverviewSource, /onClick=\{\(event\) => \{[\s\S]*?event\.stopPropagation\(\);[\s\S]*?onChannelClick\(row\.key\);/);
  assert.match(operatingOverviewSource, /setPersonDrilldown\(\{ channelKey: params\.data\.key, period: 'month' \}\)/);
  assert.match(operatingOverviewSource, /setPersonDrilldown\(\{ channelKey: params\.data\.key, period: 'year' \}\)/);
  assert.match(operatingOverviewSource, /params\.event\?\.event\?\.stopPropagation\?\.\(\);[\s\S]*?setPersonDrilldown\(\{ channelKey: params\.data\.key, period: 'month' \}\)/);
  assert.match(operatingOverviewSource, /params\.event\?\.event\?\.stopPropagation\?\.\(\);[\s\S]*?setPersonDrilldown\(\{ channelKey: params\.data\.key, period: 'year' \}\)/);
  assert.doesNotMatch(operatingOverviewSource, /className="op-channel-chart-wrap"[\s\S]*?onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(eChartSource, /export default function EChart\(\{ option, style, className, onEvents = null, onBlankClick = null \}\)/);
  assert.match(eChartSource, /const zr = chartRef\.current\?\.getZr\(\);[\s\S]*?if \(event\.target\) return;[\s\S]*?onBlankClick\(event\);/);
  assert.match(operatingOverviewSource, /<MonthlyRecoveryStructure[\s\S]*?onBlankClick=\{\(\) => \{[\s\S]*?onOpenKpi\?\.\(monthKpiCard\);/);
  assert.match(operatingOverviewSource, /<AnnualRecoveryStructure[\s\S]*?onBlankClick=\{\(\) => \{[\s\S]*?onOpenKpi\?\.\(yearKpiCard\);/);
  assert.match(operatingOverviewSource, /<ChannelMemberModal[\s\S]*?channelKey=\{personDrilldown\.channelKey\}[\s\S]*?period=\{personDrilldown\.period\}/);
  assert.match(operatingOverviewCss, /\.op-channel-item\s*\{[\s\S]*?width:\s*100%;[\s\S]*?cursor:\s*pointer;/);
  assert.match(operatingOverviewSource, /<h2>年度回款总览<\/h2>/);
  assert.doesNotMatch(operatingOverviewSource, /<span className="op-eyebrow">年度经营进度<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /<span className="op-eyebrow">年度节奏<\/span>/);
  assert.match(operatingOverviewSource, /const annualChannelRows = getChannelCompletionRows\('year'\);/);
  assert.match(operatingOverviewSource, /const annualStructure = useMemo\(\(\) => buildChannelStructure\(annualChannelRows, REVENUE_STRUCTURE\.year, tokens\), \[annualChannelRows, tokens\]\);/);
  assert.match(operatingOverviewSource, /const ANNUAL_STRUCTURE_META = \{[\s\S]*?seriesName: '回款结构'/);
  assert.doesNotMatch(operatingOverviewSource, /<span className="op-summary-label">年度累计回款<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /<span className="op-summary-label">本月回款<\/span>/);
  assert.match(operatingOverviewSource, /<div className="op-month-primary-value-row op-annual-primary-value-row">[\s\S]*?<b>\{formatWan\(KPI\.yearRecovered\)\}万<\/b>[\s\S]*?<span className="op-primary-target-inline">\/ \{formatWan\(KPI\.yearTarget\)\}万<\/span>/);
  assert.match(operatingOverviewSource, /<div className="op-month-primary-value-row">[\s\S]*?<b>\{formatWan\(KPI\.monthRecovered\)\}万<\/b>[\s\S]*?<span className="op-primary-target-inline">\/ \{formatWan\(KPI\.monthTarget\)\}万<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /op-primary-target-inline">\/ 目标/);
  assert.match(operatingOverviewCss, /\.op-primary-target-inline\s*\{[\s\S]*?color:\s*var\(--faint\);/);
  assert.match(operatingOverviewSource, /年度完成率/);
  assert.doesNotMatch(operatingOverviewSource, /年度缺口/);
  assert.match(operatingOverviewSource, /className="op-annual-grid"[\s\S]*?op-annual-primary[\s\S]*?<AnnualRecoveryStructure[\s\S]*?<OperatingSituation/);
  assert.match(operatingOverviewSource, /<span>年目标完成率 \{formatPct\(KPI_DERIVED\.yearCompletion\)\}<\/span>/);
  assert.match(operatingOverviewSource, /\{annualTargetStatusLabel\} \{formatWan\(annualTargetStatusValue\)\}万/);
  assert.match(operatingOverviewSource, /className="op-annual-summary-progress"/);
  assert.doesNotMatch(operatingOverviewSource, /<span>年度目标进度<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /<b>\{formatWan\(KPI\.yearRecovered\)\}万 \/ \{formatWan\(KPI\.yearTarget\)\}万<\/b>/);
  assert.match(operatingOverviewSource, /<strong>\{formatPct\(KPI_DERIVED\.yearCompletion\)\}<\/strong>/);
  assert.doesNotMatch(operatingOverviewSource, /<span>时间进度 \{formatPct\(overviewMetrics\.annualTimeProgress\)\}<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /后续月均需完成 \{formatWan\(overviewMetrics\.remainingMonthlyRequired\)\}万/);
  assert.doesNotMatch(operatingOverviewSource, /className="op-annual-progress-meta"/);
  assert.doesNotMatch(operatingOverviewSource, /overviewMetrics\.annualJudgement/);
  assert.doesNotMatch(operatingOverviewSource, /op-judgement/);
  assert.doesNotMatch(operatingOverviewSource, /<span>节奏偏差<\/span>/);
  assert.doesNotMatch(operatingOverviewSource, /function shouldShowActualAnnualLabel/);
  assert.doesNotMatch(operatingOverviewSource, /annualRhythmOption/);
  assert.doesNotMatch(operatingOverviewSource, /getAnnualRhythmSeries/);
  assert.doesNotMatch(operatingOverviewSource, /<EChart option=\{annualOption\}/);
  assert.doesNotMatch(operatingOverviewSource, /当前年度完成率略高于时间进度/);
  assert.match(operatingOverviewSource, /className=\{`op-panel op-panel--annual op-panel--clickable\$\{annualExpanded \? ' is-expanded' : ''\}`\}[\s\S]*?role="button"[\s\S]*?onClick=\{\(\) => \{[\s\S]*?if \(yearKpiCard\) onOpenKpi\?\.\(yearKpiCard\);/);
  assert.doesNotMatch(operatingOverviewSource, /明细 &gt;/);
  assert.doesNotMatch(operatingOverviewSource, /getOperatingOverviewMetrics/);
  assert.doesNotMatch(operatingOverviewSource, /function ChannelStructurePanel\(\)/);
  assert.doesNotMatch(operatingOverviewSource, /<h2>渠道目标完成结构<\/h2>/);
  assert.doesNotMatch(operatingOverviewSource, /CHANNEL_PERIOD_OPTIONS/);
  assert.doesNotMatch(operatingOverviewSource, /<Segmented/);
  assert.match(operatingOverviewSource, /<EChart[\s\S]*?className="op-channel-chart"[\s\S]*?option=\{option\}[\s\S]*?onEvents=\{chartEvents\}[\s\S]*?onBlankClick=\{onBlankClick\}[\s\S]*?style=\{\{ height: '100%' \}\}/);
  assert.match(operatingOverviewSource, /buildChannelStructure\(monthChannelRows, REVENUE_STRUCTURE\.month, tokens\)/);
  assert.match(operatingOverviewSource, /isStructureOnly:\s*true/);
  assert.match(operatingOverviewSource, /!params\.data\.isStructureOnly/);
  assert.match(operatingOverviewSource, /\.\.\.channelItems\.map\(\(row\) => \(\{[\s\S]*?key:\s*row\.key,/);
  assert.match(operatingOverviewSource, /const incompleteGap = Math\.max\(0, totalTarget - totalRecovered\);/);
  assert.match(operatingOverviewSource, /name: '未完成'/);
  assert.match(operatingOverviewSource, /isIncomplete:\s*true/);
  assert.match(operatingOverviewSource, /swatch:\s*CATEGORICAL\.violet/);
  assert.match(operatingOverviewSource, /swatch:\s*'rgba\(255,255,255,\.28\)'/);
  assert.match(operatingOverviewSource, /style="--op-channel-tooltip-accent: \$\{swatch\};"/);
  assert.match(operatingOverviewSource, /class="op-channel-tooltip__marker"/);
  assert.match(operatingOverviewSource, /const isIncompleteLabel = item\.isIncomplete && Number\(item\.value\) > 0;/);
  assert.doesNotMatch(operatingOverviewSource, /alignTo:\s*'edge'/);
  assert.doesNotMatch(operatingOverviewSource, /edgeDistance/);
  assert.doesNotMatch(operatingOverviewSource, /labelLayout:/);
  assert.match(operatingOverviewSource, /distanceToLabelLine:\s*5,/);
  assert.match(operatingOverviewSource, /smooth:\s*false,/);
  assert.match(operatingOverviewSource, /length:\s*15,/);
  assert.match(operatingOverviewSource, /length2:\s*15,/);
  assert.match(operatingOverviewSource, /const isChannelLabel = !item\.isIncomplete && !item\.isEmpty && Number\(item\.value\) > 0;/);
  assert.match(operatingOverviewSource, /show: isChannelLabel \|\| isIncompleteLabel,/);
  assert.match(operatingOverviewSource, /图上占比 <strong>\$\{share\}%<\/strong> · 目标 \$\{formatWan\(target\)\} 万 · 完成率 \$\{formatPct\(completion\)\}/);
  assert.match(operatingOverviewSource, /const riskBaseline = Math\.min\(100, completion\);/);
  assert.match(operatingOverviewSource, /risk: row\.warn \|\| rowCompletion < riskBaseline,/);
  assert.doesNotMatch(operatingOverviewSource, /op-channel-risk/);
  assert.match(operatingOverviewSource, /\{row\.risk && row\.gap > 0 && <span className="op-channel-gap">缺口 \{formatWan\(row\.gap\)\}万<\/span>\}/);
  assert.match(operatingOverviewSource, /online: \{ color: CATEGORICAL\.violet, swatch: CATEGORICAL\.violet \}/);
  assert.match(operatingOverviewSource, /south: \{ color: CATEGORICAL\.cyan, swatch: CATEGORICAL\.cyan \}/);
  assert.match(operatingOverviewSource, /east: \{ color: CATEGORICAL\.magenta, swatch: CATEGORICAL\.magenta \}/);
  assert.match(operatingOverviewSource, /agent: \{ color: CATEGORICAL\.amber, swatch: CATEGORICAL\.amber \}/);
  assert.match(operatingOverviewSource, /animationDuration:\s*900/);
  assert.match(operatingOverviewSource, /radius:\s*\['45%', '76%'\]/);
  assert.match(operatingOverviewSource, /center:\s*\['49\.5%', '68%'\]/);
  assert.match(operatingOverviewSource, /overflow:\s*'none'/);
  assert.match(operatingOverviewSource, /name:\s*\{[\s\S]*?fontSize:\s*11,[\s\S]*?fontWeight:\s*850,/);
  assert.match(operatingOverviewSource, /percent:\s*\{[\s\S]*?fontSize:\s*10,[\s\S]*?fontWeight:\s*850,/);
  assert.doesNotMatch(operatingOverviewSource, /textShadowColor:\s*'rgba\(0,0,0,\.3[68]\)'/);
  assert.match(operatingOverviewSource, /borderRadius:\s*8,/);
  assert.match(operatingOverviewSource, /borderColor:\s*'rgba\(255, 255, 255, \.11\)'/);
  assert.match(operatingOverviewSource, /shadowColor:\s*'rgba\(155, 123, 255, \.08\)'/);
  assert.doesNotMatch(operatingOverviewSource, /const isMajorLabel = index < 2 && !item\.isEmpty && Number\(item\.value\) > 0;/);
  assert.match(operatingOverviewCss, /\.op-channel-chart-wrap::before\s*\{[\s\S]*?content:\s*none;/);
  assert.match(operatingOverviewCss, /\.op-channel-tooltip\s*\{[\s\S]*?background:\s*var\(--chart-tooltip-bg\);/);
  assert.match(operatingOverviewCss, /\.op-channel-tooltip::before\s*\{[\s\S]*?background:\s*var\(--op-channel-tooltip-accent\);/);
  assert.match(operatingOverviewCss, /\.op-channel-tooltip__marker\s*\{[\s\S]*?background:\s*var\(--op-channel-tooltip-accent\);/);
  assert.doesNotMatch(operatingOverviewCss, /opChannelTooltipSweep/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-channel-chart\s*\{[\s\S]*?filter:\s*drop-shadow/);
  assert.match(operatingOverviewCss, /\.op-overview/);
  assert.match(operatingOverviewCss, /background:\s*var\(--dashboard-card-bg\);/);
  assert.match(operatingOverviewCss, /border:\s*1px solid var\(--dashboard-card-border\);/);
  assert.match(operatingOverviewCss, /backdrop-filter:\s*var\(--dashboard-card-blur\);/);
  assert.match(operatingOverviewCss, /box-shadow:\s*var\(--dashboard-card-shadow\);/);
  assert.match(operatingOverviewCss, /\.op-annual-grid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(330px, 1\.02fr\) minmax\(340px, \.8fr\) minmax\(330px, 1\.08fr\);/);
  assert.match(operatingOverviewCss, /\.op-annual-primary b\s*\{[\s\S]*?font-size:\s*clamp\(38px, 4\.1vw, 58px\);/);
  assert.match(operatingOverviewSource, /<div className="op-month-primary-facts op-annual-primary-facts">/);
  assert.doesNotMatch(operatingOverviewSource, /op-annual-progress-footer/);
  assert.match(operatingOverviewCss, /\.op-annual-grid \.op-operating-side\s*\{[\s\S]*?grid-column:\s*3;[\s\S]*?grid-row:\s*1 \/ span 2;/);
  assert.match(operatingOverviewCss, /\.op-annual-progress-track\s*\{/);
  assert.match(operatingOverviewCss, /\.op-annual-toggle\s*\{/);
  assert.match(operatingOverviewCss, /\.op-annual-fill\s*\{/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-annual-capsule\s*\{/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-annual-chart\s*\{/);
  assert.match(operatingOverviewCss, /\.op-month-grid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(330px, 1\.02fr\) minmax\(340px, \.8fr\) minmax\(330px, 1\.08fr\);/);
  assert.match(operatingOverviewCss, /\.op-recovery-structure\s*\{[\s\S]*?border-left:\s*1px solid var\(--line\);[\s\S]*?border-right:\s*1px solid var\(--line\);/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-channel-center/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-panel--channel/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-search-result--channel/);
  assert.doesNotMatch(appSource, /recoveryKpiCards/);
  assert.doesNotMatch(dashboardCss, /\.dash-kpis/);
});

test('places a collapsed annual recovery summary above monthly operating progress', () => {
  assert.match(operatingOverviewSource, /const annualCapsuleWidth = `\$\{Math\.min\(KPI_DERIVED\.yearCompletion, 100\)\}%`;/);
  assert.doesNotMatch(operatingOverviewSource, /const annualPaceDelta/);
  assert.doesNotMatch(operatingOverviewSource, /const annualPaceLabel/);
  assert.match(operatingOverviewSource, /const \[annualExpanded, setAnnualExpanded\] = useState\(false\);/);
  assert.match(operatingOverviewSource, /op-search-result--annual[\s\S]*?op-search-result--progress/);
  assert.match(operatingOverviewSource, /className="op-annual-summary"[\s\S]*?<h2>年度回款总览<\/h2>[\s\S]*?className="op-annual-summary-progress"[\s\S]*?className="op-annual-toggle"/);
  assert.match(operatingOverviewSource, /className="op-annual-progress-track"/);
  assert.match(operatingOverviewSource, /className="op-annual-fill" style=\{\{ width: annualCapsuleWidth \}\}/);
  assert.match(operatingOverviewSource, /aria-expanded=\{annualExpanded\}/);
  assert.match(operatingOverviewSource, /onClick=\{\(event\) => \{[\s\S]*?event\.stopPropagation\(\);[\s\S]*?setAnnualExpanded\(\(expanded\) => !expanded\);/);
  assert.match(operatingOverviewSource, /className="op-annual-details"[\s\S]*?aria-hidden=\{!annualExpanded\}[\s\S]*?inert=\{!annualExpanded\}/);
  assert.match(operatingOverviewCss, /grid-template-areas:\s*"annual"\s*"progress";/);
  assert.match(operatingOverviewCss, /\.op-annual-summary\s*\{[\s\S]*?grid-template-columns:\s*max-content minmax\(140px, 1fr\) 32px;/);
  assert.match(operatingOverviewCss, /\.op-annual-details\s*\{[\s\S]*?grid-template-rows:\s*0fr;[\s\S]*?opacity:\s*0;/);
  assert.match(operatingOverviewCss, /\.op-panel--annual\.is-expanded \.op-annual-details\s*\{[\s\S]*?grid-template-rows:\s*1fr;[\s\S]*?opacity:\s*1;/);
  assert.match(operatingOverviewCss, /\.op-annual-summary-progress\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) auto;/);
  assert.match(operatingOverviewCss, /\.op-annual-progress-track\s*\{[\s\S]*?height:\s*14px;[\s\S]*?border-radius:\s*999px;[\s\S]*?background:\s*var\(--bar-track\);/);
  assert.match(operatingOverviewCss, /\.op-annual-fill\s*\{[\s\S]*?background:\s*var\(--bar-good\);/);
  assert.doesNotMatch(operatingOverviewSource, /op-annual-progress-footer/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-annual-progress-meta\s*\{/);
  assert.doesNotMatch(operatingOverviewSource, /overviewMetrics\.annualTimeProgress/);
  assert.doesNotMatch(operatingOverviewSource, /overviewMetrics\.remainingMonthlyRequired/);
  assert.doesNotMatch(operatingOverviewCss, /\.op-annual-capsule-labels/);
  assert.doesNotMatch(operatingOverviewSource, /<EChart option=\{annualOption\}/);
});

test('modal channel/period choice pills reuse the same solid-accent control styling as the rest of the dashboard', () => {
  // 深灰底 + 半透明紫曾在弹层里显得突兀且浅色主题下难以辨认；改为复用全局 Segmented/MultiSegmented
  // 的实心 var(--control-solid) 高亮，弹层里只保留尺寸细节，颜色与主页选择器保持一致。
  assert.doesNotMatch(kpiModalCss, /\.km-controls \.sgm-thumb/);
  assert.doesNotMatch(kpiModalCss, /\.km-controls \.msgm-btn--active/);
  assert.doesNotMatch(kpiModalCss, /rgba\(124,77,239/);
  assert.match(indexCss, /--control-solid:#7C4DEF;/);
});

test('KPI modal choice pills reuse the unmodified Segmented/MultiSegmented GlassSurface panel used on the main dashboard', () => {
  // 弹层筛选条之前给 .sgm-glass/.sgm-wrap 各自定制了一层底色，跟 GlassSurface 自带的
  // 玻璃壳（真实的 SVG 折射效果 + 描边）叠在一起要么产生两种灰，要么盖掉玻璃壳只剩
  // 平面色块。GlassSurface 本身已经跟随 data-theme 走，不需要弹层再单独定制颜色——
  // 去掉所有背景/描边覆盖，和月度经营趋势、版本情况的选择器完全同款同色。
  assert.doesNotMatch(kpiModalCss, /\.km-controls\s*\{[^}]*background/);
  assert.doesNotMatch(kpiModalCss, /\.km-controls \.sgm-glass,\s*\.km-controls \.msgm-glass\s*\{[^}]*background/);
  // 移动端媒体查询里 .km-controls .sgm-wrap/.msgm-wrap 还留着一条纯布局规则
  // (width: max-content，配合横向滚动)，这里只确认背景色覆盖没有再回来。
  assert.doesNotMatch(kpiModalCss, /\.km-controls \.sgm-wrap,\s*\.km-controls \.msgm-wrap\s*\{[^}]*background/);
  assert.doesNotMatch(kpiModalCss, /--km-controls-bg/);
});

test('KPI/version detail modal surfaces stay theme tokens instead of hardcoded dark boxes', () => {
  // 这些区块之前写死了深色/深黑底（月度环比卡、图表悬浮提示、自营收入明细及其表头），
  // 配合浅色主题的模态卡时会显示成突兀的深灰色方块；改为主题 token 后随主题正确变浅/变深。
  assert.match(kpiModalCss, /\.km-hl-value\s*\{[\s\S]*?color:\s*var\(--txt\);/);
  assert.doesNotMatch(kpiModalCss, /color:\s*#f5f4ff/);
  assert.match(kpiModalCss, /\.km-trend-card\s*\{[\s\S]*?background:\s*var\(--glass-cell\);/);
  assert.match(kpiModalCss, /\.km-chart-tooltip\s*\{[\s\S]*?background:\s*var\(--chart-tooltip-bg\);/);
  assert.match(kpiModalCss, /\.km-order-detail\s*\{[\s\S]*?background:\s*var\(--glass-cell\);/);
  assert.match(kpiModalCss, /\.km-order-detail__table th\s*\{[\s\S]*?background:\s*var\(--glass-cell-hover\);/);
  assert.doesNotMatch(kpiModalCss, /rgba\(8, 8, 14/);
  assert.doesNotMatch(kpiModalCss, /rgba\(22, 22, 34/);
});

test('GlassSelect dropdown option text and chevron follow theme tokens', () => {
  const glassSelectCss = readFileSync(new URL('./components/GlassSelect.css', import.meta.url), 'utf8');
  // 下拉选项文字之前写死成浅色文字，配合浅色主题的下拉面板底时几乎看不见。
  assert.match(glassSelectCss, /\.glass-select__option\s*\{[\s\S]*?color:\s*var\(--txt\);/);
  assert.match(glassSelectCss, /\.glass-select__chevron\s*\{[\s\S]*?color:\s*var\(--muted\);/);
  assert.doesNotMatch(glassSelectCss, /color:\s*#D7DBF0/);
});

test('Excel import dialog matches the other popup cards instead of staying permanently dark-glass', () => {
  // 这个弹窗此前完全没跟进主题化，卡面/文字全部写死深色玻璃系（如 rgba(28,28,42,.78) 渐变、
  // rgba(255,255,255,.x) 文字），导致同一主题下有的弹层是浅色卡、有的还是深色卡，两种风格并存。
  const mntImportCss = readFileSync(new URL('./components/MaintenanceImportDialog.css', import.meta.url), 'utf8');
  assert.match(mntImportCss, /\.mnt-import-card\s*\{[\s\S]*?background:\s*var\(--overlay-bg\);[\s\S]*?color:\s*var\(--txt\);/);
  assert.match(mntImportCss, /\.mnt-import-badge--ok\s*\{[\s\S]*?color:\s*var\(--good\);/);
  assert.match(mntImportCss, /\.mnt-import-badge--err\s*\{[\s\S]*?color:\s*var\(--warn\);/);
  assert.doesNotMatch(mntImportCss, /rgba\(28, 28, 42/);
  assert.doesNotMatch(mntImportCss, /color:\s*rgba\(255, 255, 255,/);
});

test('renders the presale trial delivery dashboard as a compact decision workspace', () => {
  assert.match(deliveryPanelSource, /const DEFAULT_DELIVERY_LOADER = loadPresaleTrialDashboard;/);
  assert.doesNotMatch(deliveryPanelSource, /VITE_ENABLE_PRESALE_TRIAL_DEMO|EMPTY_DELIVERY_LOADER|localStorage/);
  // 月份由本页自己管，不再接受外部受控月份
  // 延期下线后交付看板是只读的，不再接收业务写权限。
  assert.match(deliveryPanelSource, /function DeliveryPanel\(\{[\s\S]*?dataLoader = DEFAULT_DELIVERY_LOADER,[\s\S]*?\}\)/);
  assert.doesNotMatch(deliveryPanelSource, /canWriteBusinessData/);
  assert.doesNotMatch(deliveryPanelSource, /analysisMonthKey|usesControlledMonth|showMonthControl/);
  assert.doesNotMatch(deliveryPanelSource, /function DeliveryPanel\(\{ dataLoader = (?:async )?\(\) =>/);
  assert.match(deliveryPanelSource, /<h2 id="delivery-dashboard-title">试用转化<\/h2>/);
  assert.match(deliveryPanelSource, /售前试用转化与配置负载/);
  assert.match(deliveryPanelSource, /数据库明细/);
  assert.match(deliveryPanelSource, /选择试用转化月份/);
  assert.match(deliveryPanelSource, /统计日 \{asOfDate \|\| '—'\} · 更新 \{updatedAt \|\| '—'\}/);
  assert.match(deliveryPanelSource, /历史延续\$\{formatInt\(snapshot\.kpis\.historicalCarryover\)\}/);
  assert.match(deliveryPanelSource, /结束点为成交日/);
  assert.match(deliveryPanelSource, /className="dlv-scope-note"[\s\S]*?当前存量固定读取[\s\S]*?月度复盘读取/);
  assert.match(deliveryPanelSource, /本月售前明细未导入[\s\S]*?platformOpeningCounts\?\.trial[\s\S]*?platformOpeningCounts\?\.official/);
  assert.match(deliveryPanelSource, /conversionDataMode === 'official-opening'/);
  assert.match(deliveryPanelSource, /本月开户账号版本构成/);
  assert.match(deliveryPanelSource, /按开户时间统计，非成交口径/);
  assert.match(deliveryPanelSource, /本月开户且当前为正式版；这里只证明开户与当前版本，不代表本月成交/);

  assert.match(deliveryPanelSource, /<div className="dlv-kpi-grid"[\s\S]*?<ComparisonBand[\s\S]*?每月试用转化趋势[\s\S]*?<div className="dlv-overview-grid">[\s\S]*?当前试用用户分布[\s\S]*?className="dlv-card--version-share"[\s\S]*?成交版本占比[\s\S]*?<div className="dlv-detail">[\s\S]*?<ExpiryPanel/);
  assert.doesNotMatch(deliveryPanelSource, /dlv-card--stage|dlv-card--conversion"|dlv-execution-grid|DistributionDetailPanel/);
  assert.match(deliveryPanelSource, /function ComparisonTrendline[\s\S]*?point\.label[\s\S]*?row\.status[\s\S]*?row\.changeLabel/);
  // 六项共用品牌紫折线并保留月份/数值标签；状态色只留给右上角环比结论
  assert.match(deliveryPanelSource, /function ComparisonTrendline[\s\S]*?<path className="dlv-slope__line"[\s\S]*?dlv-slope__values/);
  assert.doesNotMatch(deliveryPanelSource, /dlv-slope__point|comparisonLineColor|COMPARISON_LINE_KEYS|--dlv-slope-line/);
  assert.match(deliveryPanelSource, /plotIndex: index[\s\S]*?row\.points\.length[\s\S]*?pointX\(point\.plotIndex\)/);
  assert.match(deliveryPanelSource, /统一紫色折线看走势，右上角环比看最近一个月的幅度；风险和周期下降为改善/);
  // 存量视角与队列视角必须同时在页面上
  assert.match(deliveryPanelSource, /累计试用用户[\s\S]*?累计转化率/);
  assert.doesNotMatch(deliveryPanelSource, /灰底为试用数，填充为其中成交数/);
  assert.doesNotMatch(deliveryPanelSource, /确认延期|extensionCount|extensionDays/);
  assert.doesNotMatch(deliveryPanelSource, /交付执行明细|配置人员完成情况/);
  // 3e301e9 的双卡布局：渠道只通过成交版本卡的下拉框筛选，不再另占一张渠道构成卡。
  assert.match(deliveryPanelSource, /className="dlv-card--version-share"[\s\S]*?conversionChannelOptions[\s\S]*?delivery-conversion-version-card/);
  assert.doesNotMatch(deliveryPanelSource, /成交客户渠道构成|本月开户账号渠道构成/);
  assert.doesNotMatch(deliveryPanelSource, /row\.cohortStartedCustomers|row\.poolConversionRate|row\.trialPoolUsers|row\.closedDeals/);
  assert.match(deliveryPanelSource, /label="月度成交率"/);
  assert.match(deliveryPanelSource, /headlineConversion\.deals[\s\S]*?headlineConversion\.pool/);
  assert.doesNotMatch(deliveryPanelSource, /label="试用转化率"[\s\S]*?snapshot\.kpis\.conversionRate/);
  assert.match(deliveryPanelSource, /function buildConversionVersionOption[\s\S]*?name: '成交版本占比'[\s\S]*?type: 'pie'/);
  assert.match(deliveryPanelSource, /id="delivery-conversion-version-card" aria-live="polite"[\s\S]*?conversionVersionOption \?[\s\S]*?dlv-version-share-body[\s\S]*?<EChart option=\{conversionVersionOption\}[\s\S]*?dlv-ring-center[\s\S]*?成交客户[\s\S]*?dlv-version-share-legend[\s\S]*?<EmptyBlock text=\{snapshot\.usesCurrentCustomerSnapshot[\s\S]*?本月暂无试用转正式的成交/);

  assert.match(deliveryPanelSource, /dataState\.status === 'loading' && <LoadingView \/>/);
  assert.match(deliveryPanelSource, /<DataState status="error"[\s\S]*?setReloadKey/);
  assert.match(deliveryPanelSource, /dataState\.status === 'empty'[\s\S]*?<DataState status="empty" \/>/);
  assert.match(deliveryPanelSource, /distributionTotal > 0[\s\S]*?buildDistributionOption[\s\S]*?: null/);
  assert.match(deliveryPanelSource, /stillShowZeroSum: false/);
  assert.match(deliveryPanelSource, /\{distributionOption \? \([\s\S]*?<EChart option=\{distributionOption\} onEvents=\{chartEvents\}[\s\S]*?: <EmptyBlock text="该月暂无可用的渠道分布数据" \/>\}/);
  assert.match(deliveryPanelSource, /setDistributionChannel\(\(current\) => current === params\.data\.key \? null : params\.data\.key\)[\s\S]*?setDetailMode\('trial'\)/);
  assert.match(deliveryPanelSource, /className=\{`dlv-legend-row[\s\S]*?aria-pressed=\{item\.key === distributionChannel\}[\s\S]*?setDistributionChannel\(\(current\) => current === item\.key \? null : item\.key\)/);
  assert.match(deliveryPanelSource, /const conversionRows = snapshot\?\.channelConversion \?\? \[\];/);
  assert.match(deliveryPanelSource, /const \[distributionChannel, setDistributionChannel\] = useState\(null\);[\s\S]*?const \[conversionChannel, setConversionChannel\] = useState\(''\);[\s\S]*?const \[expiryStatusFilter, setExpiryStatusFilter\] = useState\('all'\);/);
  assert.doesNotMatch(deliveryPanelSource, /const versionFunnelRows|dlv-version-funnel__track|dlv-snapshot-deal-versions/);
  assert.match(deliveryPanelSource, /const conversionVersionRows = useMemo\([\s\S]*?conversionVersionBreakdownByChannel[\s\S]*?conversionVersionBreakdown[\s\S]*?const conversionVersionOption = useMemo/);
  assert.doesNotMatch(deliveryPanelSource, /handleConversionRowKeyDown|toggleSelectedChannel/);
  assert.doesNotMatch(deliveryPanelSource, /staffChannel|staffModal|StaffCustomerModal|delivery-staff-pane|delivery-staff-customer-dialog/);
  assert.match(deliveryPanelSource, /useEffect\(\(\) => \{[\s\S]{0,120}?setDistributionChannel\(null\)[\s\S]{0,80}?setConversionChannel\(''\)[\s\S]{0,80}?setExpiryStatusFilter\('all'\)[\s\S]{0,120}?\}, \[monthKey\]\);/);
  assert.match(deliveryPanelSource, /function handleMonthChange\(nextMonthKey\) \{[\s\S]{0,180}?setMonthKey\(nextMonthKey\);/);
  assert.doesNotMatch(deliveryPanelSource, /CONVERSION_DIMENSION_OPTIONS|conversionDimension|按团队/);
  assert.match(deliveryPanelSource, /<div className="dlv-overview-grid">[\s\S]*?dlv-card--distribution[\s\S]*?dlv-card--version-share[\s\S]*?<div className="dlv-detail">/);
  assert.match(deliveryPanelSource, /<div className="dlv-detail">[\s\S]*?<ExpiryPanel[\s\S]*?statusFilter=\{expiryStatusFilter\}/);
  assert.match(deliveryPanelSource, /试用到期[\s\S]*?candidate\.channelName[\s\S]*?candidate\.expiryDate/);
  // 交付看板不再写库：延期是它唯一的写入路径，随功能一并移除。
  assert.doesNotMatch(deliveryPanelSource, /saveTrialExtension/);
  assert.match(deliveryPanelSource, /dataState\.status === 'ready' && snapshot\?\.hasData/);
  assert.match(deliveryPanelCss, /\.dlv-overview-grid,[\s\S]*?\.dlv-execution-grid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(deliveryPanelCss, /\.dlv-kpi-grid\s*\{[\s\S]*?grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);/);
  assert.match(deliveryPanelCss, /\.dlv-scope-note\s*\{[\s\S]*?border: 1px solid var\(--line-2\);/);
  assert.match(deliveryPanelCss, /\.dlv-stage-labels\s*\{[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(deliveryPanelCss, /\.dlv-version-drawer\s*\{[\s\S]*?border: 1px solid var\(--line-2\);[\s\S]*?backdrop-filter: var\(--glass-blur\);[\s\S]*?box-shadow: var\(--glass-shadow\);/);
  assert.match(deliveryPanelCss, /\.dlv-comparison-grid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(6, minmax\(0, 1fr\)\);/);
  assert.match(deliveryPanelCss, /\.dlv-slope\s*\{[\s\S]*?grid-template-rows: auto 36px auto;/);
  assert.match(deliveryPanelCss, /\.dlv-slope__line\s*\{[\s\S]*?stroke: var\(--accent-mid\);/);
  assert.match(deliveryPanelCss, /\.dlv-slope__values\s*\{[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(deliveryPanelCss, /\.dlv-slope__line\s*\{[\s\S]*?stroke-width: 2\.5;[\s\S]*?opacity: 1;[\s\S]*?shape-rendering: geometricPrecision;/);
  assert.doesNotMatch(deliveryPanelCss, /dlv-slope-draw|stroke-dasharray|stroke-dashoffset/);
  assert.doesNotMatch(deliveryPanelSource, /pathLength=/);
  assert.match(deliveryPanelCss, /@media \(max-width: 1200px\)[\s\S]*?\.dlv-comparison-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}[\s\S]*?\.dlv-overview-grid,[\s\S]*?\.dlv-execution-grid \{ grid-template-columns: 1fr; \}/);
  assert.match(deliveryPanelCss, /@media \(max-width: 760px\)[\s\S]*?\.dlv-comparison-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}[\s\S]*?\.dlv-detail-metrics--conversion \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(deliveryPanelCss, /\.dlv-kpi,\s*[\s\S]*?\.dlv-card,\s*[\s\S]*?\.dlv-comparison-band,\s*[\s\S]*?\.dlv-extension-panel\s*\{[\s\S]*?background:\s*var\(--dashboard-card-bg\);[\s\S]*?border:\s*1px solid var\(--dashboard-card-border\);/);
  assert.match(deliveryPanelCss, /\.dlv-legend-row:focus-visible[\s\S]*?outline:\s*2px solid var\(--focus-outline\);/);
  assert.match(deliveryPanelCss, /\.dlv-row-hit:focus-visible[\s\S]*?outline:\s*2px solid var\(--focus-outline\);/);
  assert.match(deliveryPanelCss, /\.dlv-conversion-row\.is-selected[\s\S]*?box-shadow:\s*inset 3px 0 0 var\(--accent-mid\);/);
  assert.match(deliveryPanelCss, /\.dlv-version-share-body[\s\S]*?grid-template-columns:[\s\S]*?\.dlv-version-share-legend[\s\S]*?\.dlv-version-share-row/);
  assert.doesNotMatch(deliveryPanelCss, /\.dlv-version-funnel__track|\.dlv-version-funnel__fill/);
  assert.match(deliveryPanelCss, /\.dlv-panel\s*\{[\s\S]*?overflow:\s*visible;/);
  assert.doesNotMatch(deliveryPanelSource, /<table className="dlv-customer-table">/);
  assert.doesNotMatch(deliveryPanelSource, /dlv-table--comparison|dlv-table--conversion|dlv-table--load/);
  assert.doesNotMatch(deliveryPanelCss, /dlv-table--comparison|dlv-table--conversion|dlv-table--load|overflow-x:\s*auto/);
  assert.doesNotMatch(deliveryPanelSource, /客户均价|目标未配置|交付流程可视化|工单与责任分配/);
});

test('gives the version panel the same hover halo as the monthly trend panel without styling the delivery page root', () => {
  assert.match(dashboardCss, /\.dash-secondary-cell \.mt-panel,\s*[\s\S]*?\.dash-version-row \.vf-panel\s*\{[\s\S]*?isolation:isolate;[\s\S]*?transition:border-color \.22s ease, box-shadow \.22s ease;/);
  assert.match(dashboardCss, /\.dash-secondary-cell \.mt-panel:hover,\s*[\s\S]*?\.dash-version-row \.vf-panel:hover,\s*[\s\S]*?\.dash-version-row \.vf-panel:focus-within\s*\{[\s\S]*?border-color:var\(--card-hover-border\);[\s\S]*?box-shadow:var\(--glass-shadow\);/);
  assert.doesNotMatch(dashboardCss, /\.dash-secondary-delivery \.dlv-panel:(?:hover|focus-within)/);
});

test('gives every dashboard card the shared hover halo', () => {
  assert.match(operatingOverviewCss, /\.op-panel\s*\{[\s\S]*?transition:\s*border-color \.22s ease, box-shadow \.22s ease;/);
  assert.match(operatingOverviewCss, /\.op-panel:hover,\s*[\s\S]*?\.op-panel:focus-within\s*\{[\s\S]*?border-color:\s*var\(--card-hover-border\);[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
  assert.match(openingMetricCardsCss, /\.opening-metric-card:hover,\s*[\s\S]*?\.opening-metric-card:focus-visible\s*\{[\s\S]*?border-color:\s*var\(--card-hover-border\);[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
  assert.match(computePageCss, /\.cpu-kpi-slot--clickable:hover \.cpu-kpi,\s*[\s\S]*?\.cpu-kpi-slot--clickable:focus-within \.cpu-kpi\s*\{[\s\S]*?border-color:\s*var\(--card-hover-border\);[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
  assert.match(computePageCss, /\.cpu-panel:hover,\s*[\s\S]*?\.cpu-panel:focus-within\s*\{[\s\S]*?border-color:\s*var\(--card-hover-border\);[\s\S]*?box-shadow:\s*var\(--glass-shadow\);/);
});

test('keeps search result boxes highlighted with persistent edge borders', () => {
  assert.match(operatingOverviewSource, /import SearchResultBorder from '\.\/SearchResultBorder';/);
  assert.match(operatingOverviewSource, /import \{ matchesSearchTerm \} from '\.\.\/lib\/searchMatch';/);
  assert.doesNotMatch(searchResultBorderSource, /ElectricBorder/);
  assert.doesNotMatch(searchResultBorderSource, /<canvas/);
  assert.doesNotMatch(appSource, /import HighlightBeam/);
  assert.doesNotMatch(appSource, /<HighlightBeam/);
  assert.match(operatingOverviewSource, /<SearchResultBorder active=\{matchesSearchTerm\(progressKeywords,\s*searchTerm\)\} className="op-search-result op-search-result--progress">/);
  assert.match(operatingOverviewSource, /<SearchResultBorder active=\{matchesSearchTerm\(ANNUAL_KEYWORDS,\s*searchTerm\)\} className="op-search-result op-search-result--annual">/);
  assert.doesNotMatch(operatingOverviewSource, /CHANNEL_KEYWORDS/);
  assert.doesNotMatch(operatingOverviewSource, /op-search-result--channel/);
  assert.match(searchResultBorderSource, /data-search-match=\{active \? 'true' : undefined\}/);
  assert.match(searchResultBorderSource, /aria-label=\{active \? '搜索命中结果' : undefined\}/);
  assert.match(searchResultBorderSource, /className="search-result-border__content"/);
  assert.match(dashboardCss, /\.search-result-border\[data-search-match="true"\]::before\{[\s\S]*?opacity:\.78;/);
  assert.match(dashboardCss, /\.search-result-border\[data-search-match="true"\]::after\{[\s\S]*?opacity:\.22;/);
  assert.match(dashboardCss, /\.search-result-border\[data-search-current="true"\]::before\{[\s\S]*?opacity:1;[\s\S]*?border-color:rgba\(155,123,255,\.62\);/);
  assert.match(dashboardCss, /\.search-result-border\[data-search-current="true"\]::after\{[\s\S]*?opacity:\.32;/);
  assert.doesNotMatch(dashboardCss, /@keyframes searchResultSoftGlow|@keyframes searchResultSoftFill/);
  assert.doesNotMatch(dashboardCss, /animation:searchResultSoft/);
  assert.doesNotMatch(dashboardCss, /\.eb-/);
  assert.doesNotMatch(dashboardCss, /jitter|zigzag/i);
});

test('keeps the current search result highlight edge-only without full-card purple wash', () => {
  const currentSearchBlock = cssRuleBody(dashboardCss, '.search-result-border[data-search-current="true"]');
  const matchSearchBorderBlock = cssRuleBody(dashboardCss, '.search-result-border[data-search-match="true"]::before');
  const currentSearchBorderBlock = cssRuleBody(dashboardCss, '.search-result-border[data-search-current="true"]::before');
  const currentSearchContentBlock = cssRuleBody(
    dashboardCss,
    '.search-result-border[data-search-current="true"] .search-result-border__content'
  );
  const currentSearchBackgroundBlock = cssRuleBody(
    dashboardCss,
    '.search-result-border::after'
  );

  assert.doesNotMatch(currentSearchBlock, /filter:\s*drop-shadow/);
  assert.doesNotMatch(matchSearchBorderBlock, /animation:/);
  assert.doesNotMatch(currentSearchBorderBlock, /animation:/);
  assert.doesNotMatch(currentSearchContentBlock, /box-shadow:/);
  assert.doesNotMatch(currentSearchBackgroundBlock, /transform:\s*scale/);
  assert.match(dashboardCss, /\.search-result-border::before\{[\s\S]*?border:1px solid rgba\(155,123,255,\.38\);/);
  assert.match(dashboardCss, /\.search-result-border::after\{[\s\S]*?background:rgba\(155,123,255,\.045\);/);
  assert.doesNotMatch(computePageCss, /\.cpu-kpi-slot\[data-search-current="true"\],[\s\S]*?filter:\s*drop-shadow/);
  assert.doesNotMatch(computePageCss, /\.cpu-panel\[data-search-current="true"\][\s\S]*?box-shadow:[\s\S]*?rgba\(96,0,255/);
});

test('removes the overview channel ROI card and replaces the original overview grid', () => {
  assert.doesNotMatch(appSource, /function ChannelRoiPanel/);
  assert.doesNotMatch(appSource, /dash-cell--roi/);
  assert.doesNotMatch(appSource, /panelVisible = \{[\s\S]*?roi:/);
  assert.match(appSource, /<OperatingOverview[\s\S]*?searchTerm=\{searchTerm\}/);
  assert.match(appSource, /className="dash-version-row"/);
  assert.match(appSource, /className="dash-secondary-delivery"/);
  assert.match(dashboardCss, /grid-template-areas:\s*"trend finance";/);
  assert.doesNotMatch(dashboardCss, /"version version"/);
  assert.doesNotMatch(dashboardCss, /grid-template-areas:[\s\S]*?"roi version"/);
});

test('routes overview through the fused operating layout while compute keeps scoped data', () => {
  assert.doesNotMatch(appSource, /TOKEN_STATS/);
  assert.doesNotMatch(appSource, /dash-token/);
  assert.doesNotMatch(appSource, /activeMenu === 'finance'/);
  assert.match(appSource, /const activeChannelKey = getDashboardChannelKey\(activeMenu\);/);
  assert.match(appSource, /<OperatingOverview[\s\S]*?searchTerm=\{searchTerm\}/);
  assert.match(appSource, /<ComputeUsagePage[\s\S]*?searchTerm=\{isComputePage \? searchTerm : ''\}[\s\S]*?dim="day"[\s\S]*?dateRange=\{COMPUTE_DATE_RANGE\}[\s\S]*?computeDataState=\{computeDataState\}[\s\S]*?customerSyncState=\{computeCustomerSyncState\}[\s\S]*?\/>/);
  assert.match(appSource, /getFilteredKpiCards\(\{ dim, dateRange, channel: activeChannelKey \}\)/);
  assert.match(appSource, /<MonthlyTrend channelKey=\{activeChannelKey\} \/>/);
  assert.match(appSource, /<VersionFinancePanel channelKey=\{activeChannelKey\} \/>/);
  assert.doesNotMatch(appSource, /className=\{gridClassName\}/);
});

test('scrolls the dashboard content into view when a sidebar menu item is selected', () => {
  assert.match(appSource, /const pendingMenuScrollRef = useRef\(false\);/);
  assert.match(appSource, /function handleMenuChange\(nextMenu\)/);
  assert.match(appSource, /pendingMenuScrollRef\.current = true;/);
  assert.match(appSource, sidebarInvocationPattern);
  assert.match(appSource, /gridRef\.current\?\.scrollIntoView\(\{\s*behavior:\s*'smooth',\s*block:\s*'start'\s*\}\);/);
  assert.match(dashboardCss, /\.dash-content\{[\s\S]*?scroll-margin-top:18px;/);
});

test('opens monthly and annual drilldowns from the operating overview with contextual modal labels', () => {
  assert.match(operatingOverviewSource, /function OperatingOverview\(\{ searchTerm = '', monthKpiCard, yearKpiCard, onOpenKpi \}\)/);
  assert.match(operatingOverviewSource, /aria-label="打开本月回款明细"[\s\S]*?if \(monthKpiCard\) onOpenKpi\?\.\(monthKpiCard\);/);
  assert.match(operatingOverviewSource, /aria-label="打开年度回款明细"[\s\S]*?if \(yearKpiCard\) onOpenKpi\?\.\(yearKpiCard\);/);
  assert.match(operatingOverviewSource, /<MonthlyRecoveryStructure[\s\S]*?onBlankClick=\{\(\) => \{[\s\S]*?onOpenKpi\?\.\(monthKpiCard\);/);
  assert.match(operatingOverviewSource, /<AnnualRecoveryStructure[\s\S]*?onBlankClick=\{\(\) => \{[\s\S]*?onOpenKpi\?\.\(yearKpiCard\);/);
  assert.match(operatingOverviewSource, /event\.key === 'Enter' \|\| event\.key === ' '/);
  // 昨日开户数走日粒度，其余卡片仍是年/月默认。
  assert.match(kpiModalSource, /const initialDim = isCost \? 'month' : card\.key === 'year' \? 'year' : 'month';/);
  assert.match(kpiModalSource, /const modalTitle = isCost \? '投入趋势与环比' : card\.key === 'year' \? '年度回款明细' : card\.key === 'month' \? '月度回款明细' : card\.title;/);
  assert.match(kpiModalSource, /<h3 className="km-title">\{modalTitle\}<\/h3>/);
  assert.match(kpiModalSource, /className="km-scope-line">当前筛选：\{scope\}<\/span>/);
  assert.match(kpiModalSource, /const COST_DIM_OPTS = \[/);
});

test('keeps channel secondary detail modal on the unified focused glass background without purple glow', () => {
  const channelModalBlock = cssRuleBody(channelPanelCss, '.ch-modal-card');
  const channelMaskBlock = cssRuleBody(channelPanelCss, '.ch-modal-mask');

  assert.match(channelModalBlock, /background: var\(--overlay-bg\);/);
  assert.match(channelModalBlock, /border: 1px solid var\(--line-2\);/);
  assert.match(channelModalBlock, /backdrop-filter: blur\(26px\) saturate\(145%\);/);
  assert.match(channelMaskBlock, /background: rgba\(0, 0, 0, 0\.82\);/);
  assert.match(channelMaskBlock, /backdrop-filter: blur\(14px\) saturate\(120%\);/);
  assert.doesNotMatch(channelModalBlock, /background:\s*transparent;/);
  assert.doesNotMatch(channelModalBlock, /radial-gradient\(circle at 20% 42%, rgba\(255, 79, 216/);
  assert.doesNotMatch(channelModalBlock, /radial-gradient\(circle at 4% 86%, rgba\(96, 0, 255/);
});

test('uses static trend legend and overlapping target versus recovered bars', () => {
  assert.match(monthlyTrendSource, /selectedMode:\s*false/);
  assert.match(monthlyTrendSource, /barGap:\s*'-100%'/);
  assert.match(monthlyTrendSource, /barCategoryGap:\s*'42%'/);
});

test('uses sales filters followed directly by year month day in the KPI modal', () => {
  assert.match(kpiModalSource, /import MultiSegmented from '\.\/MultiSegmented';/);
  assert.match(kpiModalSource, /salesKeys/);
  assert.match(kpiModalSource, /<div className="km-filter-group">[\s\S]*?<span className="km-filter-label">渠道<\/span>[\s\S]*?<MultiSegmented options=\{SALES_FILTER_OPTS\} value=\{salesKeys\} onChange=\{setSalesKeys\} \/>[\s\S]*?<div className="km-filter-group">[\s\S]*?<span className="km-filter-label">粒度<\/span>[\s\S]*?<Segmented options=\{isCost \? COST_DIM_OPTS : DIM_OPTS\} value=\{dim\} onChange=\{setDim\} \/>/);
  assert.doesNotMatch(kpiModalSource, /ORDER_TYPE_OPTS/);
  assert.doesNotMatch(kpiModalSource, /orderType/);
  assert.doesNotMatch(kpiModalSource, /新签/);
  assert.doesNotMatch(kpiModalSource, /续订/);
  assert.doesNotMatch(kpiModalSource, /km-type-control/);
  assert.doesNotMatch(kpiModalSource, /<span>type<\/span>/);
  assert.doesNotMatch(kpiModalSource, /value:\s*'all',\s*label:\s*'全部'/);
});

test('target maintenance exposes inputs only for pre-cutover department months', () => {
  assert.match(maintenancePageSource, /function TargetPeriodCell\(\{ row, column, onEdit, onAnnualEdit, targetDraft \}\)/);
  assert.match(maintenancePageSource, /const editable = row\.type === 'department' && \(column\.month \|\| annual\)\s*&& !column\.targetCrmOwned\s*&& row\.id !== 'summary-all' && row\.id !== 'summary-company-public';/);
  assert.doesNotMatch(maintenancePageSource, /deptIdsWithChildren/);
  assert.match(maintenancePageSource, /onAnnualEdit=\{handleAnnualEdit\}/);
  assert.match(maintenancePageSource, /targetDraft=\{targetDraft\}/);
});

test('data-maintenance sidebar 只保留业务维护分组，系统治理独立到 buildSystemMenu', () => {
  // buildMaintenanceMenu 不再把系统治理页面拼进数据维护工作台
  assert.doesNotMatch(permissionsSource, /function buildMaintenanceMenu\(menuItems, user\) \{[\s\S]*?section: '系统治理'[\s\S]*?return items;/);
  // 系统治理页面改由独立的 buildSystemMenu 输出，归到“系统管理”分组
  assert.match(permissionsSource, /function buildSystemMenu\(user\) \{[\s\S]*?name: '数据管理'[\s\S]*?section: '系统管理'[\s\S]*?name: '账户管理'[\s\S]*?return items;/);
});

test('renders the conversion rate card ahead of the total-investment card', () => {
  assert.match(appSource, /<ConversionRateCard searchTerm=\{searchTerm\} \/>\s*\{financeKpiCards\.map\(\(card\) => \(\s*<ChannelCostSummaryCard/);
});

test('健康分的观察窗天数必须一路传到引擎，中间任何一段漏掉都要被拦住', () => {
  // 这条链路今天断过两次，两次都是静默的：页面照常渲染、不报错，只有分数悄悄变好看。
  // 断点一：buildComputeHealth 的签名只解构 now，把 digestWindowDays 丢了。
  // 断点二：applyComputeDashboardSnapshot 是白名单，没列进去的 key 整个消失。
  // 后果相同——消化率的观察窗塌成 1 天、分母塌成 quota/365，
  // 实测 1,088 个可评分客户里 1,003 个（92%）消化维被顶满，积分加权分虚高 12 分
  // （51 → 63），「几乎没消耗」从 296 家缩到 61 家。
  const healthSource = readFileSync(new URL('./lib/computeHealth.js', import.meta.url), 'utf8');
  const mockSource = readFileSync(new URL('./data/mock.js', import.meta.url), 'utf8');

  // ① 引擎签名要显式接住并透传
  assert.match(healthSource, /\{ now = new Date\(\), digestWindowDays = null \} = \{\}/);
  assert.match(healthSource, /const context = \{[\s\S]{0,40}?now,[\s\S]{0,40}?digestWindowDays,/);
  // ② 消化率要真的用它，而不是写死天数
  assert.match(healthSource, /num\(context\.digestWindowDays\)/);
  // ③ 快照白名单要带上它
  assert.match(mockSource, /computeHealthIntegrity: snapshot\?\.computeHealthIntegrity,/);
  assert.match(mockSource, /COMPUTE_HEALTH_INTEGRITY = snapshot\.computeHealthIntegrity;/);
  // ④ 页面要把它取出来喂给引擎
  assert.match(computePageSource, /getComputeHealthIntegrity\(\)/);
  assert.match(computePageSource, /digestWindowDays: integrity\?\.digestWindowDays/);
  // ⑤ 缺天时必须拒算并明确列出缺失日期，不能把缺口静默当成零消耗。
  assert.match(computePageSource, /healthIntegrity\?\.windowComplete === true/);
  assert.match(computePageSource, /!customerHealthReady \|\| !hasSevenDayUsage \|\| !healthWindowReady/);
  assert.match(computePageSource, /healthIntegrity\?\.missingDates/);
});
