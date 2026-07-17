import { useEffect, useRef, useState } from 'react';
import GlassSurface from './GlassSurface/GlassSurface'
import AppIcon from './AppIcon';
import MetallicPaint from './MetallicPaint/MetallicPaint';
import './Sidebar.css'

const SIDEBAR_LEAVE_MS = 110;
const SIDEBAR_ENTER_MS = 220;

function groupItemsBySection(items) {
  return items.reduce((sections, item) => {
    const title = item.section ?? '导航';
    let section = sections.find((candidate) => candidate.title === title);
    if (!section) {
      section = { title, items: [] };
      sections.push(section);
    }
    section.items.push(item);
    return sections;
  }, []);
}

export default function Sidebar({
  items = [],
  active,
  onChange,
  transitionKey = 'default',
  brandTitle = '福客经营驾驶舱',
  brandMeta = '',
  accountLabel = '',
  accountRoleLabel = '',
  onChangePassword,
  onLogout,
  theme = 'dark',
  onThemeChange,
}) {
  const [transitionState, setTransitionState] = useState(() => ({
    items,
    active,
    transitionKey,
    phase: 'ready',
  }));
  const latestPropsRef = useRef({ items, active, transitionKey });
  const transitionKeyRef = useRef(transitionKey);
  const enterTimerRef = useRef(0);

  latestPropsRef.current = { items, active, transitionKey };

  useEffect(() => {
    if (transitionKeyRef.current === transitionKey) return undefined;

    transitionKeyRef.current = transitionKey;
    setTransitionState((current) => ({ ...current, phase: 'leaving' }));

    const leaveTimer = window.setTimeout(() => {
      const latest = latestPropsRef.current;
      setTransitionState({
        items: latest.items,
        active: latest.active,
        transitionKey: latest.transitionKey,
        phase: 'entering',
      });

      const enterTimer = window.setTimeout(() => {
        const settled = latestPropsRef.current;
        enterTimerRef.current = 0;
        setTransitionState({
          items: settled.items,
          active: settled.active,
          transitionKey: settled.transitionKey,
          phase: 'ready',
        });
      }, SIDEBAR_ENTER_MS);

      enterTimerRef.current = enterTimer;
    }, SIDEBAR_LEAVE_MS);

    return () => {
      window.clearTimeout(leaveTimer);
      if (enterTimerRef.current) {
        window.clearTimeout(enterTimerRef.current);
        enterTimerRef.current = 0;
      }
    };
  }, [transitionKey]);

  const isSettled = transitionState.phase === 'ready' && transitionState.transitionKey === transitionKey;
  const visibleItems = isSettled ? items : transitionState.items;
  const visibleActive = isSettled ? active : transitionState.active;
  const visiblePhase = transitionState.transitionKey === transitionKey ? transitionState.phase : 'leaving';
  const sections = groupItemsBySection(visibleItems);
  const accountInitial = accountLabel.trim().charAt(0) || '用';
  const nextTheme = theme === 'light' ? 'dark' : 'light';
  const themeLabel = theme === 'light' ? '切换到深色主题' : '切换到浅色主题';

  return (
    <GlassSurface
      width="100%"
      height="auto"
      borderRadius={24}
      brightness={46}
      blur={12}
      displace={0.22}
      backgroundOpacity={0.052}
      distortionScale={-44}
      className="sb-glass"
    >
      <nav className={`sb-root sb-root--${visiblePhase}`} aria-label="主导航" data-transition-key={transitionKey}>
        <div className="sb-brand" aria-label={`${brandTitle}${brandMeta ? ` ${brandMeta}` : ''}`}>
          <span className="sb-brand-logo" aria-hidden="true">
            <MetallicPaint
              imageSrc="/logo-black.png"
              seed={64}
              scale={3.4}
              refraction={0.018}
              blur={0.014}
              liquid={0.68}
              speed={0.28}
              brightness={1.72}
              contrast={0.82}
              lightColor="#ffffff"
              darkColor="#050505"
              tintColor="#f0d99a"
              chromaticSpread={1.8}
              distortion={0.72}
              contour={0.28}
            />
          </span>
          <span className="sb-brand-copy">
            <b>{brandTitle}</b>
            {brandMeta && <small>{brandMeta}</small>}
          </span>
        </div>
        {(accountLabel || onThemeChange || onChangePassword || onLogout) && (
          <div className="sb-account" aria-label={accountLabel ? `账号 ${accountLabel}` : '账号操作'}>
            {onThemeChange ? (
              <button
                type="button"
                className={`sb-account-theme sb-account-theme--${theme === 'light' ? 'moon' : 'sun'}`}
                onClick={() => onThemeChange(nextTheme)}
                aria-label={themeLabel}
                title={themeLabel}
              >
                <AppIcon name={theme === 'light' ? 'moon' : 'sun'} size={15} />
              </button>
            ) : (
              <span className="sb-account-avatar" aria-hidden="true">{accountInitial}</span>
            )}
            <span className="sb-account-copy">
              {accountLabel && (
                <>
                  <small>当前账号</small>
                  <b>{accountLabel}</b>
                  {accountRoleLabel && <em>{accountRoleLabel}</em>}
                </>
              )}
            </span>
            {onChangePassword && (
              <button type="button" className="sb-account-action" onClick={onChangePassword} aria-label="修改密码" title="修改密码">
                <AppIcon name="key" size={15} />
              </button>
            )}
            {onLogout && (
              <button type="button" className="sb-account-logout" onClick={onLogout} aria-label="退出登录" title="退出登录">
                <AppIcon name="logout" size={15} />
              </button>
            )}
          </div>
        )}
        {sections.map((section) => (
          <section className="sb-section" key={section.title}>
            <span className="sb-section-title">{section.title}</span>
            <ul className="sb-list">
              {section.items.map((item) => (
                <li key={item.key} className="sb-list-item">
                  <button
                    type="button"
                    className={`sb-item${item.key === visibleActive ? ' sb-item--active' : ''}`}
                    onClick={() => onChange && onChange(item.key)}
                    aria-label={item.name}
                    title={item.name}
                    disabled={Boolean(item.disabled)}
                  >
                    <AppIcon name={item.icon ?? item.key} className="sb-icon" size={16} />
                    <span className="sb-name">{item.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </GlassSurface>
  )
}
