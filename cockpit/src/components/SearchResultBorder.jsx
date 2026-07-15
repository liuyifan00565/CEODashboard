export default function SearchResultBorder({ active, children, className = '' }) {
  const wrapperClassName = ['search-result-border', className].filter(Boolean).join(' ');

  return (
    <div
      data-search-match={active ? 'true' : undefined}
      data-search-current={active ? 'false' : undefined}
      aria-label={active ? '搜索命中结果' : undefined}
      className={wrapperClassName}
    >
      <div className="search-result-border__content">{children}</div>
    </div>
  );
}
