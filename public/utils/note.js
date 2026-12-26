const themes = ['peach', 'lilac', 'mint', 'butter', 'sky'];

// 发布接口目前只有 content 字段，用首行作标题、其余文字作正文，不额外改数据协议。
export function splitNoteContent(content) {
  const normalized = String(content ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return { title: '', body: '' };
  const [firstLine, ...rest] = normalized.split('\n');
  const body = rest.join('\n').trim();
  return body ? { title: firstLine.trim(), body } : { title: normalized, body: '' };
}

export function getNoteTitle(content) {
  return splitNoteContent(content).title;
}

// 纯文字笔记没有图片时，用稳定的柔和渐变作为封面。
export function getNoteTheme(id) {
  const total = [...String(id ?? '')].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return themes[total % themes.length];
}
