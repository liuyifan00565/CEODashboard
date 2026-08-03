/*
 * 更新时间: 2026-08-03 CST
 * 更新内容: 新增纷享销客 CRM 线索与商机销售管道页，包含来源、阶段、负责人和明细下钻。
 */
import { useEffect, useMemo, useState } from 'react';

import { loadCrmPipeline } from '../data/crmPipeline';
import { CATEGORICAL, useThemeTokens } from '../lib/theme';
import EChart from './EChart';
import './CrmPipelinePage.css';

const NUMBER = new Intl.NumberFormat('zh-CN');
const CURRENCY = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 });

function shortDate(value) {
  return value ? String(value).slice(0, 10) : '—';
}

function refreshLabel(value) {
  if (!value) return '尚未同步';
  return String(value).replace('T', ' ').slice(0, 16);
}

function chartBase(tokens) {
  return {
    animationDuration: 450,
    textStyle: { color: tokens.chartText, fontFamily: 'inherit' },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: tokens.chartPointer } },
      backgroundColor: tokens.chartTooltipBg,
      borderColor: tokens.chartTooltipBorder,
      textStyle: { color: tokens.chartText },
    },
    grid: { left: 16, right: 24, top: 18, bottom: 12, containLabel: true },
    xAxis: {
      type: 'value', minInterval: 1,
      axisLabel: { color: tokens.chartMuted }, axisLine: { lineStyle: { color: tokens.chartAxis } },
      splitLine: { lineStyle: { color: tokens.chartGrid } },
    },
    yAxis: {
      type: 'category',
      axisLabel: { color: tokens.chartText }, axisLine: { show: false }, axisTick: { show: false },
    },
  };
}

function Metric({ label, value, unit, note, tone = '' }) {
  return (
    <article className={`crm-pipeline-kpi ${tone ? `crm-pipeline-kpi--${tone}` : ''}`}>
      <span>{label}</span>
      <div><strong>{value}</strong>{unit && <i>{unit}</i>}</div>
      <p>{note}</p>
    </article>
  );
}

function StatusBadge({ children, tone = '' }) {
  return <span className={`crm-pipeline-status ${tone ? `crm-pipeline-status--${tone}` : ''}`}>{children}</span>;
}

