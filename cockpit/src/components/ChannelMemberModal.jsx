import { createPortal } from 'react-dom';
import AppIcon from './AppIcon';
import { getChannelCompletionRows, getSalesMemberRows } from '../data/mock';
import { fmtWan } from '../lib/format';
import './ChannelMemberModal.css';

export default function ChannelMemberModal({ channelKey, period = 'month', onClose }) {
  const openRow = getChannelCompletionRows(period).find((row) => row.key === channelKey);
  const members = channelKey ? getSalesMemberRows(channelKey, period) : [];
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
            return (
              <div className="ch-member-row" key={member.key}>
                <div className="ch-member-main">
                  <span className="ch-member-name">{member.name}</span>
                  <span className="ch-member-money">{fmtWan(member.recovered)}</span>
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
