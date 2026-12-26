import { createLikeButton } from '../../components/post-card/post-card.js';
import { showToast } from '../../components/toast/toast.js';
import { getCurrentUser } from '../../services/sessionService.js';
import {
  POST_LIMITS,
  addComment,
  deletePost,
  getPostDetail,
} from '../../services/postService.js';
import { splitNoteContent } from '../../utils/note.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';

function iconUrl(name) {
  return new URL(`../../logo/${name}.svg`, import.meta.url).href;
}

function createHeading() {
  const heading = document.createElement('header');
  heading.className = 'subpage-heading';
  heading.innerHTML = `
    <a class="back-link" href="#/home" aria-label="返回首页">‹</a>
    <h1>动态详情</h1>`;
  return heading;
}

function createErrorState() {
  const empty = document.createElement('section');
  empty.className = 'empty-state';
  const title = document.createElement('h1');
  title.textContent = '动态不存在或不可见';
  const text = document.createElement('p');
  text.textContent = '它可能已经被删除，或者你没有查看这条动态的权限。';
  const back = document.createElement('a');
  back.className = 'button button--secondary';
  back.href = '#/home';
  back.textContent = '返回首页';
  empty.append(title, text, back);
  return empty;
}

function createGallery(post) {
  const images = post.imageUrls ?? [];
  if (images.length) {
    const gallery = document.createElement('div');
    gallery.className = 'note-gallery';
    const track = document.createElement('div');
    track.className = 'gallery-track';
    track.setAttribute('role', 'group');
    track.setAttribute('aria-label', `共 ${images.length} 张图片`);
    if (images.length > 1) track.tabIndex = 0;

    images.forEach((url, index) => {
      const slide = document.createElement('div');
      slide.className = 'gallery-slide';
      const image = document.createElement('img');
      image.src = url;
      image.alt = post.imageDescriptions?.[index] ?? `${post.author.nickname}发布的第 ${index + 1} 张图片`;
      image.decoding = 'async';
      image.addEventListener('error', () => {
        slide.classList.add('gallery-slide--broken');
        image.hidden = true;
        const label = document.createElement('span');
        label.className = 'gallery-broken-label';
        label.textContent = '图片加载失败';
        slide.append(label);
      }, { once: true });
      slide.append(image);
      track.append(slide);
    });
    gallery.append(track);

    if (images.length > 1) {
      let current = 0;
      const counter = document.createElement('span');
      counter.className = 'gallery-counter';
      counter.setAttribute('aria-live', 'polite');
      const dots = document.createElement('div');
      dots.className = 'gallery-dots';
      dots.setAttribute('aria-hidden', 'true');
      const dotItems = images.map(() => {
        const dot = document.createElement('span');
        dots.append(dot);
        return dot;
      });
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.className = 'gallery-arrow gallery-arrow--previous';
      previous.setAttribute('aria-label', '上一张图片');
      previous.textContent = '‹';
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'gallery-arrow gallery-arrow--next';
      next.setAttribute('aria-label', '下一张图片');
      next.textContent = '›';

      function paint(index) {
        current = index;
        counter.textContent = `${current + 1} / ${images.length}`;
        dotItems.forEach((dot, dotIndex) => dot.classList.toggle('is-active', dotIndex === current));
      }
      function goTo(index) {
        const target = (index + images.length) % images.length;
        track.scrollTo({ left: track.clientWidth * target, behavior: 'smooth' });
      }

      track.addEventListener('scroll', () => {
        const index = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        if (index !== current && index >= 0 && index < images.length) paint(index);
      }, { passive: true });
      previous.addEventListener('click', () => goTo(current - 1));
      next.addEventListener('click', () => goTo(current + 1));
      track.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          goTo(current - 1);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          goTo(current + 1);
        }
      });

      paint(0);
      gallery.append(previous, next, dots, counter);
    }
    return gallery;
  }

  if (post.video) {
    const gallery = document.createElement('div');
    gallery.className = 'note-gallery note-gallery--video';
    const poster = document.createElement('img');
    poster.className = 'gallery-video-poster';
    poster.src = post.video.poster;
    poster.alt = '视频封面：' + post.video.description;
    poster.decoding = 'async';
    const play = document.createElement('span');
    play.className = 'note-play gallery-play';
    play.setAttribute('aria-hidden', 'true');
    const duration = document.createElement('span');
    duration.className = 'note-duration gallery-duration';
    duration.textContent = post.video.duration;
    gallery.append(poster, play, duration);
    return gallery;
  }
  return null;
}

