// 迷你趋势线：把一组数值映射成 viewBox 内的折线 path。
export function sparklinePath(values, width = 200, height = 32, padding = 3) {
  if (!values.length) return '';
  const numbers = values.map((value) => Number(value) || 0);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const span = max - min || 1;
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;

  return numbers.map((value, index) => {
    const x = padding + (numbers.length === 1 ? innerWidth : (innerWidth / (numbers.length - 1)) * index);
    const y = padding + innerHeight - ((value - min) / span) * innerHeight;
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}
