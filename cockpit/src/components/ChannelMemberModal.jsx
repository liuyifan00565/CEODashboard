import { createPortal } from 'react-dom';
import AppIcon from './AppIcon';
import { getChannelCompletionRows, getSalesMemberRows } from '../data/mock';
import { fmtWan } from '../lib/format';
import './ChannelMemberModal.css';

export default function ChannelMemberModal({ channelKey, period = 'month', onClose }) {
  const openRow = getChannelCompletionRows(period).find((row) => row.key === channelKey);
  const members = channelKey ? getSalesMemberRows(channelKey, period) : [];
  const maxRecovered = Math.max(...members.map((member) => Number(member.recovered) || 0), 0);
  const periodLabel = period === 'year' ? '年度' : '本月';
  const modalTitle = openRow ? `${openRow.name}${periodLabel}人员回款明细` : '';

  if (!openRow) return null;

  return createPortal(
    <div className="ch-modal" role="dialog" aria-modal="true" aria-label={modalTitle}>
      <button type="button" className="ch-modal-mask" aria-label="关闭" onClick={onClose} />
      <div className="ch-modal-card">
        <div className="ch-modal-head">
          <div>
            <h3>{modalTitle}</h3>
            <span>当前口径：{openRow.name} · {periodLabel} · 单位：万元 · 按回款金额降序排列</span>
          </div>
          <button type="button" className="ch-modal-close" aria-label="关闭" onClick={onClose}>
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="ch-member-list">
          {members.length ? members.map((member) => {
            const recovered = Number(member.recovered) || 0;
            // 条形按人员回款相对榜首缩放：第一名占满，其余按比例；非零至少 2% 保证可见
            const barPct = maxRecovered > 0 ? Math.max((recovered / maxRecovered) * 100, recovered > 0 ? 2 : 0) : 0;
            return (
              <div className="ch-member-row" key={member.key}>
                <div className="ch-member-main">
                  <span className="ch-member-name">{member.name}</span>
                  <span className="ch-member-money">{fmtWan(member.recovered)}</span>
                </div>
                <div className="ch-member-bar" aria-hidden="true">
                  <span className="ch-member-bar__fill" style={{ width: `${barPct}%` }} />
                </div>
              </div>
            );
          }) : <div className="ch-member-empty">当前渠道暂无人员回款数据</div>}
        </div>
      </div>
    </div>,
    document.body
  );
}
