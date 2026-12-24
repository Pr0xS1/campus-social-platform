import { getHomeFeed } from '../../services/feedService.js';
import { renderPosts } from '../../components/post-card/post-card.js';

export async function homePage() {
  return renderPosts(await getHomeFeed());
}
