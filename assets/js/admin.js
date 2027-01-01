    let siteSettings = window.SiteSettings.readLegacySettings();
    let categories = siteSettings.categories;
    let cropImages = [];
    let activeCropIndex = 0;
    let previewImageIndex = 0;
    let cropDrag = null;
    let savedImages = [];
    let logoToUpload = null;
    let heroToUpload = null;
    let heroBackgroundToClear = false;
    let heroPreviewBackgroundUrl = null;
    let taglineDirty = false;
    let heroSettingsDirty = false;
    let productsCache = [];
    let activeAdminUserId = null;
    let adminRealtimeChannel = null;
    let adminRefreshTimer = null;
    let adminDataRequest = 0;

    function showAdminLoginMessage(message, isError = true) {
      const element = document.getElementById('admin-login-message');
      element.className = `text-sm ${isError ? 'text-red-600' : 'text-emerald-600'}`;
      element.textContent = message;
    }

    async function applyAdminSession(session) {
      const login = document.getElementById('admin-login');
      const app = document.getElementById('admin-app');
      const logoutButton = document.getElementById('admin-logout');
      const user = session && session.user;
      const isAdmin = user && user.app_metadata && user.app_metadata.role === 'admin';
      if (!isAdmin) {
        stopAdminRealtime();
        app.classList.add('hidden');
        login.classList.remove('hidden');
        logoutButton.classList.add('hidden');
        if (user) showAdminLoginMessage('Tài khoản này chưa được cấp quyền quản trị.');
        else if (activeAdminUserId) showAdminLoginMessage('Đã đăng xuất.', false);
        activeAdminUserId = null;
        return false;
      }

      login.classList.add('hidden');
      app.classList.remove('hidden');
      logoutButton.classList.remove('hidden');
      if (activeAdminUserId !== user.id) {
        activeAdminUserId = user.id;
        renderCategories();
        startAdminRealtime(user.id);
        loadSettings().then(() => loadAdminData());
      }
      return true;
    }

    async function initializeAdminAuth() {
      window.db.auth.onAuthStateChange((_event, session) => {
        setTimeout(() => { applyAdminSession(session); }, 0);
      });
      const { data, error } = await window.db.auth.getSession();
      if (error) {
        showAdminLoginMessage(`Không thể kiểm tra phiên đăng nhập: ${error.message}`);
        return;
      }
      applyAdminSession(data.session);
    }

    function escapeHtml(value) {
      return String(value || '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[c]));
    }

    function getProductImages(imageValue) {
      try {
        const parsed = JSON.parse(imageValue);
        if (Array.isArray(parsed)) {
          const images = parsed.map(item => typeof item === 'string' ? { url: item, ratio: '4/3' } : item)
            .filter(item => item && typeof item.url === 'string')
            .map(item => ({ url: item.url, ratio: item.ratio || '4/3' }));
          if (images.length) return images;
        }
      } catch {}
      return imageValue ? [{ url: imageValue, ratio: '4/3' }] : [];
    }

    function renderSavedImages() {
      const panel = document.getElementById('saved-images-panel');
      const list = document.getElementById('saved-images-list');
      panel.hidden = savedImages.length === 0;
      list.innerHTML = savedImages.map((image, index) => {
        const replacing = cropImages.some(item => item.targetKey === image.key);
        return `
          <div class="border border-slate-200 rounded-xl overflow-hidden">
            <img src="${escapeHtml(image.url)}" alt="Ảnh ${index + 1}" class="w-full aspect-[4/3] object-cover bg-slate-100" />
            <div class="p-2">
              <p class="text-xs text-slate-500 mb-2">Ảnh ${index + 1} · ${escapeHtml(image.ratio.replace('/', ':'))}${replacing ? ' · Đang thay' : ''}</p>
              <div class="grid grid-cols-3 gap-1">
                <button type="button" onclick="moveSavedImage(${index}, -1)" ${index === 0 ? 'disabled' : ''} aria-label="Chuyển ảnh lên trước" class="min-h-10 rounded border text-sm disabled:opacity-40">↑</button>
                <button type="button" onclick="moveSavedImage(${index}, 1)" ${index === savedImages.length - 1 ? 'disabled' : ''} aria-label="Chuyển ảnh xuống sau" class="min-h-10 rounded border text-sm disabled:opacity-40">↓</button>
                <button type="button" onclick="removeSavedImage(${index})" aria-label="Xóa ảnh" class="min-h-10 rounded border border-red-200 text-red-600 text-xs">Xóa</button>
                <button type="button" onclick="document.getElementById('replace-image-${index}').click()" class="col-span-3 min-h-10 rounded border border-blue-200 text-blue-700 text-xs font-medium">Thay ảnh này</button>
              </div>
              <input id="replace-image-${index}" type="file" accept="image/*" class="hidden" onchange="replaceSavedImage(${index}, this.files[0]); this.value=''" />
            </div>
          </div>`;
      }).join('');
      renderProductPreview();
    }

    function getProductPreviewImages() {
      const images = savedImages.map(image => ({
        ...image,
        crop: cropImages.find(item => item.targetKey === image.key) || null
      }));
      cropImages.filter(item => !item.targetKey).forEach(item => {
        images.push({ ratio: item.ratio, crop: item });
      });
      return images;
    }

    function renderProductPreview() {
      const preview = document.getElementById('product-preview');
      if (!preview) return;
      const images = getProductPreviewImages();
      previewImageIndex = images.length ? Math.min(previewImageIndex, images.length - 1) : 0;
      const image = images[previewImageIndex];
      let imageUrl = image && image.url;
      if (image && image.crop) {
        const canvas = document.createElement('canvas');
        drawImageCrop(canvas, image.crop);
        imageUrl = canvas.toDataURL('image/jpeg', 0.88);
      }
      const name = document.getElementById('p-name').value.trim() || 'Tên mẫu rèm';
      const category = document.getElementById('p-cat').value || 'Danh mục';
      const description = document.getElementById('p-desc').value.trim()
        || 'Liên hệ Rèm Cửa Việt Mỹ để xem mẫu vải thực tế và nhận tư vấn chi tiết.';
      const price = document.getElementById('p-price').value.trim() || 'Liên hệ báo giá';
      const galleryControls = images.length > 1
        ? `<button type="button" data-preview-direction="-1" aria-label="Ảnh trước" class="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 w-9 h-9 text-slate-800 shadow">‹</button>
           <span class="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">${previewImageIndex + 1} / ${images.length}</span>
           <button type="button" data-preview-direction="1" aria-label="Ảnh tiếp theo" class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 w-9 h-9 text-slate-800 shadow">›</button>`
        : '';
      preview.innerHTML = `
        <div class="product-card bg-white rounded-2xl overflow-hidden border border-orange-100 shadow-sm hover:border-orange-200 hover:shadow-xl transition duration-300 flex flex-col">
          <div class="bg-slate-100 overflow-hidden relative" style="aspect-ratio:${escapeHtml(image && image.ratio || '4/3')}">
            ${imageUrl
              ? `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(name)}" class="w-full h-full object-cover" />`
              : '<div class="w-full h-full flex items-center justify-center text-slate-400">Chưa có hình ảnh</div>'}
            ${galleryControls}
            <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[#8F3A08] text-xs font-semibold shadow-sm">${escapeHtml(category)}</span>
          </div>
          <div class="p-5 flex flex-col flex-1">
            <h3 class="text-lg font-bold text-[#3B2A20] mb-1">${escapeHtml(name)}</h3>
            <p class="text-sm text-slate-600 mb-4 flex-1">${escapeHtml(description)}</p>
            <div class="pt-3 border-t border-slate-100">
              <p class="text-[#C4510C] font-semibold text-sm mb-3">${escapeHtml(price)}</p>
              <div class="grid grid-cols-2 gap-2">
                <span class="product-contact-link min-h-11 px-2 sm:px-3 py-2 rounded-xl bg-[#C4510C] text-white text-center text-xs sm:text-sm font-semibold inline-flex items-center justify-center">Liên hệ Zalo</span>
                <span class="product-contact-link min-h-11 px-2 sm:px-3 py-2 rounded-xl border border-[#C4510C] bg-white text-[#A64000] text-center text-xs sm:text-sm font-semibold inline-flex items-center justify-center">Facebook</span>
              </div>
            </div>
          </div>
        </div>`;
      preview.querySelectorAll('[data-preview-direction]').forEach(button => {
        button.addEventListener('click', () => {
          previewImageIndex = (previewImageIndex + Number(button.dataset.previewDirection) + images.length) % images.length;
          renderProductPreview();
        });
      });
    }

    function moveSavedImage(index, direction) {
      const destination = index + direction;
      if (destination < 0 || destination >= savedImages.length) return;
      [savedImages[index], savedImages[destination]] = [savedImages[destination], savedImages[index]];
      renderSavedImages();
    }

    function removeSavedImage(index) {
      const removed = savedImages[index];
      savedImages.splice(index, 1);
      const active = cropImages[activeCropIndex];
      cropImages = cropImages.filter(item => {
        if (item.targetKey !== removed.key) return true;
        URL.revokeObjectURL(item.objectUrl);
        return false;
      });
      activeCropIndex = active ? Math.max(0, cropImages.indexOf(active)) : 0;
      if (cropImages.length) selectCropImage(activeCropIndex);
      else document.getElementById('crop-panel').hidden = true;
      renderSavedImages();
    }

    async function replaceSavedImage(index, file) {
      if (!file || !savedImages[index]) return;
      const targetKey = savedImages[index].key;
      cropImages = cropImages.filter(item => {
        if (item.targetKey !== targetKey) return true;
        URL.revokeObjectURL(item.objectUrl);
        return false;
      });
      activeCropIndex = cropImages.length ? Math.min(activeCropIndex, cropImages.length - 1) : 0;
      await addCropFiles([file], targetKey);
    }

    function resetProductForm() {
      document.getElementById('add-form').reset();
      document.getElementById('editing-product-id').value = '';
      document.getElementById('product-form-title').textContent = 'Thêm hoặc chỉnh sửa mẫu rèm';
      document.getElementById('submit-btn').textContent = 'Lưu mẫu rèm';
      document.getElementById('cancel-edit').classList.add('hidden');
      document.getElementById('form-msg').textContent = '';
      document.getElementById('p-cat').value = categories[0] || '';
      updateCategorySelection();
      closeCategoryMenu();
      cropImages.forEach(item => URL.revokeObjectURL(item.objectUrl));
      cropImages = [];
      activeCropIndex = 0;
      savedImages = [];
      previewImageIndex = 0;
      document.getElementById('crop-panel').hidden = true;
      renderSavedImages();
    }

    function editProduct(id) {
      const product = productsCache.find(item => String(item.id) === String(id));
      if (!product) return;
      resetProductForm();
      document.getElementById('editing-product-id').value = product.id;
      document.getElementById('p-name').value = product.name || '';
      document.getElementById('p-cat').value = categories.includes(product.category) ? product.category : (categories[0] || '');
      updateCategorySelection();
      document.getElementById('p-price').value = product.price || '';
      document.getElementById('p-desc').value = product.description || '';
      savedImages = getProductImages(product.image_url).map((image, index) => ({
        ...image,
        key: `product-${product.id}-image-${index}`
      }));
      document.getElementById('product-form-title').textContent = `Chỉnh sửa mẫu: ${product.name}`;
      document.getElementById('submit-btn').textContent = 'Lưu thay đổi';
      document.getElementById('cancel-edit').classList.remove('hidden');
      renderSavedImages();
      document.getElementById('add-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function applySharedSettings(settings) {
      siteSettings = window.SiteSettings.normalize(settings);
      categories = siteSettings.categories;
      const logoPreview = document.getElementById('logo-preview');
      const logoFallback = document.getElementById('logo-fallback');
      if (siteSettings.logo_url) {
        logoPreview.src = siteSettings.logo_url;
        logoPreview.classList.remove('hidden');
        logoFallback.classList.add('hidden');
      } else {
        logoPreview.src = 'assets/favicon.png';
        logoPreview.classList.remove('hidden');
        logoFallback.classList.add('hidden');
      }
      if (!taglineDirty) {
        document.getElementById('brand-tagline-input').value = siteSettings.brand_tagline;
      }
      if (!heroSettingsDirty) populateHeroSettingsForm();
      const radio = document.querySelector(`input[name="display-mode"][value="${siteSettings.display_mode}"]`);
      if (radio) radio.checked = true;
      updateDisplayModeCards();
      renderCategories();
    }

    function populateHeroSettingsForm() {
      document.getElementById('hero-background-file').value = '';
      document.getElementById('hero-background-opacity').value = siteSettings.hero_background_opacity;
      document.getElementById('hero-badge-input').value = siteSettings.hero_badge;
      document.getElementById('hero-title-main-input').value = siteSettings.hero_title_main;
      document.getElementById('hero-title-highlight-input').value = siteSettings.hero_title_highlight;
      document.getElementById('hero-description-input').value = siteSettings.hero_description;
      document.getElementById('hero-primary-text-input').value = siteSettings.hero_primary_text;
      document.getElementById('hero-primary-link-input').value = siteSettings.hero_primary_link;
      document.getElementById('hero-secondary-text-input').value = siteSettings.hero_secondary_text;
      document.getElementById('hero-secondary-link-input').value = siteSettings.hero_secondary_link;
      heroBackgroundToClear = siteSettings.hero_background_url === null;
      heroPreviewBackgroundUrl = siteSettings.hero_background_url;
      updateHeroPreview();
    }

    function updateHeroPreview() {
      const settings = {
        badge: document.getElementById('hero-badge-input').value,
        titleMain: document.getElementById('hero-title-main-input').value,
        titleHighlight: document.getElementById('hero-title-highlight-input').value,
        description: document.getElementById('hero-description-input').value,
        opacity: document.getElementById('hero-background-opacity').value,
      };
      const image = document.getElementById('hero-preview-image');
      if (heroPreviewBackgroundUrl) {
        image.src = heroPreviewBackgroundUrl;
        image.classList.remove('hidden');
      } else {
        image.removeAttribute('src');
        image.classList.add('hidden');
      }
      image.style.opacity = String(Number(settings.opacity) / 100);
      document.getElementById('hero-background-opacity-value').textContent = `${settings.opacity}%`;
      document.getElementById('hero-preview-badge').textContent = settings.badge;
      document.getElementById('hero-preview-title-main').textContent = settings.titleMain;
      document.getElementById('hero-preview-title-highlight').textContent = settings.titleHighlight;
      document.getElementById('hero-preview-description').textContent = settings.description;
    }

    function showSettingsMessage(message, isError = false) {
      const element = document.getElementById('display-msg');
      element.className = `text-sm ${isError ? 'text-red-600' : 'text-emerald-600'}`;
      element.textContent = message;
    }

    function showBrandTaglineMessage(message, isError = false) {
      const element = document.getElementById('brand-tagline-msg');
      element.className = `text-sm mt-2 ${isError ? 'text-red-600' : 'text-emerald-600'}`;
      element.textContent = message;
    }

    function showHeroSettingsMessage(message, isError = false) {
      const element = document.getElementById('hero-settings-msg');
      element.className = `text-sm ${isError ? 'text-red-600' : 'text-emerald-600'}`;
      element.textContent = message;
    }

    async function saveBrandTagline() {
      const brandTagline = document.getElementById('brand-tagline-input').value.trim();
      const error = await saveSiteSettings({ ...siteSettings, brand_tagline: brandTagline });
      if (error) {
        showBrandTaglineMessage(`Không thể lưu dòng chữ dưới logo: ${error.message}`, true);
        return;
      }
      taglineDirty = false;
      document.getElementById('brand-tagline-input').value = siteSettings.brand_tagline;
      showBrandTaglineMessage('Đã lưu dòng chữ dưới logo.');
    }

    async function saveHeroSettings(event) {
      event.preventDefault();
      const primaryLink = document.getElementById('hero-primary-link-input').value.trim();
      const secondaryLink = document.getElementById('hero-secondary-link-input').value.trim();
      const safeLinkPattern = /^(https?:\/\/|tel:|mailto:|#)[^\s]*$/i;
      if (!safeLinkPattern.test(primaryLink) || !safeLinkPattern.test(secondaryLink)) {
        showHeroSettingsMessage('Liên kết chỉ được dùng https://, tel:, mailto: hoặc liên kết trong trang bắt đầu bằng #.', true);
        return;
      }

      let backgroundUrl = heroBackgroundToClear ? null : siteSettings.hero_background_url;
      if (heroToUpload) {
        if (!heroToUpload.type.startsWith('image/')) {
          showHeroSettingsMessage('Tệp nền phải là hình ảnh.', true);
          return;
        }
        const extension = (heroToUpload.name.split('.').pop() || 'img').replace(/[^a-z0-9]/gi, '').toLowerCase();
        const fileName = `hero-${Date.now()}.${extension || 'img'}`;
        const { error: uploadError } = await window.db.storage
          .from('curtains')
          .upload(fileName, heroToUpload, { contentType: heroToUpload.type, upsert: true });
        if (uploadError) {
          showHeroSettingsMessage(`Không thể tải ảnh nền lên: ${uploadError.message}`, true);
          return;
        }
        backgroundUrl = window.db.storage.from('curtains').getPublicUrl(fileName).data.publicUrl;
      }

      const nextSettings = {
        ...siteSettings,
        hero_background_url: backgroundUrl,
        hero_background_opacity: Number(document.getElementById('hero-background-opacity').value),
        hero_badge: document.getElementById('hero-badge-input').value.trim(),
        hero_title_main: document.getElementById('hero-title-main-input').value.trim(),
        hero_title_highlight: document.getElementById('hero-title-highlight-input').value.trim(),
        hero_description: document.getElementById('hero-description-input').value.trim(),
        hero_primary_text: document.getElementById('hero-primary-text-input').value.trim(),
        hero_primary_link: primaryLink,
        hero_secondary_text: document.getElementById('hero-secondary-text-input').value.trim(),
        hero_secondary_link: secondaryLink,
      };
      const error = await saveSiteSettings(nextSettings);
      if (error) {
        showHeroSettingsMessage(`Không thể lưu nội dung trang đầu: ${error.message}`, true);
        return;
      }

      if (heroPreviewBackgroundUrl && heroPreviewBackgroundUrl.startsWith('blob:')) {
        URL.revokeObjectURL(heroPreviewBackgroundUrl);
      }
      heroSettingsDirty = false;
      heroToUpload = null;
      heroBackgroundToClear = false;
      document.getElementById('hero-background-file').value = '';
      heroPreviewBackgroundUrl = siteSettings.hero_background_url;
      populateHeroSettingsForm();
      showHeroSettingsMessage('Đã lưu nội dung trang đầu và đồng bộ lên website.');
    }

    function showCategoryMessage(message, isError = false) {
      const element = document.getElementById('category-msg');
      element.className = `text-sm mt-2 ${isError ? 'text-red-600' : 'text-emerald-600'}`;
      element.textContent = message;
    }

    async function loadSettings() {
      const { data, error } = await window.db
        .from('site_settings')
        .select('settings, initialized')
        .eq('id', 'main')
        .single();
      if (error) {
        applySharedSettings(window.SiteSettings.readLegacySettings());
        showSettingsMessage(`Không tải được cài đặt dùng chung: ${error.message}`, true);
        return;
      }

      let record = data;
      if (!record.initialized) {
        const legacySettings = window.SiteSettings.readLegacySettings();
        const { data: initializedRecord, error: initializeError } = await window.db
          .from('site_settings')
          .update({ settings: legacySettings, initialized: true })
          .eq('id', 'main')
          .eq('initialized', false)
          .select('settings, initialized')
          .maybeSingle();
        if (initializeError) {
          applySharedSettings(record.settings);
          showSettingsMessage(`Không thể chuyển cài đặt hiện có sang dùng chung: ${initializeError.message}`, true);
          return;
        }
        if (initializedRecord) {
          record = initializedRecord;
        } else {
          const { data: latestRecord, error: latestError } = await window.db
            .from('site_settings')
            .select('settings, initialized')
            .eq('id', 'main')
            .single();
          if (latestError) {
            applySharedSettings(record.settings);
            showSettingsMessage(`Không thể tải cài đặt mới nhất: ${latestError.message}`, true);
            return;
          }
          record = latestRecord;
        }
      }

      applySharedSettings(record.settings);
    }

    async function saveSiteSettings(settings) {
      const normalized = window.SiteSettings.normalize(settings);
      const { error } = await window.db
        .from('site_settings')
        .update({ settings: normalized, initialized: true })
        .eq('id', 'main');
      if (error) return error;
      applySharedSettings(normalized);
      return null;
    }

    function renderCategories() {
      const categoryInput = document.getElementById('p-cat');
      if (!categories.includes(categoryInput.value)) categoryInput.value = categories[0] || '';
      const selectedCategory = categoryInput.value;
      document.getElementById('p-cat-options').innerHTML = categories.map(c => `
        <button type="button" role="option" aria-selected="${selectedCategory === c}" data-category-option="${escapeHtml(c)}" tabindex="-1" class="category-select-option">
          <span>${escapeHtml(c)}</span>
          <span aria-hidden="true">${selectedCategory === c ? '✓' : ''}</span>
        </button>
      `).join('');
      updateCategorySelection();
      document.getElementById('category-manager').innerHTML = categories.map(c => {
        const hidden = siteSettings.hidden_categories.includes(c);
        return `
          <div class="inline-flex items-center gap-2 px-3 py-2 rounded-xl border ${hidden ? 'border-slate-300 bg-slate-50 text-slate-500' : 'border-orange-200 bg-orange-50 text-slate-800'} text-sm">
            <span class="max-w-40 break-words">${escapeHtml(c)}</span>
            <span class="text-xs ${hidden ? 'text-slate-500' : 'text-orange-700'}">${hidden ? 'Đang ẩn' : 'Đang hiện'}</span>
            <button type="button" data-category="${escapeHtml(c)}" onclick="toggleCategoryVisibility(this.dataset.category)" class="min-h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold hover:border-orange-400">${hidden ? 'Hiện' : 'Ẩn'}</button>
            <button type="button" data-category="${escapeHtml(c)}" onclick="removeCategory(this.dataset.category)" aria-label="Xóa danh mục ${escapeHtml(c)}" class="min-h-9 px-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50">Xóa</button>
          </div>`;
      }).join('');
    }

    function updateCategorySelection() {
      const selectedCategory = document.getElementById('p-cat').value;
      document.getElementById('p-cat-value').textContent = selectedCategory || 'Chọn danh mục';
      document.querySelectorAll('[data-category-option]').forEach(option => {
        const selected = option.dataset.categoryOption === selectedCategory;
        option.setAttribute('aria-selected', String(selected));
        option.lastElementChild.textContent = selected ? '✓' : '';
      });
      renderProductPreview();
    }

    function closeCategoryMenu(restoreFocus = false) {
      const control = document.getElementById('p-cat-control');
      const toggle = document.getElementById('p-cat-toggle');
      const menu = document.getElementById('p-cat-options');
      control.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      menu.classList.add('hidden');
      menu.classList.remove('opens-above');
      menu.style.maxHeight = '';
      if (restoreFocus) toggle.focus();
    }

    function openCategoryMenu() {
      const control = document.getElementById('p-cat-control');
      const toggle = document.getElementById('p-cat-toggle');
      const menu = document.getElementById('p-cat-options');
      menu.classList.remove('hidden');
      control.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
      const toggleBounds = toggle.getBoundingClientRect();
      const menuHeight = menu.getBoundingClientRect().height;
      const spaceBelow = window.innerHeight - toggleBounds.bottom - 8;
      const spaceAbove = toggleBounds.top - 8;
      const openAbove = spaceBelow < menuHeight && spaceAbove > spaceBelow;
      const availableSpace = openAbove ? spaceAbove : spaceBelow;
      menu.style.maxHeight = `${Math.max(1, Math.min(256, availableSpace - 2))}px`;
      menu.classList.toggle('opens-above', openAbove);
    }

    function focusCategoryOption(index) {
      const options = Array.from(document.querySelectorAll('[data-category-option]'));
      if (!options.length) return;
      options[(index + options.length) % options.length].focus();
    }

    const categoryControl = document.getElementById('p-cat-control');
    categoryControl.addEventListener('click', (event) => {
      const option = event.target.closest('[data-category-option]');
      if (option) {
        document.getElementById('p-cat').value = option.dataset.categoryOption;
        updateCategorySelection();
        closeCategoryMenu(true);
        return;
      }

      if (event.target.closest('#p-cat-toggle')) {
        if (categoryControl.classList.contains('is-open')) closeCategoryMenu();
        else openCategoryMenu();
      }
    });

    categoryControl.addEventListener('keydown', (event) => {
      const toggle = event.target.closest('#p-cat-toggle');
      const option = event.target.closest('[data-category-option]');
      const options = Array.from(categoryControl.querySelectorAll('[data-category-option]'));
      const selectedIndex = options.findIndex(item => item.dataset.categoryOption === document.getElementById('p-cat').value);

      if (toggle && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        if (!categoryControl.classList.contains('is-open')) openCategoryMenu();
        const activeIndex = options.indexOf(document.activeElement);
        const nextIndex = activeIndex < 0
          ? selectedIndex + (event.key === 'ArrowDown' ? 0 : -1)
          : activeIndex + (event.key === 'ArrowDown' ? 1 : -1);
        focusCategoryOption(nextIndex);
      } else if (option && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End')) {
        event.preventDefault();
        const currentIndex = options.indexOf(option);
        const nextIndex = event.key === 'Home' ? 0
          : event.key === 'End' ? options.length - 1
            : currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
        focusCategoryOption(nextIndex);
      } else if (event.key === 'Escape' && categoryControl.classList.contains('is-open')) {
        event.preventDefault();
        closeCategoryMenu(true);
      }
    });

    categoryControl.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!categoryControl.contains(document.activeElement)) closeCategoryMenu();
      }, 0);
    });

    async function addCategory() {
      const input = document.getElementById('new-category');
      const name = input.value.trim();
      if (!name) return;
      if (!categories.includes(name)) {
        const error = await saveSiteSettings({ ...siteSettings, categories: [...categories, name] });
        if (error) {
          showCategoryMessage(`Không thể lưu danh mục: ${error.message}`, true);
          return;
        }
      }
      input.value = '';
      renderCategories();
      showCategoryMessage('Danh mục đã được đồng bộ.');
    }

    async function removeCategory(name) {
      if (categories.length <= 1) {
        showCategoryMessage('Cần giữ lại ít nhất một danh mục.', true);
        return;
      }
      const productsInCategory = productsCache.filter(product => product.category === name);
      if (productsInCategory.length) {
        showCategoryMessage(`Không thể xóa vì còn ${productsInCategory.length} mẫu trong danh mục này. Hãy chuyển các mẫu sang danh mục khác hoặc ẩn danh mục.`, true);
        return;
      }
      if (!confirm(`Xóa danh mục "${name}"?`)) return;
      const error = await saveSiteSettings({
        ...siteSettings,
        categories: categories.filter(c => c !== name),
        hidden_categories: siteSettings.hidden_categories.filter(category => category !== name)
      });
      if (error) {
        showCategoryMessage(`Không thể xóa danh mục: ${error.message}`, true);
        return;
      }
      renderCategories();
      showCategoryMessage('Danh mục đã được đồng bộ.');
    }

    async function toggleCategoryVisibility(name) {
      const hiddenCategories = siteSettings.hidden_categories.includes(name)
        ? siteSettings.hidden_categories.filter(category => category !== name)
        : [...siteSettings.hidden_categories, name];
      const error = await saveSiteSettings({ ...siteSettings, hidden_categories: hiddenCategories });
      if (error) {
        showCategoryMessage(`Không thể cập nhật danh mục: ${error.message}`, true);
        return;
      }
      showCategoryMessage(`Danh mục "${name}" hiện đang ${hiddenCategories.includes(name) ? 'ẩn' : 'hiện'} trên trang khách.`);
    }

    document.getElementById('brand-tagline-input').addEventListener('input', () => {
      taglineDirty = true;
    });
    document.getElementById('save-brand-tagline').addEventListener('click', saveBrandTagline);

    document.getElementById('hero-settings-form').addEventListener('submit', saveHeroSettings);
    document.getElementById('hero-settings-form').querySelectorAll('input:not([type="file"]), textarea').forEach((input) => {
      input.addEventListener('input', () => {
        heroSettingsDirty = true;
        updateHeroPreview();
      });
    });
    document.getElementById('hero-background-file').addEventListener('change', (event) => {
      const file = event.target.files[0];
      if (!file) return;
      if (heroPreviewBackgroundUrl && heroPreviewBackgroundUrl.startsWith('blob:')) {
        URL.revokeObjectURL(heroPreviewBackgroundUrl);
      }
      heroToUpload = file;
      heroBackgroundToClear = false;
      heroPreviewBackgroundUrl = URL.createObjectURL(file);
      heroSettingsDirty = true;
      updateHeroPreview();
    });
    document.getElementById('clear-hero-background').addEventListener('click', () => {
      if (heroPreviewBackgroundUrl && heroPreviewBackgroundUrl.startsWith('blob:')) {
        URL.revokeObjectURL(heroPreviewBackgroundUrl);
      }
      heroToUpload = null;
      heroBackgroundToClear = true;
      heroPreviewBackgroundUrl = null;
      document.getElementById('hero-background-file').value = '';
      heroSettingsDirty = true;
      updateHeroPreview();
    });

    document.getElementById('logo-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      logoToUpload = file;
      document.getElementById('logo-preview').src = URL.createObjectURL(file);
      document.getElementById('logo-preview').classList.remove('hidden');
      document.getElementById('logo-fallback').classList.add('hidden');
    });

    async function saveLogo() {
      if (!logoToUpload) {
        document.getElementById('logo-msg').textContent = 'Vui lòng chọn hình ảnh logo.';
        return;
      }
      const fileName = `logo-${Date.now()}-${logoToUpload.name}`;
      const { error } = await window.db.storage.from('curtains').upload(fileName, logoToUpload, { upsert: true });
      if (error) {
        document.getElementById('logo-msg').className = 'text-sm mt-3 text-red-600';
        document.getElementById('logo-msg').textContent = error.message;
        return;
      }
      const { data } = window.db.storage.from('curtains').getPublicUrl(fileName);
      const settingsError = await saveSiteSettings({ ...siteSettings, logo_url: data.publicUrl });
      if (settingsError) {
        document.getElementById('logo-msg').className = 'text-sm mt-3 text-red-600';
        document.getElementById('logo-msg').textContent = `Không thể đồng bộ logo: ${settingsError.message}`;
        return;
      }
      document.getElementById('logo-msg').className = 'text-sm mt-3 text-emerald-600';
      document.getElementById('logo-msg').textContent = 'Đã lưu logo.';
    }

    async function removeLogo() {
      const error = await saveSiteSettings({ ...siteSettings, logo_url: null });
      if (error) {
        document.getElementById('logo-msg').className = 'text-sm mt-3 text-red-600';
        document.getElementById('logo-msg').textContent = `Không thể xóa logo: ${error.message}`;
        return;
      }
      document.getElementById('logo-file').value = '';
      logoToUpload = null;
      document.getElementById('logo-msg').className = 'text-sm mt-3 text-emerald-600';
      document.getElementById('logo-msg').textContent = 'Đã xóa logo.';
    }

    async function saveDisplayMode() {
      const mode = document.querySelector('input[name="display-mode"]:checked').value;
      const error = await saveSiteSettings({ ...siteSettings, display_mode: mode });
      if (error) showSettingsMessage(`Không thể lưu cách hiển thị: ${error.message}`, true);
      else showSettingsMessage('Cách hiển thị đã được đồng bộ.');
    }

    function updateDisplayModeCards() {
      const selected = document.querySelector('input[name="display-mode"]:checked');
      document.querySelectorAll('[data-display-mode-option]').forEach(option => {
        option.classList.toggle('is-selected', option.querySelector('input').checked);
      });
      const current = document.getElementById('display-mode-current');
      if (current && selected) {
        current.textContent = `Đang chọn: ${selected.closest('[data-display-mode-option]').querySelector('.display-mode-title').textContent}`;
      }
    }

    document.querySelectorAll('input[name="display-mode"]').forEach(input => {
      input.addEventListener('change', updateDisplayModeCards);
    });
    updateDisplayModeCards();

    async function addCropFiles(files, targetKey = null) {
      const selectedFiles = Array.from(files || []);
      if (!selectedFiles.length) return;
      const firstIndex = cropImages.length;
      const target = targetKey ? savedImages.find(image => image.key === targetKey) : null;
      const newCropImages = selectedFiles.map(file => ({
        file,
        objectUrl: URL.createObjectURL(file),
        image: new Image(),
        ratio: target ? target.ratio : '4/3',
        x: 0,
        y: 0,
        zoom: 1,
        targetKey
      }));
      cropImages.push(...newCropImages);
      try {
        await Promise.all(newCropImages.map(item => new Promise((resolve, reject) => {
          item.image.onload = resolve;
          item.image.onerror = () => reject(new Error(`Không thể đọc ảnh ${item.file.name}`));
          item.image.src = item.objectUrl;
        })));
        activeCropIndex = firstIndex;
        document.getElementById('crop-panel').hidden = false;
        selectCropImage(activeCropIndex);
      } catch (error) {
        newCropImages.forEach(item => URL.revokeObjectURL(item.objectUrl));
        cropImages = cropImages.filter(item => !newCropImages.includes(item));
        activeCropIndex = cropImages.length ? Math.min(activeCropIndex, cropImages.length - 1) : 0;
        document.getElementById('form-msg').className = 'text-sm text-red-600';
        document.getElementById('form-msg').textContent = error.message;
        if (cropImages.length) selectCropImage(activeCropIndex);
        else document.getElementById('crop-panel').hidden = true;
        renderProductPreview();
      }
    }

    document.getElementById('p-file').addEventListener('change', async (e) => {
      await addCropFiles(e.target.files);
      e.target.value = '';
    });

    function selectCropImage(index) {
      if (!cropImages.length) return;
      activeCropIndex = (index + cropImages.length) % cropImages.length;
      const current = cropImages[activeCropIndex];
      document.getElementById('crop-x').value = current.x;
      document.getElementById('crop-y').value = current.y;
      document.getElementById('crop-zoom').value = current.zoom;
      document.getElementById('crop-zoom-value').textContent = `${Math.round(current.zoom * 100)}%`;
      const [ratioWidth, ratioHeight] = current.ratio.split('/').map(Number);
      document.getElementById('crop-ratio-width').value = ratioWidth;
      document.getElementById('crop-ratio-height').value = ratioHeight;
      document.getElementById('crop-ratio-error').textContent = '';
      const ratioButton = document.querySelector(`.crop-ratio[data-ratio="${current.ratio}"]`);
      document.querySelectorAll('.crop-ratio').forEach(button => {
        button.className = 'crop-ratio min-h-11 px-3 py-2 rounded-lg border text-sm';
      });
      if (ratioButton) ratioButton.className = 'crop-ratio min-h-11 px-3 py-2 rounded-lg border text-sm bg-[#C4510C] border-[#C4510C] text-white';
      const action = current.targetKey ? 'Thay ảnh' : 'Ảnh mới';
      document.getElementById('crop-count').textContent = `${action} ${activeCropIndex + 1}/${cropImages.length}: ${current.file.name}`;
      const removeButton = document.getElementById('crop-remove');
      removeButton.textContent = current.targetKey ? 'Hủy thay ảnh này' : 'Xóa ảnh này';
      removeButton.setAttribute('aria-label', current.targetKey ? 'Hủy thay ảnh này' : 'Xóa ảnh này');
      const previewImages = getProductPreviewImages();
      const previewIndex = previewImages.findIndex(image => image.crop === current);
      if (previewIndex >= 0) previewImageIndex = previewIndex;
      drawCropPreview();
    }

    document.getElementById('crop-prev').addEventListener('click', () => selectCropImage(activeCropIndex - 1));
    document.getElementById('crop-next').addEventListener('click', () => selectCropImage(activeCropIndex + 1));
    document.getElementById('crop-remove').addEventListener('click', () => {
      const active = cropImages[activeCropIndex];
      if (!active) return;
      const removedIndex = activeCropIndex;
      cropImages.splice(removedIndex, 1);
      URL.revokeObjectURL(active.objectUrl);
      renderSavedImages();
      if (cropImages.length) {
        activeCropIndex = Math.min(removedIndex, cropImages.length - 1);
        selectCropImage(activeCropIndex);
      } else {
        document.getElementById('crop-panel').hidden = true;
      }
    });

    ['p-name', 'p-price', 'p-desc'].forEach(id => {
      document.getElementById(id).addEventListener('input', renderProductPreview);
    });

    document.querySelectorAll('.crop-ratio').forEach(button => {
      button.addEventListener('click', () => {
        cropImages[activeCropIndex].ratio = button.dataset.ratio;
        selectCropImage(activeCropIndex);
      });
    });
    function updateCustomCropRatio() {
      const width = Number(document.getElementById('crop-ratio-width').value);
      const height = Number(document.getElementById('crop-ratio-height').value);
      const error = document.getElementById('crop-ratio-error');
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1000 || height > 1000) {
        error.textContent = 'Nhập hai số nguyên từ 1 đến 1000.';
        return false;
      }
      const ratio = width / height;
      if (ratio < 0.1 || ratio > 10) {
        error.textContent = 'Tỉ lệ cần nằm trong khoảng 1:10 đến 10:1.';
        return false;
      }
      cropImages[activeCropIndex].ratio = `${width}/${height}`;
      document.querySelectorAll('.crop-ratio').forEach(button => {
        button.className = 'crop-ratio min-h-11 px-3 py-2 rounded-lg border text-sm';
      });
      error.textContent = '';
      drawCropPreview();
      return true;
    }
    document.getElementById('crop-ratio-width').addEventListener('input', updateCustomCropRatio);
    document.getElementById('crop-ratio-height').addEventListener('input', updateCustomCropRatio);
    document.getElementById('crop-x').addEventListener('input', (e) => {
      if (cropImages[activeCropIndex]) cropImages[activeCropIndex].x = Number(e.target.value);
      drawCropPreview();
    });
    document.getElementById('crop-y').addEventListener('input', (e) => {
      if (cropImages[activeCropIndex]) cropImages[activeCropIndex].y = Number(e.target.value);
      drawCropPreview();
    });
    document.getElementById('crop-zoom').addEventListener('input', (e) => {
      const current = cropImages[activeCropIndex];
      if (!current) return;
      current.zoom = Number(e.target.value);
      document.getElementById('crop-zoom-value').textContent = `${Math.round(current.zoom * 100)}%`;
      drawCropPreview();
    });
    document.getElementById('crop-center').addEventListener('click', () => {
      const current = cropImages[activeCropIndex];
      if (!current) return;
      current.x = 0;
      current.y = 0;
      current.zoom = 1;
      document.getElementById('crop-x').value = '0';
      document.getElementById('crop-y').value = '0';
      document.getElementById('crop-zoom').value = '1';
      document.getElementById('crop-zoom-value').textContent = '100%';
      drawCropPreview();
    });

    const cropCanvas = document.getElementById('crop-preview');
    cropCanvas.addEventListener('pointerdown', (event) => {
      const current = cropImages[activeCropIndex];
      if (!current) return;
      cropDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: current.x, y: current.y };
      cropCanvas.setPointerCapture(event.pointerId);
    });
    cropCanvas.addEventListener('pointermove', (event) => {
      if (!cropDrag || cropDrag.pointerId !== event.pointerId) return;
      const current = cropImages[activeCropIndex];
      if (!current) return;
      const rect = cropCanvas.getBoundingClientRect();
      const scale = Math.max(cropCanvas.width / current.image.naturalWidth, cropCanvas.height / current.image.naturalHeight) * current.zoom;
      const overflowX = cropCanvas.width - current.image.naturalWidth * scale;
      const overflowY = cropCanvas.height - current.image.naturalHeight * scale;
      if (Math.abs(overflowX) > 0.1) {
        current.x = Math.max(-100, Math.min(100, cropDrag.x + (event.clientX - cropDrag.startX) * cropCanvas.width / rect.width * 200 / overflowX));
        document.getElementById('crop-x').value = current.x;
      }
      if (Math.abs(overflowY) > 0.1) {
        current.y = Math.max(-100, Math.min(100, cropDrag.y + (event.clientY - cropDrag.startY) * cropCanvas.height / rect.height * 200 / overflowY));
        document.getElementById('crop-y').value = current.y;
      }
      drawCropPreview();
    });
    cropCanvas.addEventListener('pointerup', (event) => {
      if (cropDrag && cropDrag.pointerId === event.pointerId) cropDrag = null;
    });
    cropCanvas.addEventListener('pointercancel', () => { cropDrag = null; });

    function drawCropPreview() {
      const current = cropImages[activeCropIndex];
      if (!current) return;
      drawImageCrop(document.getElementById('crop-preview'), current);
      renderProductPreview();
    }

    function drawImageCrop(canvas, current) {
      const [ratioWidth, ratioHeight] = current.ratio.split('/').map(Number);
      const cropRatio = ratioWidth / ratioHeight;
      const maxW = 520;
      const maxH = 360;
      let width = maxW, height = width / cropRatio;
      if (height > maxH) { height = maxH; width = height * cropRatio; }
      canvas.width = width;
      canvas.height = height;
      const scale = Math.max(width / current.image.naturalWidth, height / current.image.naturalHeight) * current.zoom;
      const drawWidth = current.image.naturalWidth * scale;
      const drawHeight = current.image.naturalHeight * scale;
      const dx = ((width - drawWidth) / 2) * (1 + current.x / 100);
      const dy = ((height - drawHeight) / 2) * (1 + current.y / 100);
      canvas.getContext('2d').drawImage(current.image, dx, dy, drawWidth, drawHeight);
    }

    function cropImageToBlob(current) {
      return new Promise(resolve => {
        const [ratioWidth, ratioHeight] = current.ratio.split('/').map(Number);
        const ratio = ratioWidth / ratioHeight;
        const canvas = document.createElement('canvas');
        const width = Math.round(1200 * Math.min(1, ratio));
        const height = Math.round(1200 * Math.min(1, 1 / ratio));
        canvas.width = width;
        canvas.height = height;
        const scale = Math.max(width / current.image.naturalWidth, height / current.image.naturalHeight) * current.zoom;
        const dw = current.image.naturalWidth * scale;
        const dh = current.image.naturalHeight * scale;
        const dx = ((width - dw) / 2) * (1 + current.x / 100);
        const dy = ((height - dh) / 2) * (1 + current.y / 100);
        canvas.getContext('2d').drawImage(current.image, dx, dy, dw, dh);
        canvas.toBlob(resolve, 'image/jpeg', 0.88);
      });
    }

    async function loadAdminData() {
      const requestId = ++adminDataRequest;
      const { data: products, error } = await window.db.from('products').select('*').order('created_at', { ascending: false });
      const list = document.getElementById('admin-list');
      if (requestId !== adminDataRequest) return;
      if (error) {
        list.innerHTML = `<p class="text-red-600">Không thể tải dữ liệu: ${escapeHtml(error.message)}</p>`;
        return;
      }
      productsCache = products || [];
      if (!productsCache.length) {
        list.innerHTML = '<p class="text-slate-500">Chưa có sản phẩm nào.</p>';
      } else {
        const featured = siteSettings.featured;
        const hidden = siteSettings.hidden;
        list.innerHTML = productsCache.map(p => `
          <div class="border border-slate-200 rounded-xl overflow-hidden flex flex-col ${hidden.includes(String(p.id)) ? 'opacity-60' : ''}">
            <img src="${escapeHtml(getProductImages(p.image_url)[0]?.url || '')}" alt="${escapeHtml(p.name)}" class="w-full h-36 object-cover bg-slate-100" />
            ${getProductImages(p.image_url).length > 1 ? `<div class="px-3 pt-2 text-xs text-slate-500">${getProductImages(p.image_url).length} hình ảnh</div>` : ''}
            <div class="p-3 flex-1 flex flex-col">
              <div class="text-xs text-amber-700 font-semibold">${escapeHtml(p.category)}</div>
              <div class="font-bold text-slate-800">${escapeHtml(p.name)}</div>
              <div class="text-xs text-slate-500 mb-3">${escapeHtml(p.price || 'Liên hệ báo giá')}</div>
              <div class="grid grid-cols-2 gap-2 mt-auto">
                <button onclick="toggleFeatured(${p.id})" class="py-1.5 rounded-lg border ${featured.includes(String(p.id)) ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-slate-300'} text-xs font-semibold">${featured.includes(String(p.id)) ? 'Bỏ nổi bật' : 'Nổi bật'}</button>
                <button onclick="toggleHidden(${p.id})" class="py-1.5 rounded-lg border border-slate-300 text-xs font-semibold">${hidden.includes(String(p.id)) ? 'Hiện lại' : 'Ẩn mẫu'}</button>
                <button onclick="editProduct(${p.id})" class="py-1.5 rounded-lg border border-blue-200 text-blue-700 text-xs font-semibold">Chỉnh sửa</button>
                <button onclick="deleteProduct(${p.id})" class="py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-semibold">Xóa</button>
              </div>
            </div>
          </div>
        `).join('');
      }

    }

    function scheduleAdminRefresh() {
      if (adminRefreshTimer) clearTimeout(adminRefreshTimer);
      adminRefreshTimer = setTimeout(() => {
        adminRefreshTimer = null;
        loadAdminData();
      }, 100);
    }

    function startAdminRealtime(userId) {
      stopAdminRealtime();
      adminRealtimeChannel = window.db
        .channel(`admin-live-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleAdminRefresh)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'site_settings' }, payload => {
          if (payload.new && payload.new.settings) applySharedSettings(payload.new.settings);
          scheduleAdminRefresh();
        })
        .subscribe(status => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.error(`Admin realtime subscription ${status.toLowerCase()}.`);
          }
        });
    }

    function stopAdminRealtime() {
      if (adminRefreshTimer) {
        clearTimeout(adminRefreshTimer);
        adminRefreshTimer = null;
      }
      if (adminRealtimeChannel) {
        window.db.removeChannel(adminRealtimeChannel);
        adminRealtimeChannel = null;
      }
    }

    async function toggleFeatured(id) {
      const key = String(id);
      const featured = siteSettings.featured.includes(key)
        ? siteSettings.featured.filter(value => value !== key)
        : [key, ...siteSettings.featured];
      const error = await saveSiteSettings({ ...siteSettings, featured });
      if (error) {
        showSettingsMessage(`Không thể cập nhật mẫu nổi bật: ${error.message}`, true);
        return;
      }
      loadAdminData();
    }

    async function toggleHidden(id) {
      const key = String(id);
      const hidden = siteSettings.hidden.includes(key)
        ? siteSettings.hidden.filter(value => value !== key)
        : [...siteSettings.hidden, key];
      const error = await saveSiteSettings({ ...siteSettings, hidden });
      if (error) {
        showSettingsMessage(`Không thể cập nhật trạng thái mẫu: ${error.message}`, true);
        return;
      }
      loadAdminData();
    }

    async function deleteProduct(id) {
      if (!confirm('Bạn có chắc muốn xóa mẫu rèm này khỏi website?')) return;
      const { error } = await window.db.from('products').delete().eq('id', id);
      if (error) alert('Không thể xóa: ' + error.message);
      else {
        if (String(document.getElementById('editing-product-id').value) === String(id)) resetProductForm();
        loadAdminData();
      }
    }

    document.addEventListener('click', (event) => {
      if (!categoryControl.contains(event.target)) closeCategoryMenu();
    });

    document.getElementById('admin-login-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = document.getElementById('admin-login-button');
      button.disabled = true;
      showAdminLoginMessage('Đang đăng nhập...', false);
      const { data, error } = await window.db.auth.signInWithPassword({
        email: document.getElementById('admin-email').value.trim(),
        password: document.getElementById('admin-password').value
      });
      button.disabled = false;
      if (error) {
        showAdminLoginMessage(`Đăng nhập thất bại: ${error.message}`);
        return;
      }
      if (!await applyAdminSession(data.session)) {
        await window.db.auth.signOut();
        showAdminLoginMessage('Tài khoản này chưa được cấp quyền quản trị.');
      }
    });

    document.getElementById('admin-logout').addEventListener('click', async () => {
      const { error } = await window.db.auth.signOut();
      if (error) showAdminLoginMessage(`Không thể đăng xuất: ${error.message}`);
      else applyAdminSession(null);
    });

    document.getElementById('add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('submit-btn');
      const msg = document.getElementById('form-msg');
      const productId = document.getElementById('editing-product-id').value;
      if (!categories.includes(document.getElementById('p-cat').value)) {
        msg.className = 'text-sm text-red-600';
        msg.textContent = 'Vui lòng chọn danh mục cho mẫu rèm.';
        openCategoryMenu();
        document.getElementById('p-cat-toggle').focus();
        return;
      }
      if (!savedImages.length && !cropImages.length) {
        msg.className = 'text-sm text-red-600';
        msg.textContent = 'Vui lòng thêm ít nhất một hình ảnh cho mẫu rèm.';
        return;
      }
      if (cropImages.length && !updateCustomCropRatio()) return;
      btn.disabled = true;
      msg.className = 'text-sm text-slate-600';
      msg.textContent = cropImages.length ? `Đang xử lý và tải ${cropImages.length} ảnh...` : 'Đang lưu mẫu rèm...';
      const finalImages = savedImages.map(image => ({ ...image }));
      for (let index = 0; index < cropImages.length; index++) {
        const current = cropImages[index];
        const cropped = await cropImageToBlob(current);
        if (!cropped) {
          msg.className = 'text-sm text-red-600';
          msg.textContent = `Không thể xử lý ảnh ${current.file.name}.`;
          btn.disabled = false;
          return;
        }
        const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error: uploadError } = await window.db.storage.from('curtains').upload(fileName, cropped, { contentType: 'image/jpeg' });
        if (uploadError) {
          msg.className = 'text-sm text-red-600';
          msg.textContent = `Lỗi tải ảnh ${current.file.name}: ${uploadError.message}`;
          btn.disabled = false;
          return;
        }
        const { data: urlData } = window.db.storage.from('curtains').getPublicUrl(fileName);
        const uploadedImage = {
          url: urlData.publicUrl,
          ratio: current.ratio,
          key: current.targetKey || `new-${Date.now()}-${index}`
        };
        if (current.targetKey) {
          const targetIndex = finalImages.findIndex(image => image.key === current.targetKey);
          if (targetIndex < 0) {
            msg.className = 'text-sm text-red-600';
            msg.textContent = `Không tìm thấy ảnh cần thay (${current.file.name}).`;
            btn.disabled = false;
            return;
          }
          finalImages[targetIndex] = uploadedImage;
        } else {
          finalImages.push(uploadedImage);
        }
      }

      const productData = {
        name: document.getElementById('p-name').value.trim(),
        category: document.getElementById('p-cat').value,
        price: document.getElementById('p-price').value.trim() || 'Liên hệ báo giá',
        description: document.getElementById('p-desc').value.trim(),
        image_url: finalImages.length === 1 ? finalImages[0].url : JSON.stringify(finalImages.map(({ url, ratio }) => ({ url, ratio })))
      };
      const { error: saveError } = productId
        ? await window.db.from('products').update(productData).eq('id', productId)
        : await window.db.from('products').insert([productData]);
      btn.disabled = false;
      if (saveError) {
        msg.className = 'text-sm text-red-600';
        msg.textContent = 'Lỗi lưu sản phẩm: ' + saveError.message;
      } else {
        const successMessage = productId ? 'Đã cập nhật mẫu rèm.' : 'Đã thêm mẫu rèm.';
        resetProductForm();
        msg.className = 'text-sm text-emerald-600 font-semibold';
        msg.textContent = successMessage;
        loadAdminData();
      }
    });

    initializeAdminAuth();
