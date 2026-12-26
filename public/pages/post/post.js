import { createPostCard } from '../../components/post-card/post-card.js';
import { showToast } from '../../components/toast/toast.js';
import { getCurrentUser } from '../../services/sessionService.js';
import {
  POST_LIMITS,
  addComment,
  deletePost,
  getPostDetail,
} from '../../services/postService.js';
import { formatDateTime, formatRelativeTime, toDateTimeAttribute } from '../../utils/time.js';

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

function createCommentForm(viewer, postId, page, list, empty, post) {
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
      for (const count of page.querySelectorAll('[data-comment-count]')) {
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

function buildDetail(post, viewer) {
  const root = document.createElement('div');
  root.className = 'post-detail-body';
  let commentInput = null;

  const card = createPostCard(post, {
    detailed: true,
    onCommentRequest: () => {
      if (!commentInput) return;
      commentInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
      commentInput.focus({ preventScroll: true });
    },
  });
  root.append(card);

  if (viewer && viewer.id === post.author.id) {
    const ownerActions = document.createElement('div');
    ownerActions.className = 'owner-actions';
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
    ownerActions.append(deleteButton);
    root.append(ownerActions);
  }

  const commentsSection = document.createElement('section');
  commentsSection.className = 'comments';
  commentsSection.setAttribute('aria-labelledby', 'comments-title');
  const heading = document.createElement('div');
  heading.className = 'comments-heading';
  const title = document.createElement('h2');
  title.id = 'comments-title';
  title.textContent = '评论';
  const total = document.createElement('span');
  total.className = 'comment-total';
  const totalCount = document.createElement('span');
  totalCount.dataset.commentCount = '';
  totalCount.textContent = String(post.comments.length);
  total.append(totalCount, ' 条');
  heading.append(title, total);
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
  root.append(commentsSection);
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