function createCommentItem(comment) {
  const item = document.createElement('li');
  item.className = 'comment';

  const avatar = document.createElement('img');
  avatar.className = 'comment-avatar';
  avatar.src = comment.author?.avatarUrl ?? '';
  avatar.alt = '';

  const main = document.createElement('div');
  main.className = 'comment-main';
  const meta = document.createElement('div');
  meta.className = 'comment-meta';
  const author = document.createElement('strong');
  author.textContent = comment.author?.nickname ?? '未知用户';
  const time = document.createElement('time');
  time.className = 'comment-time';
  const attribute = toDateTimeAttribute(comment.createdAt);
  if (attribute) time.dateTime = attribute;
  time.textContent = formatRelativeTime(comment.createdAt);
  time.title = formatDateTime(comment.createdAt);
  meta.append(author, time);

  const content = document.createElement('p');
  content.className = 'comment-content';
  content.textContent = comment.content;
  main.append(meta, content);
  item.append(avatar, main);
  return item;
}

function createCommentForm(viewer, postId, root, list, empty, post) {
  const form = document.createElement('form');
  form.className = 'comment-form';
  form.noValidate = true;
  form.innerHTML = `
    <img class="comment-avatar comment-form-avatar" alt="">
    <div class="comment-editor">
      <label class="visually-hidden" for="comment-content">评论内容</label>
      <textarea id="comment-content" class="comment-textarea"
        maxlength="${POST_LIMITS.commentMaxLength}" placeholder="说点什么…"></textarea>
      <p class="form-error comment-error" role="alert"></p>
      <div class="comment-form-footer">
        <span class="comment-counter">0 / ${POST_LIMITS.commentMaxLength}</span>
        <button class="button button--primary comment-submit" type="submit">发布评论</button>
      </div>
    </div>`;
  form.querySelector('.comment-form-avatar').src = viewer.avatarUrl;

  const input = form.querySelector('#comment-content');
  const counter = form.querySelector('.comment-counter');
  const error = form.querySelector('.comment-error');
  const submit = form.querySelector('.comment-submit');
  let posting = false;

  input.addEventListener('input', () => {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
    counter.textContent = `${input.value.length} / ${POST_LIMITS.commentMaxLength}`;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (posting) return;
    const rawContent = input.value;
    error.textContent = '';
    input.removeAttribute('aria-invalid');
    if (!rawContent.trim()) {
      error.textContent = '评论内容不能为空';
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }

    posting = true;
    submit.disabled = true;
    submit.textContent = '发布中…';
    form.setAttribute('aria-busy', 'true');
    try {
      const result = await addComment(postId, rawContent);
      list.append(createCommentItem(result.comment));
      empty.hidden = true;
      post.commentCount = result.commentCount;
      for (const count of root.querySelectorAll('[data-comment-count]')) {
        count.textContent = String(result.commentCount);
      }
      input.value = '';
      counter.textContent = `0 / ${POST_LIMITS.commentMaxLength}`;
      showToast('评论已发布');
      input.focus();
    } catch (requestError) {
      error.textContent = requestError?.message || '评论发布失败，请稍后重试';
      input.setAttribute('aria-invalid', 'true');
    } finally {
      posting = false;
      submit.disabled = false;
      submit.textContent = '发布评论';
      form.removeAttribute('aria-busy');
    }
  });
  return form;
}

function createCommentControl(post, onComment) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'comment-jump-button';
  const icon = document.createElement('img');
  icon.src = iconUrl('comment');
  icon.alt = '';
  icon.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.textContent = '评论';
  const count = document.createElement('span');
  count.className = 'comment-jump-count';
  count.dataset.commentCount = '';
  count.textContent = String(post.comments.length);
  button.append(icon, label, count);
  button.addEventListener('click', onComment);
  return button;
}

