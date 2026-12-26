export async function accountRequest(path, body, method = 'POST') {
  const options = body === undefined ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const response = await fetch('/api' + path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error.message);
  return result.data;
}

export async function getCurrentUser() {
  return accountRequest('/auth/me');
}
