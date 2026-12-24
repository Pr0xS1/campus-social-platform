const actions = [
  ['like', '点赞', 'likeCount'],
  ['comment', '评论', 'commentCount'],
  ['bookmark', '收藏', 'bookmarkCount'],
  ['share', '转发', 'shareCount'],
];

function createPostCard(post) {
  const card = document.createElement('article');
  card.className = 'post';
  card.innerHTML = `
    <header>
      <img class="avatar" alt="">
      <strong></strong>
      <span class="time"></span>
    </header>
    <p class="content"></p>
    <footer></footer>`;

  // 动态正文和作者资料始终作为纯文本填入。
  card.querySelector('.avatar').src = post.author.avatarUrl;
  card.querySelector('strong').textContent = post.author.nickname;
  card.querySelector('.time').textContent = post.timeLabel;
  card.querySelector('.content').textContent = post.content;

  const footer = card.querySelector('footer');
  post.imageUrls.forEach((url, index) => {
    const photo = document.createElement('img');
    photo.className = 'media';
    photo.src = url;
    photo.alt = post.imageDescriptions?.[index] ?? '动态配图';
    footer.before(photo);
  });

  if (post.video) {
    const preview = document.createElement('div');
    preview.className = 'video';
    preview.innerHTML = '<img class="media"><span class="duration"></span>';
    const poster = preview.querySelector('img');
    poster.src = post.video.poster;
    poster.alt = '视频封面：' + post.video.description;
    preview.querySelector('.duration').textContent = post.video.duration;
    footer.before(preview);
  }

  // 当前只显示统计数字，不创建可点击的按钮。
  for (const [icon, label, field] of actions) {
    const stat = document.createElement('span');
    const image = document.createElement('img');
    image.src = './logo/' + icon + '.svg';
    image.alt = label;
    stat.append(image, String(post[field]));
    footer.append(stat);
  }
  return card;
}

export function renderPosts(posts) {
  const feed = document.createElement('section');
  feed.setAttribute('aria-label', '动态列表');
  feed.append(...posts.map(createPostCard));
  return feed;
}
