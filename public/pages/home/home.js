import { getHomeFeed } from '../../services/feedService.js';
import { renderPosts } from '../../components/post-card/post-card.js';
import { homeSearch } from '../../components/user-search/user-search.js';

export async function homePage(params, signal, navigate) {
  const page = document.createDocumentFragment();
  page.append(homeSearch(navigate), renderPosts(await getHomeFeed()));
  return page;
}
