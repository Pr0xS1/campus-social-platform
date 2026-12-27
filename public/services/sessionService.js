export async function accountRequest(path, body, method = 'POST', signal) {
  const options = body === undefined ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const response = await fetch('/api' + path, { ...options, signal });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error.message), { status: response.status });
  if (['/auth/login', '/auth/register', '/auth/logout'].includes(path)) {
    window.dispatchEvent(new Event('litchi-session'));
    try { localStorage.setItem('litchi.sessionChanged', String(Date.now())); } catch { /* 禁用本地存储时通过轮询同步 */ }
  }
  return result.data;
}

export async function getCurrentUser() {
  return accountRequest('/auth/me');
}