export default function CrmPipelinePage() {
  const tokens = useThemeTokens();
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [tab, setTab] = useState('opportunities');
  const [search, setSearch] = useState('');
  const [lifeStatus, setLifeStatus] = useState('normal');
  const [owner, setOwner] = useState('all');

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading', data: null, error: '' });
    loadCrmPipeline({ signal: controller.signal })
      .then((data) => setState({ status: 'ready', data, error: '' }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ status: 'error', data: null, error: error.message });
      });
    return () => controller.abort();
  }, []);

  const data = state.data;
  const stageOption = useMemo(() => {
    const rows = data?.opportunityStages ?? [];
    return {
      ...chartBase(tokens),
      yAxis: { ...chartBase(tokens).yAxis, data: rows.map((row) => row.label) },
      series: [{
        name: '商机数', type: 'bar', data: rows.map((row) => row.count), barMaxWidth: 24,
        itemStyle: { color: CATEGORICAL.violet, borderRadius: [0, 5, 5, 0] },
        label: { show: true, position: 'right', color: tokens.chartText },
      }],
    };
  }, [data, tokens]);

  const sourceOption = useMemo(() => {
    const rows = [...(data?.leadSources ?? [])].slice(0, 8).reverse();
    return {
      ...chartBase(tokens),
      yAxis: { ...chartBase(tokens).yAxis, data: rows.map((row) => row.label) },
      series: [{
        name: '线索数', type: 'bar', data: rows.map((row) => row.count), barMaxWidth: 22,
        itemStyle: { color: CATEGORICAL.cyan, borderRadius: [0, 5, 5, 0] },
        label: { show: true, position: 'right', color: tokens.chartText },
      }],
    };
  }, [data, tokens]);

  const ownerOption = useMemo(() => {
    const rows = [...(data?.ownerWorkload ?? [])].slice(0, 8).reverse();
    return {
      ...chartBase(tokens),
      legend: { top: 0, right: 6, textStyle: { color: tokens.chartMuted } },
      grid: { ...chartBase(tokens).grid, top: 34 },
      yAxis: { ...chartBase(tokens).yAxis, data: rows.map((row) => row.owner) },
      series: [
        { name: '在跟线索', type: 'bar', stack: 'work', data: rows.map((row) => row.leads), itemStyle: { color: CATEGORICAL.cyan } },
        { name: '进行中商机', type: 'bar', stack: 'work', data: rows.map((row) => row.opportunities), itemStyle: { color: CATEGORICAL.violet, borderRadius: [0, 5, 5, 0] } },
      ],
    };
  }, [data, tokens]);

  const rows = useMemo(
    () => (tab === 'leads' ? data?.leads ?? [] : data?.opportunities ?? []),
    [data, tab],
  );
  const owners = useMemo(() => [...new Set(rows.map((row) => row.owner))].sort(), [rows]);
  const visibleRows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('zh-CN');
    return rows.filter((row) => {
      if (lifeStatus !== 'all' && row.lifeStatus !== lifeStatus) return false;
      if (owner !== 'all' && row.owner !== owner) return false;
      if (!needle) return true;
      return [row.name, row.customerName, row.owner, row.department, row.sourceLabel, row.stageLabel]
        .some((value) => String(value ?? '').toLocaleLowerCase('zh-CN').includes(needle));
    });
  }, [lifeStatus, owner, rows, search]);

  if (state.status === 'loading') return <main className="crm-pipeline-state" role="status">正在加载 CRM 销售管道…</main>;
  if (state.status === 'error') return <main className="crm-pipeline-state crm-pipeline-state--error" role="alert">{state.error}</main>;

  const coverage = data.coverage ?? {};
  const kpis = data.kpis ?? {};
  const amountCoverage = coverage.amountEligible
    ? `${coverage.amountKnown}/${coverage.amountEligible} 条进行中商机填写金额`
    : '暂无进行中商机';

  return (
    <main className="crm-pipeline-page">
      <header className="crm-pipeline-head">
        <div>
          <h2>销售管道</h2>
          <p>线索与商机 · 数据源：{data.source}</p>
        </div>
        <div className="crm-pipeline-head__meta">
          <span>记录创建范围 {shortDate(coverage.firstCreatedAt)} 至 {shortDate(coverage.lastCreatedAt)}</span>
          <span>同步于 {refreshLabel(data.refreshedAt)}</span>
        </div>
      </header>

      <aside className="crm-pipeline-note">
        仅统计 CRM 当前存在且生命状态为“正常”的记录。线索与商机没有可靠的逐条转换关联，因此不展示推测性转化率；金额缺失保留为未知，不按 0 元计算。
      </aside>

      <section className="crm-pipeline-kpis" aria-label="销售管道关键指标">
        <Metric label="在跟线索" value={NUMBER.format(kpis.activeLeads)} unit="条" note={`其中待处理 ${NUMBER.format(kpis.pendingLeads)} 条`} />
        <Metric label="进行中商机" value={NUMBER.format(kpis.activeOpportunities)} unit="个" note="不含赢单、输单与作废" />
        <Metric label="已赢单商机" value={NUMBER.format(kpis.wonOpportunities)} unit="个" note="CRM 正常记录中的赢单" tone="good" />
        <Metric label="已知管道金额" value={CURRENCY.format(kpis.knownPipelineAmount)} note={amountCoverage} tone="warn" />
      </section>

      <section className="crm-pipeline-chart-grid">
        <article className="crm-pipeline-card">
          <header><div><h3>商机阶段</h3><p>正常生命状态 · 含进行中与已结束</p></div></header>
          <EChart option={stageOption} style={{ height: 286 }} />
        </article>
        <article className="crm-pipeline-card">
          <header><div><h3>线索来源</h3><p>正常生命状态 · 前 8 个来源</p></div></header>
          <EChart option={sourceOption} style={{ height: 286 }} />
        </article>
        <article className="crm-pipeline-card crm-pipeline-card--wide">
          <header><div><h3>负责人工作量</h3><p>在跟线索 + 进行中商机 · 前 8 位</p></div></header>
          <EChart option={ownerOption} style={{ height: 286 }} />
        </article>
      </section>

      <section className="crm-pipeline-card crm-pipeline-detail">
        <header className="crm-pipeline-detail__head">
          <div>
            <h3>CRM 明细</h3>
            <p>当前筛选 {NUMBER.format(visibleRows.length)} 条</p>
          </div>
          <div className="crm-pipeline-tabs" role="tablist" aria-label="CRM 明细类型">
            <button type="button" className={tab === 'opportunities' ? 'is-active' : ''} onClick={() => { setTab('opportunities'); setOwner('all'); }}>商机</button>
            <button type="button" className={tab === 'leads' ? 'is-active' : ''} onClick={() => { setTab('leads'); setOwner('all'); }}>线索</button>
          </div>
        </header>
        <div className="crm-pipeline-filters">
          <input aria-label="搜索 CRM 明细" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索名称、客户、负责人或来源" />
          <select aria-label="生命状态" value={lifeStatus} onChange={(event) => setLifeStatus(event.target.value)}>
            <option value="normal">正常记录</option><option value="all">全部生命状态</option><option value="invalid">作废记录</option>
          </select>
          <select aria-label="负责人" value={owner} onChange={(event) => setOwner(event.target.value)}>
            <option value="all">全部负责人</option>{owners.map((name) => <option value={name} key={name}>{name}</option>)}
          </select>
        </div>
        <div className="crm-pipeline-table-wrap">
          <table>
            <thead>
              {tab === 'leads' ? (
                <tr><th>线索</th><th>业务状态</th><th>来源</th><th>负责人</th><th>部门</th><th>创建时间</th><th>最后更新</th></tr>
              ) : (
                <tr><th>商机</th><th>客户</th><th>阶段</th><th>预计金额</th><th>赢率</th><th>负责人</th><th>最后更新</th></tr>
              )}
            </thead>
            <tbody>
              {visibleRows.map((row) => tab === 'leads' ? (
                <tr key={row.id}>
                  <td><strong>{row.name}</strong>{row.lifeStatus !== 'normal' && <StatusBadge tone="muted">{row.lifeStatusLabel}</StatusBadge>}</td>
                  <td><StatusBadge>{row.statusLabel}</StatusBadge></td><td>{row.sourceLabel}</td><td>{row.owner}</td><td>{row.department}</td><td>{shortDate(row.createdAt)}</td><td>{shortDate(row.modifiedAt)}</td>
                </tr>
              ) : (
                <tr key={row.id}>
                  <td><strong>{row.name}</strong>{row.lifeStatus !== 'normal' && <StatusBadge tone="muted">{row.lifeStatusLabel}</StatusBadge>}</td>
                  <td>{row.customerName ?? '—'}</td><td><StatusBadge tone={row.status === '2' ? 'good' : ''}>{row.stageLabel}</StatusBadge></td>
                  <td>{row.amount == null ? <span className="crm-pipeline-unknown">未填写</span> : CURRENCY.format(row.amount)}</td>
                  <td>{row.probability == null ? '—' : `${row.probability}%`}</td><td>{row.owner}</td><td>{shortDate(row.modifiedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
