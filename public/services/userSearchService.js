import { accountRequest } from './sessionService.js';

export function searchUsers(keyword, cursor, signal) {
  return accountRequest('/users/search', { keyword, cursor, limit: 20 }, 'POST', signal);
}
