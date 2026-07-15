/*
 Update time: 2026-07-15 17:49 CST
 Update content: Extracted the active person-level channel drilldown from the retired standalone channel panel.
*/
import { createPortal } from 'react-dom';
import AppIcon from './AppIcon';
import { getChannelCompletionRows, getSalesMemberRows } from '../data/mock';
import { fmtPct, fmtWan } from '../lib/format';
import { channelCompletionBarBackground } from '../lib/channelCompletionBar';
import { useThemeTokens } from '../lib/theme';
import './ChannelMemberModal.css';

export default function ChannelMemberModal({ channelKey, period = 'month', onClose }) {
  const tokens = useThemeTokens();
  const openRow = getChannelCompletionRows(period).find((row) => row.key === channelKey);
  const members = channelKey ? getSalesMemberRows(channelKey, period) : [];
  const periodLabel = period === 'year' ? '年度' : '本月';
  const modalTitle = openRow ? `${openRow.name}${periodLabel}人员完成明细` : '';

  if (!openRow) return null;

  return createPortal(
    <div className="ch-modal" role="dialog" aria-modal="true" aria-label={modalTitle}>
      <button type="button" className="ch-modal-mask" aria-label="关闭" onClick={onClose} />
      <div className="ch-modal-card">
        <div className="ch-modal-head">
          <div>
            <h3>{modalTitle}</h3>
            <span>当前口径：{openRow.name} · {periodLabel} · 单位：万元 · 按完成率降序排列</span>
          </div>
          <button type="button" className="ch-modal-close" aria-label="关闭" onClick={onClose}>
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="ch-member-list">
          {members.length ? members.map((member) => {
            const pct = member.completion;
            const progressBackground = channelCompletionBarBackground(member, tokens.progressMid);
            return (
              <div className={`ch-member-row${pct < 80 ? ' ch-member-row--warn' : ''}`} key={member.key}>
                <div className="ch-member-main">
                  <span className="ch-member-name">{member.name}</span>
                  <span className="ch-member-money">
                    {fmtWan(member.recovered)} / 目标 {fmtWan(member.target)}
                  </span>
                </div>
                <div className="ch-member-progress">
                  <div className="ch-member-bar">
                    <span
                      style={{
                        width: `${Math.min(pct, 100)}%`,
                        background: progressBackground,
                      }}
                    />
                  </div>
                  <b>{fmtPct(pct)}</b>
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
