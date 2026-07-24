/*
 * 关键事实即时渲染：直接用结构化上下文（/api/analysis/context）渲染 KPI 与小表，
 * 无需等待大模型生成——大模型只负责判断，事实由这里秒出，同时避免数字被复述走样。
 */
import './AnalysisFacts.css';

function num(value, digits = 1) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

function Chip({ label, value, unit, tone }) {
  return (
    <div className={`af-chip${tone ? ` af-chip--${tone}` : ''}`}>
      <span className="af-chip-label">{label}</span>
      <b className="af-chip-value">{value}{unit && <em>{unit}</em>}</b>
    </div>
  );
}

function revenueFacts(d) {
  const reportMonth = String(d.month || '');
  const analysisMonth = String(d.analysisDate || '').slice(0, 7);
  const isFutureMonth = Boolean(reportMonth && analysisMonth && reportMonth > analysisMonth);
  const sourceKinds = Array.isArray(d.sourceKinds) ? d.sourceKinds : null;
  const factsAvailable = d.revenueFactsAvailable == null
    ? !isFutureMonth
      && d.coverageKind !== 'unknown'
      && (sourceKinds == null || sourceKinds.length > 0)
    : d.revenueFactsAvailable === true;
  if (!factsAvailable) {
    const notStarted = d.reportState === 'not_started' || isFutureMonth;
    return {
      chips: [
        {
          label: '回款事实',
          value: notStarted ? '报告月未开始' : '暂无权威事实',
          unit: '',
          tone: 'warn',
        },
        {
          label: '日历进度 / 入库截止',
          value: `${num(d.calendarProgressPercent)}% / ${d.asOfDate || '截止未知'}`,
          unit: '',
        },
      ],
      table: null,
      note: notStarted
        ? '报告月尚未开始，不把占位零值当作实际回款。'
        : '当前没有可核验回款事实；“暂无”不代表实际回款为 0。',
    };
  }

  const f = d.dailyForecast;
  const conservativeRequired = d.conservativeRequired?.所需日均万元;
  const paceRequired = conservativeRequired ?? f?.requiredDailyToHitTargetWan;
  const recentAvailable = f?.recentDaysAvgWan != null;
  // 只放决策相关的：累计/目标已在左侧明细卡展示且被完成率隐含，不重复占位。
  const chips = [
    { label: '完成率', value: num(d.completionPercent), unit: '%' },
    {
      label: '日历进度 / 入库截止',
      value: `${num(d.calendarProgressPercent)}% / ${d.asOfDate || '截止未知'}`,
      unit: '',
    },
  ];
  if (f) {
    chips.push(
      recentAvailable
        ? {
            label: '近3日 / 保守需',
            value: `${num(f.recentDaysAvgWan, 2)} / ${num(paceRequired, 2)}`,
            unit: '万',
            tone: paceRequired != null && f.recentDaysAvgWan >= paceRequired ? 'good' : 'warn',
          }
        : { label: '日节奏', value: '不可判', unit: '', tone: 'warn' },
      {
        label: '入库 / 动量',
        value: `${Number(d.dataLagDays || 0)}天 / ${f.momentum || '不可判'}`,
        unit: '',
        tone: d.dataLagDays > 0 || f.momentum === '不可判' || f.momentum === '减速' ? 'warn' : undefined,
      },
    );
  } else if (d.isPartialMonth) {
    chips.push(
      { label: '日节奏', value: '不可判', unit: '', tone: 'warn' },
      {
        label: '入库状态',
        value: d.coverageKind === 'monthly_cutoff_unknown' ? '累计截止未知' : '样本不足',
        unit: '',
        tone: 'warn',
      },
    );
  }
  const list = d.channels || [];
  const roiValues = list.map((c) => c.roi).filter((r) => r != null);
  // 只标出 ROI 最低的那一个渠道，红色才有信号意义。
  const minRoi = roiValues.length ? Math.min(...roiValues) : null;
  const efficiencyProvisional = d.channelEfficiency?.provisional === true;
  const negativeNetChannels = new Set(d.channelEfficiency?.negativeNetChannels || []);
  const rows = list.map((c) => {
    const negativeNet = c.net_reversal_risk === true
      || Number(c.recovered_wan) < 0
      || negativeNetChannels.has(c.channel);
    return {
      name: c.channel,
      cells: [`${num(c.recovered_wan)}万`, c.cost_wan != null ? `${num(c.cost_wan)}万` : '—', c.roi != null ? num(c.roi, 2) : '—', c.cost_ratio_percent != null ? `${num(c.cost_ratio_percent)}%` : '—'],
      warn: negativeNet || (minRoi != null && c.roi === minRoi),
      warningLabel: negativeNet
        ? `${c.channel}，净回款为负，存在退款或冲正倒挂`
        : undefined,
    };
  });
  const notes = [];
  if (negativeNetChannels.size) {
    notes.push(`${[...negativeNetChannels].join('、')}净回款为负，ROI 与费比不可解释，需先核对退款与冲正。`);
  }
  if (efficiencyProvisional) {
    notes.push('ROI 与费比是当前已入库回款和月度维护成本的阶段值，回款补录后复核。');
  }
  return {
    chips,
    table: rows.length
      ? { head: ['渠道', '回款', '成本', efficiencyProvisional ? '阶段ROI' : 'ROI', '费比'], rows }
      : null,
    note: notes.join(' ') || null,
  };
}

