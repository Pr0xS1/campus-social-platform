import { getCurrentUser } from '../../services/sessionService.js';
import {
  POST_LIMITS,
  isValidImageLink,
  publishPost,
  uploadImages,
} from '../../services/postService.js';
import { showToast } from '../../components/toast/toast.js';

function createHeading() {
  const heading = document.createElement('header');
  heading.className = 'subpage-heading';
  heading.innerHTML = `
    <a class="back-link" href="#/home" aria-label="返回首页">‹</a>
    <h1>发布动态</h1>`;
  return heading;
}

function createLoginRequired() {
  const prompt = document.createElement('p');
  prompt.className = 'login-required';
  prompt.append('登录后才能发布动态。');
  const login = document.createElement('a');
  login.href = '#/login';
  login.textContent = '去登录';
  prompt.append(login);
  return prompt;
}

function createForm(viewer) {
  const form = document.createElement('form');
  form.className = 'publish-form';
  form.noValidate = true;
  form.innerHTML = `
    <section class="compose-card compose-media" aria-labelledby="publish-image-title">
      <div class="section-title-row">
        <div>
          <h2 id="publish-image-title">添加图片</h2>
          <p class="section-subtitle">用图片记录你的校园生活</p>
        </div>
        <span id="image-count" class="image-count">0 / ${POST_LIMITS.maxImages}</span>
      </div>
      <div id="image-preview" class="image-grid" aria-label="已选择的图片">
        <label class="image-picker image-add-tile">
          <input id="publish-files" class="image-file-input" type="file"
            accept="image/jpeg,image/png,image/webp,image/gif" multiple>
          <span class="image-add-plus" aria-hidden="true">+</span>
          <span class="image-add-label">添加图片</span>
        </label>
      </div>
      <p class="form-hint image-hint">支持 JPEG、PNG、WebP、GIF，单张不超过 5 MB。</p>
      <p id="image-error" class="form-error image-error" role="alert"></p>
      <div class="image-link-box">
        <label class="visually-hidden" for="image-url">图片链接</label>
        <div class="image-link-row">
          <input id="image-url" class="text-input" type="url" inputmode="url"
            autocomplete="off" placeholder="或粘贴图片链接 http(s)://…">
          <button id="add-image-url" class="button image-url-add" type="button">添加链接</button>
        </div>
      </div>
    </section>

    <section class="compose-card compose-text" aria-labelledby="publish-text-title">
      <div class="composer-head">
        <img class="composer-avatar" alt="">
        <div class="composer-meta">
          <strong class="composer-name" id="publish-text-title"></strong>
          <span id="publish-content-help">分享校园里的新鲜事</span>
        </div>
      </div>
      <label class="visually-hidden" for="publish-content">动态正文</label>
      <textarea id="publish-content" class="composer-textarea" name="content"
        maxlength="${POST_LIMITS.contentMaxLength}"
        placeholder="写下这一刻的想法…" aria-describedby="publish-content-help"></textarea>
      <div class="compose-text-foot">
        <span id="content-counter" class="content-counter">0 / ${POST_LIMITS.contentMaxLength}</span>
      </div>
    </section>

    <fieldset class="compose-card visibility-fieldset">
      <legend>谁可以看</legend>
      <div class="visibility-options">
        <label class="visibility-option">
          <input type="radio" name="visibility" value="public" checked>
          <span><strong>公开</strong><small>所有访问 Litchi 的同学都能看到</small></span>
        </label>
        <label class="visibility-option">
          <input type="radio" name="visibility" value="private">
          <span><strong>仅自己可见</strong><small>只出现在你自己的动态里</small></span>
        </label>
      </div>
    </fieldset>

    <p id="publish-error" class="form-error publish-error" role="alert"></p>
    <div class="publish-footer">
      <button id="publish-submit" class="button publish-submit" type="submit">发布动态</button>
    </div>`;

  form.querySelector('.composer-avatar').src = viewer.avatarUrl;
  form.querySelector('.composer-name').textContent = viewer.nickname;
  return form;
}

