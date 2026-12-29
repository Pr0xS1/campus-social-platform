import axios from '../vendor/axios/axios.min.js';

export async function search(kind, keyword, cursor, signal) {
  const limit = kind === 'users' ? 4 : 10;
  const response = await axios.post('/api/' + kind + '/search',
    { keyword, cursor, limit }, { signal, timeout: 10000 });
  return response.data.data;
}