function buildDetail(post, viewer) {
  const root = document.createElement('div');
  root.className = 'post-detail-body';
  root.dataset.postId = String(post.id);

  const layout = document.createElement('div');
  layout.className = 'note-detail-layout';
  const gallery = createGallery(post);
  if (gallery) {
    layout.append(gallery);
  } else {
    layout.classList.add('note-detail-layout--text');
  }

  const panel = document.createElement('article');
  panel.className = 'note-detail-panel';

  let commentInput = null;
  function focusComment() {
    if (!commentInput) {
      showToast('登录后即可评论');
      return;
    }
    commentInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
    commentInput.focus({ preventScroll: true });
  }

  const authorRow = document.createElement('header');
  authorRow.className = 'note-detail-author';
  const avatar = document.createElement('img');
  avatar.className = 'note-detail-avatar';
  avatar.src = post.author.avatarUrl;
  avatar.alt = '';
  const byline = document.createElement('div');
  byline.className = 'note-detail-byline';
  const authorName = document.createElement('strong');
  authorName.textContent = post.author.nickname;
  const metaRow = document.createElement('div');
  metaRow.className = 'note-detail-meta';
  const time = document.createElement('time');
  time.className = 'note-detail-time';
  const attribute = toDateTimeAttribute(post.createdAt);
  if (attribute) time.dateTime = attribute;
  time.textContent = formatDateTime(post.createdAt) || post.timeLabel || '';
  metaRow.append(time);
  if (post.visibility === 'private') {
    const badge = document.createElement('span');
    badge.className = 'note-detail-private';
    badge.textContent = '仅自己可见';
    metaRow.append(badge);
  }
  byline.append(authorName, metaRow);
  authorRow.append(avatar, byline);

  if (viewer && viewer.id === post.author.id) {
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-post-button';
    deleteButton.textContent = '删除动态';
    deleteButton.setAttribute('aria-label', '删除这条动态');
    deleteButton.addEventListener('click', async () => {
      if (deleteButton.dataset.pending === 'true') return;
      if (!window.confirm('确定删除这条动态吗？删除后无法恢复。')) return;
      deleteButton.dataset.pending = 'true';
      deleteButton.disabled = true;
      deleteButton.textContent = '删除中…';
      try {
        await deletePost(post.id);
        showToast('动态已删除');
        location.hash = '#/home';
      } catch (error) {
        showToast(error?.message || '删除失败，请稍后重试', { type: 'error' });
        deleteButton.textContent = '删除动态';
        deleteButton.disabled = false;
      } finally {
        delete deleteButton.dataset.pending;
      }
    });
    authorRow.append(deleteButton);
  }
  panel.append(authorRow);

  const { title, body } = splitNoteContent(post.content);
  if (title) {
    const heading = document.createElement('h2');
    heading.className = 'note-detail-title';
    heading.textContent = title;
    panel.append(heading);
  }
  if (body) {
    const text = document.createElement('p');
    text.className = 'note-detail-text';
    text.textContent = body;
    panel.append(text);
  }

  const actions = document.createElement('div');
  actions.className = 'note-detail-actions';
  actions.append(createLikeButton(post, { variant: 'detail' }), createCommentControl(post, focusComment));
  panel.append(actions);

  const commentsSection = document.createElement('section');
  commentsSection.className = 'comments note-comments';
  commentsSection.setAttribute('aria-labelledby', 'comments-title');
  const heading = document.createElement('div');
  heading.className = 'comments-heading';
  const sectionTitle = document.createElement('h2');
  sectionTitle.id = 'comments-title';
  sectionTitle.textContent = '评论';
  const total = document.createElement('span');
  total.className = 'comment-total';
  const totalCount = document.createElement('span');
  totalCount.dataset.commentCount = '';
  totalCount.textContent = String(post.comments.length);
  total.append(totalCount, ' 条');
  heading.append(sectionTitle, total);
  commentsSection.append(heading);

  const list = document.createElement('ol');
  list.className = 'comment-list';
  list.append(...post.comments.map(createCommentItem));
  const empty = document.createElement('p');
  empty.className = 'comments-empty';
  empty.textContent = '还没有评论，来说点什么吧。';
  empty.hidden = post.comments.length > 0;
  commentsSection.append(list, empty);

  if (viewer) {
    const form = createCommentForm(viewer, post.id, root, list, empty, post);
    commentInput = form.querySelector('#comment-content');
    commentsSection.append(form);
  } else {
    const prompt = document.createElement('p');
    prompt.className = 'login-required comment-login';
    prompt.append('登录后即可参与评论和点赞。');
    const login = document.createElement('a');
    login.href = '#/login';
    login.textContent = '去登录';
    prompt.append(login);
    commentsSection.append(prompt);
  }
  panel.append(commentsSection);
  layout.append(panel);
  root.append(layout);
  return root;
}

export async function postPage(params) {
  const page = document.createElement('div');
  page.className = 'subpage post-detail-page';
  page.append(createHeading());

  const postId = params.get('id');
  if (!postId) {
    page.append(createErrorState());
    return page;
  }

  const [viewer, post] = await Promise.all([getCurrentUser(), getPostDetail(postId)]);
  if (!post) {
    page.append(createErrorState());
    return page;
  }
  page.append(buildDetail(post, viewer));
  return page;
}