export async function publishPage() {
  const viewer = await getCurrentUser();
  const page = document.createElement('div');
  page.className = 'subpage publish-page';
  page.append(createHeading());

  if (!viewer) {
    page.append(createLoginRequired());
    return page;
  }

  const form = createForm(viewer);
  page.append(form);

  const contentInput = form.querySelector('#publish-content');
  const contentCounter = form.querySelector('#content-counter');
  const fileInput = form.querySelector('#publish-files');
  const filePicker = form.querySelector('.image-picker');
  const urlInput = form.querySelector('#image-url');
  const addUrlButton = form.querySelector('#add-image-url');
  const imageError = form.querySelector('#image-error');
  const imagePreview = form.querySelector('#image-preview');
  const imageCount = form.querySelector('#image-count');
  const publishError = form.querySelector('#publish-error');
  const submitButton = form.querySelector('#publish-submit');
  const images = [];
  let submitting = false;

  function setImageError(message = '') {
    imageError.textContent = message;
  }

  function renderImages() {
    const atLimit = images.length >= POST_LIMITS.maxImages;
    imagePreview.replaceChildren();
    imageCount.textContent = `${images.length} / ${POST_LIMITS.maxImages}`;
    fileInput.disabled = atLimit;
    filePicker.classList.toggle('is-disabled', atLimit);

    images.forEach((image, index) => {
      const tile = document.createElement('div');
      tile.className = 'image-tile';
      const preview = document.createElement('img');
      preview.src = image.url;
      preview.alt = `第 ${index + 1} 张图片预览`;
      preview.addEventListener('error', () => {
        tile.classList.add('image-tile--broken');
        preview.alt = '图片加载失败';
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'image-remove';
      remove.setAttribute('aria-label', `移除第 ${index + 1} 张图片`);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        const [removed] = images.splice(index, 1);
        if (removed.source === 'local') URL.revokeObjectURL(removed.url);
        setImageError();
        renderImages();
      });
      tile.append(preview, remove);
      imagePreview.append(tile);
    });
    if (!atLimit) imagePreview.append(filePicker);
    updateUrlButton();
  }

  function updateUrlButton() {
    addUrlButton.disabled = urlInput.value.trim() === '' || images.length >= POST_LIMITS.maxImages;
  }

  function updateCounter() {
    contentCounter.textContent = `${contentInput.value.length} / ${POST_LIMITS.contentMaxLength}`;
    contentCounter.classList.toggle('is-near-limit', contentInput.value.length >= POST_LIMITS.contentMaxLength);
  }

  contentInput.addEventListener('input', () => {
    publishError.textContent = '';
    updateCounter();
  });
  urlInput.addEventListener('input', () => {
    setImageError();
    updateUrlButton();
  });

  fileInput.addEventListener('change', async () => {
    setImageError();
    const files = Array.from(fileInput.files ?? []);
    if (!files.length) return;
    const available = POST_LIMITS.maxImages - images.length;
    if (files.length > available) {
      setImageError(`最多添加 ${POST_LIMITS.maxImages} 张图片，目前还可添加 ${available} 张`);
      fileInput.value = '';
      return;
    }
    try {
      const urls = await uploadImages(files);
      files.forEach((file, index) => images.push({ url: urls[index], source: 'local', name: file.name }));
      renderImages();
    } catch (error) {
      setImageError(error?.message || '图片选择失败，请重新选择');
    } finally {
      fileInput.value = '';
    }
  });

  function addImageFromUrl() {
    setImageError();
    const value = urlInput.value.trim();
    if (!value) {
      setImageError('请先输入图片链接');
      urlInput.focus();
      return;
    }
    if (!isValidImageLink(value)) {
      setImageError('图片链接只接受有效的 http 或 https 地址');
      urlInput.focus();
      return;
    }
    if (images.length >= POST_LIMITS.maxImages) {
      setImageError(`最多添加 ${POST_LIMITS.maxImages} 张图片`);
      return;
    }
    if (images.some((image) => image.url === value)) {
      setImageError('这张图片已经在待发布列表中了');
      return;
    }
    images.push({ url: value, source: 'link' });
    urlInput.value = '';
    renderImages();
    urlInput.focus();
  }

  addUrlButton.addEventListener('click', addImageFromUrl);
  urlInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addImageFromUrl();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    publishError.textContent = '';
    const visibility = form.elements.visibility.value;
    submitting = true;
    submitButton.disabled = true;
    submitButton.textContent = '发布中…';
    form.setAttribute('aria-busy', 'true');
    try {
      const created = await publishPost({
        content: contentInput.value,
        imageUrls: images.map((image) => image.url),
        visibility,
      });
      showToast('动态已发布');
      location.hash = '#/post?id=' + encodeURIComponent(created.id);
    } catch (error) {
      publishError.textContent = error?.message || '发布失败，请稍后重试';
      if (!contentInput.value.trim() && images.length === 0) contentInput.focus();
    } finally {
      submitting = false;
      submitButton.disabled = false;
      submitButton.textContent = '发布动态';
      form.removeAttribute('aria-busy');
    }
  });

  renderImages();
  updateCounter();
  return page;
}