function renewalFacts(d) {
  const chips = [
    { label: '续费率', value: num(d.renewalRatePercent), unit: '%' },
    { label: '到期', value: num(d.dueCount, 0), unit: '家' },
    { label: '已续', value: num(d.renewedCount, 0), unit: '家' },
    { label: '未续', value: num(d.unrenewedCount, 0), unit: '家', tone: 'warn' },
    { label: '续费额', value: num(d.renewalAmountWan), unit: '万' },
  ];
  const vs = d.byVersion || [];
  const minRate = Math.min(...vs.map((v) => v.renewalRatePercent).filter((r) => r != null));
  const rows = vs.map((v) => ({
    name: v.version,
    cells: [`${v.due}家`, `${v.renewed}家`, v.renewalRatePercent != null ? `${num(v.renewalRatePercent)}%` : '—'],
    warn: Number.isFinite(minRate) && v.renewalRatePercent === minRate,
  }));
  return { chips, table: rows.length ? { head: ['版本', '到期', '已续', '续费率'], rows } : null };
}

function computeFacts(d) {
  const c = d.capacity || {};
  const chips = [
    { label: '利用率', value: num(c.utilizationPercent, 2), unit: '%' },
    { label: '总容量', value: num((c.totalCapacity || 0) / 100000000, 2), unit: '亿点' },
    { label: '周期消耗', value: num((c.consumedCapacity || 0) / 10000, 0), unit: '万点' },
  ];
  const rows = (d.featureAdoption?.byFeature || []).map((x) => ({
    name: x.feature,
    cells: [`${num(x.usageWan, 0)}万点`],
    warn: x.usageWan <= 5,
  }));
  return { chips, table: rows.length ? { head: ['增值功能', '近30日消耗'], rows } : null };
}

function chainFacts(d) {
  const cross = d.crossModule || d;
  const q = cross.productQuality || {};
  const churn = cross.computeChurnSignal || {};
  const exp = cross.revenueExposure || {};
  const chips = [
    { label: '付费客户闲置率', value: num(churn.idleSharePercent), unit: '%', tone: 'warn' },
    { label: '平均AI回复率', value: num(q.avgReplyRatePercent), unit: '%', tone: 'warn' },
    { label: '低回复闲置倍数', value: q.idleRateRatioLowVsHighReply != null ? `${num(q.idleRateRatioLowVsHighReply, 2)}×` : '—', unit: '' },
    { label: '闲置回款敞口', value: num(exp.idleRevenueWan), unit: exp.isSimulated ? '万(模拟)' : '万', tone: 'warn' },
  ];
  const links = cross.versionLinkage || [];
  const minLinkRate = Math.min(...links.map((v) => v.renewalRatePercent).filter((r) => r != null));
  const rows = links.map((v) => ({
    name: v.version,
    cells: [v.lowUsageSharePercent != null ? `${num(v.lowUsageSharePercent)}%` : '—', v.renewalRatePercent != null ? `${num(v.renewalRatePercent)}%` : '—'],
    warn: Number.isFinite(minLinkRate) && v.renewalRatePercent === minLinkRate,
  }));
  return { chips, table: rows.length ? { head: ['版本', '低用量占比', '续费率'], rows } : null };
}

const BY_KIND = { revenue: revenueFacts, renewal: renewalFacts, compute: computeFacts, crossmodule: chainFacts, overall: chainFacts };

export default function AnalysisFacts({ kind, data }) {
  const builder = BY_KIND[kind];
  if (!builder || !data) return null;
  let facts;
  try {
    facts = builder(data);
  } catch {
    return null;
  }
  if (!facts?.chips?.length) return null;

  return (
    <section className={`af af--${kind}`} aria-label="关键事实">
      <div className="af-head">关键事实<span>直读数据库 · 未经模型改写</span></div>
      <div className="af-chips">
        {facts.chips.map((c) => <Chip key={c.label} {...c} />)}
      </div>
      {facts.table && (
        <div className="af-table-wrap">
          <table className="af-table">
            <thead>
              <tr>{facts.table.head.map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {facts.table.rows.map((r) => (
                <tr
                  key={r.name}
                  className={r.warn ? 'af-row--warn' : undefined}
                  aria-label={r.warningLabel || (r.warn ? `${r.name}，当前最低投入产出比` : undefined)}
                >
                  <td>{r.name}</td>
                  {r.cells.map((c, i) => <td key={i} className="af-num">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {facts.note && <p className="af-note">{facts.note}</p>}
    </section>
  );
}
