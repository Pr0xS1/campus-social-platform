import { mediaUrl } from '../../components/media/viewer.js';
import { bind, feedback } from '../../services/preferenceService.js';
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
    <a class="back-link" href="#/home" data-i18n-attr="aria-label:backHome">‹</a>
    <h1 data-i18n="createPost"></h1>`;
  return heading;
}

function createLoginRequired() {
  const prompt = document.createElement('p');
  prompt.className = 'login-required';
  const hint = document.createElement('span');
  bind(hint, 'loginPost');
  prompt.append(hint);
  const login = document.createElement('a');
  login.href = '#/login';
  bind(login, 'goLogin');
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
          <h2 id="publish-image-title" data-i18n="addImages"></h2>
          <p class="section-subtitle" data-i18n="imageSubtitle"></p>
        </div>
        <span id="image-count" class="image-count">0 / ${POST_LIMITS.maxImages}</span>
      </div>
      <div id="image-preview" class="image-grid" data-i18n-attr="aria-label:selectedImages">
        <label class="image-picker image-add-tile">
          <input id="publish-files" class="image-file-input" type="file"
            accept="image/jpeg,image/png,image/webp,image/gif" multiple>
          <span class="image-add-plus" aria-hidden="true">+</span>
          <span class="image-add-label" data-i18n="addImages"></span>
        </label>
      </div>
      <p class="form-hint image-hint" data-i18n="imageHint"></p>
      <p id="image-error" class="form-error image-error" role="alert"></p>
      <div class="image-link-box">
        <label class="visually-hidden" for="image-url" data-i18n="imageLink"></label>
        <div class="image-link-row">
          <input id="image-url" class="text-input" type="url" inputmode="url"
            autocomplete="off" data-i18n-attr="placeholder:linkHint">
          <button id="add-image-url" class="button image-url-add" type="button" disabled data-i18n="addLink"></button>
        </div>
      </div>
    </section>

    <section class="compose-card compose-text" aria-labelledby="publish-text-title">
      <div class="composer-head">
        <img class="composer-avatar" alt="">
        <div class="composer-meta">
          <strong class="composer-name" id="publish-text-title"></strong>
          <span id="publish-content-help" data-i18n="shareCampus"></span>
        </div>
      </div>
      <label class="visually-hidden" for="publish-content" data-i18n="content"></label>
      <textarea id="publish-content" class="composer-textarea" name="content"
        maxlength="${POST_LIMITS.contentMaxLength}"
        data-i18n-attr="placeholder:thoughts" aria-describedby="publish-content-help"></textarea>
      <div class="compose-text-foot">
        <span id="content-counter" class="content-counter">0 / ${POST_LIMITS.contentMaxLength}</span>
      </div>
    </section>

    <fieldset class="compose-card visibility-fieldset">
      <legend data-i18n="visibility"></legend>
      <div class="visibility-options">
        <label class="visibility-option">
          <input type="radio" name="visibility" value="public" checked>
          <span><strong data-i18n="public"></strong><small data-i18n="publicHint"></small></span>
        </label>
        <label class="visibility-option">
          <input type="radio" name="visibility" value="private">
          <span><strong data-i18n="private"></strong><small data-i18n="privateHint"></small></span>
        </label>
      </div>
    </fieldset>

    <p id="publish-error" class="form-error publish-error" role="alert"></p>
    <div class="publish-footer">
      <button id="publish-submit" class="button publish-submit" type="submit"></button>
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
  bind(submitButton, 'publishSubmit');
  const images = [];
  let submitting = false;

  function setImageError(message = '') {
    feedback(imageError, message);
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
      preview.src = mediaUrl(image.url, 'thumb');
      bind(preview, 'preview', { n: index + 1 }, 'alt');
      preview.addEventListener('error', () => {
        tile.classList.add('image-tile--broken');
        bind(preview, 'loadFailed', {}, 'alt');
        bind(tile, 'previewFailed', {}, 'data-error');
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'image-remove';
      bind(remove, 'remove', { n: index + 1 }, 'aria-label');
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        images.splice(index, 1);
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
    feedback(publishError);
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
      files.forEach((file, index) => images.push({ url: urls[index], name: file.name }));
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
    images.push({ url: value });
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
    feedback(publishError);
    const visibility = form.elements.visibility.value;
    submitting = true;
    submitButton.disabled = true;
    bind(submitButton, 'sending');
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
      feedback(publishError, error?.message || '发布失败，请稍后重试');
      if (!contentInput.value.trim() && images.length === 0) contentInput.focus();
    } finally {
      submitting = false;
      submitButton.disabled = false;
      bind(submitButton, 'publishSubmit');
      form.removeAttribute('aria-busy');
    }
  });

  renderImages();
  updateCounter();
  return page;
}
