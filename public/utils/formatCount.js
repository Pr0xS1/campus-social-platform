// 先按整数人数舍入到百分之一单位，避免 12,345 显示为 12.34K。
export function formatFollowerCount(count) {
  if (!Number.isInteger(count) || count < 0) return '0';
  if (count < 1000) return String(count);
  const hundredthsK = Math.round(count / 10);
  if (hundredthsK < 100000) return (hundredthsK / 100).toFixed(2) + 'K';
  return (Math.round(count / 10000) / 100).toFixed(2) + 'M';
}
