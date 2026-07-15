import { useState, useRef } from 'react';
import GlassSurface from './GlassSurface/GlassSurface';
import AppIcon from './AppIcon';

export default function ExpandableSearch({
  onChange,
  currentIndex = 0,
  totalResults = 0,
  onNext,
  placement = 'toolbar',
}) {
  const [expanded, setExpanded] = useState(false);
  const [val, setVal] = useState('');
  const inputRef = useRef(null);
  const isSidebar = placement === 'sidebar';
  const hasQuery = val.trim().length > 0;
  const displayIndex = hasQuery ? currentIndex : 0;

  const open = () => {
    setExpanded(true);
    setTimeout(() => {
      try {
        inputRef.current?.focus({ preventScroll: true });
      } catch {
        inputRef.current?.focus();
      }
    }, 140);
  };
  const close = () => {
    if (!val) setExpanded(false);
  };
  function handleKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (hasQuery) onNext?.();
    }
  }

  return (
    <div
      className={`search-wrap${isSidebar ? ' search-wrap--sidebar' : ''}${expanded ? ' search-wrap--expanded' : ''}`}
      onMouseEnter={isSidebar ? undefined : open}
    >
      <GlassSurface
        width={isSidebar ? '100%' : expanded ? 318 : 54}
        height={isSidebar ? 44 : 54}
        borderRadius={isSidebar ? 12 : 27}
        brightness={48}
        blur={7}
        displace={0.35}
        backgroundOpacity={0.035}
        distortionScale={-60}
      >
        <div className="search-inner">
          <button className="search-ico" onClick={open} aria-label="搜索" aria-expanded={expanded}>
            <AppIcon name="search" size={18} />
            {isSidebar && !expanded && <span className="search-label">搜索</span>}
          </button>
          <input
            ref={inputRef}
            value={val}
            onChange={(e) => {
              const next = e.target.value;
              setVal(next);
              if (onChange) onChange(next);
            }}
            onBlur={close}
            onKeyDown={handleKeyDown}
            placeholder="请输入关键词"
            className="search-input"
            style={{ opacity: expanded ? 1 : 0, pointerEvents: expanded ? 'auto' : 'none' }}
          />
          {expanded && hasQuery && (
            <button
              type="button"
              className="search-count"
              aria-label="跳转到下一个搜索结果"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onNext?.()}
            >
              {`${displayIndex}/${totalResults}`}
            </button>
          )}
        </div>
      </GlassSurface>
    </div>
  );
}
