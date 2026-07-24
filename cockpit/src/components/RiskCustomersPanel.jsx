/*
 * 客户流失预警面板：把跨模块「算力闲置 → 回款敞口 → 高风险客户名单」渲染成可读表格。
 * 数据来自 /api/risk/cross-module（结构化 JSON，直读库）。回款金额只认真实订单；
 * 没有可用订单时显式显示不可用，不能用 0 或模拟值补位。
 */
import { useEffect, useState } from 'react';

import { authAwareFetch } from '../lib/auth';
import './RiskCustomersPanel.css';

function wan(value) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : '—';
}

function pointsToWan(value) {
  const n = Number(value) || 0;
  return `${(n / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}万点`;
}

export default function RiskCustomersPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await authAwareFetch('/api/risk/cross-module', { signal: controller.signal });
        if (!res.ok) throw new Error(`接口返回 ${res.status}`);
        const json = await res.json();
        if (alive) setData(json);
      } catch (err) {
        if (err.name !== 'AbortError' && alive) setError(err.message || '加载失败');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; controller.abort(); };
  }, []);

  const exposure = data?.revenueExposure;
  const customers = data?.topRiskCustomers || [];
  const linkage = data?.versionLinkage || [];
  const revenueAvailable = exposure?.available === true;

  return (
    <section className="risk-panel" aria-label="客户流失预警">
      <header className="risk-head">
        <div>
          <h3>客户流失预警<span className="risk-sub">算力闲置 → 续费 → 回款敞口</span></h3>
        </div>
        {exposure && !revenueAvailable && (
          <span className="risk-badge" title="当前没有可用于客户级对账的真实回款订单">回款金额：不可用</span>
        )}
      </header>

      {loading && <div className="risk-state">正在加载经营风险数据…</div>}
      {error && <div className="risk-state risk-state--error">加载失败：{error}</div>}

      {!loading && !error && exposure && (
        <>
          <div className="risk-kpis">
            <div className="risk-kpi risk-kpi--warn">
              <span className="risk-kpi-label">闲置客户回款敞口</span>
              <b className="risk-kpi-value">{wan(exposure.idleRevenueWan)}<em>万</em></b>
              <span className="risk-kpi-foot">占付费回款 {exposure.idleRevenueSharePercent ?? '—'}%</span>
            </div>
            <div className="risk-kpi">
              <span className="risk-kpi-label">闲置付费客户</span>
              <b className="risk-kpi-value">{exposure.idleCustomers ?? '—'}<em>家</em></b>
              <span className="risk-kpi-foot">共匹配 {exposure.matchedCustomers ?? '—'} 家付费客户</span>
            </div>
            <div className="risk-kpi">
              <span className="risk-kpi-label">付费回款(匹配口径)</span>
              <b className="risk-kpi-value">{wan(exposure.totalRevenueWan)}<em>万</em></b>
              <span className="risk-kpi-foot">{revenueAvailable ? '真实订单口径' : '真实订单尚不可用'}</span>
            </div>
          </div>

          {linkage.length > 0 && (
            <div className="risk-linkage" aria-label="版本联动">
              {linkage.map((v) => (
                <div className="risk-linkage-row" key={v.version}>
                  <span className="risk-linkage-name">{v.version}</span>
                  <span className="risk-linkage-metric">低用量 {v.lowUsageSharePercent ?? '—'}%</span>
                  <span className={`risk-linkage-metric${(v.renewalRatePercent ?? 100) < 85 ? ' risk-linkage-metric--weak' : ''}`}>
                    续费 {v.renewalRatePercent ?? '—'}%
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="risk-table-wrap">
            <table className="risk-table">
              <thead>
                <tr>
                  <th>客户</th>
                  <th>版本</th>
                  <th>风险</th>
                  <th>用量</th>
                  <th>余额</th>
                  <th>回款</th>
                  <th>销售</th>
                  <th>客成</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c, i) => (
                  <tr key={`${c.customer}-${i}`}>
                    <td className="risk-cell-name" title={c.customer}>{c.customer}</td>
                    <td>{c.version}</td>
                    <td><span className={`risk-tag risk-tag--${c.riskTag === '零用量' ? 'zero' : 'low'}`}>{c.riskTag}</span></td>
                    <td className="risk-num">{pointsToWan(c.usagePoints)}</td>
                    <td className="risk-num">{pointsToWan(c.balancePoints)}</td>
                    <td className="risk-num">{c.recoveredWan != null ? `${wan(c.recoveredWan)}万` : '—'}</td>
                    <td>{c.salesOwner || '—'}</td>
                    <td>{c.successOwner || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="risk-foot">
            口径：付费客户中用量≤1万点视为闲置（含零用量），排除个人/试用/免费与测试/已退账号。
            {!revenueAvailable && '当前没有可对账的真实订单，客户级回款金额与敞口不可用。'}
            关联为待验证趋势，非已确认因果。
          </p>
        </>
      )}
    </section>
  );
}
