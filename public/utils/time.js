import { language } from '../services/preferenceService.js';

function toDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// 列表使用相对时间；精确时间放在 time 元素的 title 中。
export function formatRelativeTime(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return '';
  const difference = Math.max(0, now - date.getTime());
  const minutes = Math.floor(difference / 60_000);
  if (language() === 'en-US') {
    if (!minutes) return 'Just now';
    if (minutes >= 7 * 1440) return formatShortDate(date, new Date(now));
    const [amount, unit] = minutes < 60 ? [minutes, 'minute']
      : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day'];
    return new Intl.RelativeTimeFormat('en-US').format(-amount, unit);
  }
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}天前`;
  return formatShortDate(date, new Date(now));
}

export function formatShortDate(value, now = new Date()) {
  const date = toDate(value);
  if (!date) return '';
  if (language() === 'en-US') {
    return date.toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
  }
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
  if (date.getFullYear() === now.getFullYear()) return monthDay;
  return `${date.getFullYear()}年${monthDay}`;
}

// 按浏览器本地时区展示详情中的完整时间。
export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return '';
  if (language() === 'en-US') {
    return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  }
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toDateTimeAttribute(value) {
  const date = toDate(value);
  return date ? date.toISOString() : '';
}
