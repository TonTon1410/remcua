    const DEFAULT_CATEGORIES = window.SiteSettings.defaultCategories;
    let siteSettings = window.SiteSettings.readLegacySettings();
    let categories = siteSettings.categories;
    let cropImages = [];
    let activeCropIndex = 0;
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

    const INQUIRY_STATUSES = [
      { value: '', label: 'Trống' },
      { value: 'contacted', label: 'Đã liên hệ' },
      { value: 'quoted', label: 'Đã báo giá' }
    ];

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
        logoPreview.removeAttribute('src');
        logoPreview.classList.add('hidden');
        logoFallback.classList.remove('hidden');
      }
      if (!taglineDirty) {
        document.getElementById('brand-tagline-input').value = siteSettings.brand_tagline;
      }
      if (!heroSettingsDirty) populateHeroSettingsForm();
      const radio = document.querySelector(`input[name="display-mode"][value="${siteSettings.display_mode}"]`);
      if (radio) radio.checked = true;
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
      element.className = `text-sm ml-3 ${isError ? 'text-red-600' : 'text-emerald-600'}`;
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
      document.getElementById('category-manager').innerHTML = categories.map(c =>
        `<span class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-sm">${escapeHtml(c)}
          ${DEFAULT_CATEGORIES.includes(c) ? '' : `<button type="button" data-category="${escapeHtml(c)}" onclick="removeCategory(this.dataset.category)" class="text-slate-400 hover:text-red-600">&times;</button>`}
        </span>`
      ).join('');
    }

    function updateCategorySelection() {
      const selectedCategory = document.getElementById('p-cat').value;
      document.getElementById('p-cat-value').textContent = selectedCategory || 'Chọn danh mục';
      document.querySelectorAll('[data-category-option]').forEach(option => {
        const selected = option.dataset.categoryOption === selectedCategory;
        option.setAttribute('aria-selected', String(selected));
        option.lastElementChild.textContent = selected ? '✓' : '';
      });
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
      closeOpenInquiryStatusMenus();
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
      if (!confirm(`Xóa danh mục "${name}"?`)) return;
      const error = await saveSiteSettings({ ...siteSettings, categories: categories.filter(c => c !== name) });
      if (error) {
        showCategoryMessage(`Không thể xóa danh mục: ${error.message}`, true);
        return;
      }
      renderCategories();
      showCategoryMessage('Danh mục đã được đồng bộ.');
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
      if (ratioButton) ratioButton.className = 'crop-ratio min-h-11 px-3 py-2 rounded-lg border text-sm bg-[#1E293B] text-white';
      const action = current.targetKey ? 'Thay ảnh' : 'Ảnh mới';
      document.getElementById('crop-count').textContent = `${action} ${activeCropIndex + 1}/${cropImages.length}: ${current.file.name}`;
      drawCropPreview();
    }

    document.getElementById('crop-prev').addEventListener('click', () => selectCropImage(activeCropIndex - 1));
    document.getElementById('crop-next').addEventListener('click', () => selectCropImage(activeCropIndex + 1));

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
      const [ratioWidth, ratioHeight] = current.ratio.split('/').map(Number);
      const cropRatio = ratioWidth / ratioHeight;
      const canvas = document.getElementById('crop-preview');
      const maxW = 520;
      const maxH = 360;
      let w = maxW, h = w / cropRatio;
      if (h > maxH) { h = maxH; w = h * cropRatio; }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      const scale = Math.max(w / current.image.naturalWidth, h / current.image.naturalHeight) * current.zoom;
      const dw = current.image.naturalWidth * scale;
      const dh = current.image.naturalHeight * scale;
      const xAdjust = current.x / 100;
      const yAdjust = current.y / 100;
      const dx = ((w - dw) / 2) * (1 + xAdjust);
      const dy = ((h - dh) / 2) * (1 + yAdjust);
      ctx.drawImage(current.image, dx, dy, dw, dh);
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

    function formatInquiryDate(value) {
      if (!value) return 'Không có thời gian';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return 'Không rõ thời gian';
      return new Intl.DateTimeFormat('vi-VN', {
        dateStyle: 'short',
        timeStyle: 'short'
      }).format(date);
    }

    async function loadAdminData() {
      const requestId = ++adminDataRequest;
      const noteDrafts = new Map(Array.from(document.querySelectorAll('[data-inquiry-card]')).flatMap(card => {
        const note = card.querySelector('[data-inquiry-admin-note]');
        return note && note.value !== note.dataset.savedNote
          ? [[card.dataset.inquiryId, note.value]]
          : [];
      }));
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

      const { data: inquiries, error: inquiryError } = await window.db.from('inquiries').select('*').order('created_at', { ascending: false });
      if (requestId !== adminDataRequest) return;
      const inqEl = document.getElementById('inquiries-list');
      if (inquiryError) {
        inqEl.innerHTML = `<p class="text-red-600">Không thể tải yêu cầu báo giá: ${escapeHtml(inquiryError.message)}</p>`;
      } else if (!inquiries || !inquiries.length) {
        inqEl.innerHTML = '<p class="text-slate-500">Chưa có yêu cầu báo giá nào.</p>';
      } else {
        inqEl.innerHTML = `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">${inquiries.map(inquiry => {
          const currentStatus = INQUIRY_STATUSES.some(status => status.value === inquiry.status) ? inquiry.status : '';
          return `
            <article data-inquiry-card data-inquiry-id="${escapeHtml(inquiry.id)}" class="border border-slate-200 rounded-xl p-4 min-w-0">
              <div class="flex flex-wrap justify-between gap-2">
                <h3 class="font-bold text-slate-800">${escapeHtml(inquiry.customer_name)}</h3>
                <time class="text-xs text-slate-500">${escapeHtml(formatInquiryDate(inquiry.created_at))}</time>
              </div>
              <a href="tel:${escapeHtml(inquiry.phone)}" class="inline-block text-blue-700 mt-1">${escapeHtml(inquiry.phone)}</a>
              <p class="text-sm mt-2"><span class="font-medium">Mẫu quan tâm:</span> ${escapeHtml(inquiry.product_name || '-')}</p>
              <p class="text-sm text-slate-600 mt-2 whitespace-pre-wrap"><span class="font-medium">Lời nhắn của khách:</span> ${escapeHtml(inquiry.message || 'Không có')}</p>
              <div class="flex items-center justify-between gap-2 mt-4 mb-2">
                <label class="text-xs font-semibold text-slate-600">Trạng thái xử lý</label>
                <span data-status-badge data-status="${escapeHtml(currentStatus)}" class="inquiry-status-badge">${INQUIRY_STATUSES.find(status => status.value === currentStatus).label}</span>
              </div>
              <div data-inquiry-status-control data-status="${escapeHtml(currentStatus)}" class="inquiry-status-control">
                <button type="button" data-status-toggle data-status="${escapeHtml(currentStatus)}" aria-haspopup="menu" aria-expanded="false" class="inquiry-status-trigger">
                  <span data-status-label>${INQUIRY_STATUSES.find(status => status.value === currentStatus).label}</span>
                  <svg aria-hidden="true" class="inquiry-status-chevron w-4 h-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fill-rule="evenodd" d="M5.22 7.47a.75.75 0 0 1 1.06 0L10 11.19l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 8.53a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd" />
                  </svg>
                </button>
                <div data-status-menu role="menu" aria-label="Chọn trạng thái xử lý" class="inquiry-status-menu hidden">
                ${INQUIRY_STATUSES.map(status => `
                  <button type="button" role="menuitemradio" aria-checked="${currentStatus === status.value}" data-status-choice="${status.value}" data-status="${status.value}" class="inquiry-status-choice ${currentStatus === status.value ? 'is-selected' : ''}">
                    <span>${status.label}</span>
                    <span aria-hidden="true">${currentStatus === status.value ? '✓' : ''}</span>
                  </button>
                `).join('')}
                </div>
              </div>
              <label class="block text-xs font-semibold text-slate-600 mt-3 mb-1">Ghi chú nội bộ</label>
              <textarea data-inquiry-admin-note data-saved-note="${escapeHtml(inquiry.admin_note || '')}" rows="2" class="w-full px-3 py-2 rounded-lg border border-slate-300" placeholder="Ghi chú trao đổi với khách...">${escapeHtml(inquiry.admin_note || '')}</textarea>
              <div class="flex items-center gap-3 mt-3">
                <button type="button" data-save-inquiry class="min-h-10 px-4 py-2 rounded-lg bg-[#1E293B] text-white text-sm font-semibold">Lưu cập nhật</button>
                <span data-save-message class="text-sm" role="status" aria-live="polite"></span>
              </div>
            </article>`;
        }).join('')}</div>`;
      }
      noteDrafts.forEach((value, inquiryId) => {
        const card = Array.from(inqEl.querySelectorAll('[data-inquiry-card]'))
          .find(item => item.dataset.inquiryId === inquiryId);
        const note = card && card.querySelector('[data-inquiry-admin-note]');
        if (note) note.value = value;
      });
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
        .on('postgres_changes', { event: '*', schema: 'public', table: 'inquiries' }, scheduleAdminRefresh)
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

    function closeInquiryStatusMenu(control, restoreFocus = false) {
      control.classList.remove('is-open');
      control.querySelector('[data-status-toggle]').setAttribute('aria-expanded', 'false');
      const menu = control.querySelector('[data-status-menu]');
      menu.classList.add('hidden');
      menu.classList.remove('opens-above');
      menu.style.maxHeight = '';
      if (restoreFocus) control.querySelector('[data-status-toggle]').focus();
    }

    function closeOpenInquiryStatusMenus(except = null) {
      document.querySelectorAll('[data-inquiry-status-control].is-open').forEach(control => {
        if (control !== except) closeInquiryStatusMenu(control);
      });
    }

    async function saveInquiryStatus(control, statusValue) {
      const status = INQUIRY_STATUSES.find(item => item.value === statusValue);
      if (!status) return;
      if (control.dataset.status === status.value) {
        closeInquiryStatusMenu(control);
        return;
      }

      const card = control.closest('[data-inquiry-card]');
      const toggle = control.querySelector('[data-status-toggle]');
      const choices = control.querySelectorAll('[data-status-choice]');
      const message = card.querySelector('[data-save-message]');
      toggle.disabled = true;
      choices.forEach(choice => { choice.disabled = true; });
      message.className = 'text-sm text-slate-500';
      message.textContent = 'Đang lưu trạng thái...';
      const { error } = await window.db.from('inquiries').update({
        status: status.value
      }).eq('id', card.dataset.inquiryId);
      toggle.disabled = false;
      choices.forEach(choice => { choice.disabled = false; });

      if (error) {
        message.className = 'text-sm text-red-600';
        message.textContent = `Không thể lưu trạng thái: ${error.message}`;
        return;
      }

      control.dataset.status = status.value;
      toggle.dataset.status = status.value;
      control.querySelector('[data-status-label]').textContent = status.label;
      const badge = card.querySelector('[data-status-badge]');
      badge.dataset.status = status.value;
      badge.textContent = status.label;
      choices.forEach(choice => {
        const selected = choice.dataset.statusChoice === status.value;
        choice.dataset.status = choice.dataset.statusChoice;
        choice.classList.toggle('is-selected', selected);
        choice.setAttribute('aria-checked', String(selected));
        choice.lastElementChild.textContent = selected ? '✓' : '';
      });
      message.className = 'text-sm text-emerald-600';
      message.textContent = 'Đã lưu trạng thái.';
      closeInquiryStatusMenu(control);
    }

    const inquiriesList = document.getElementById('inquiries-list');
    inquiriesList.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const control = event.target.closest('[data-inquiry-status-control]');
      if (!control || !control.classList.contains('is-open')) return;
      event.preventDefault();
      closeInquiryStatusMenu(control, true);
    });

    document.addEventListener('click', (event) => {
      if (!categoryControl.contains(event.target)) closeCategoryMenu();
      if (!event.target.closest('[data-inquiry-status-control]')) closeOpenInquiryStatusMenus();
    });

    inquiriesList.addEventListener('click', async (event) => {
      const toggle = event.target.closest('[data-status-toggle]');
      if (toggle) {
        const control = toggle.closest('[data-inquiry-status-control]');
        const menu = control.querySelector('[data-status-menu]');
        if (!menu.classList.contains('hidden')) {
          closeInquiryStatusMenu(control);
          return;
        }
        closeOpenInquiryStatusMenus(control);
        menu.classList.remove('hidden');
        control.classList.add('is-open');
        toggle.setAttribute('aria-expanded', 'true');
        const toggleBounds = toggle.getBoundingClientRect();
        const menuHeight = menu.getBoundingClientRect().height;
        const spaceBelow = window.innerHeight - toggleBounds.bottom - 8;
        const spaceAbove = toggleBounds.top - 8;
        const openAbove = spaceBelow < menuHeight && spaceAbove > spaceBelow;
        const availableSpace = openAbove ? spaceAbove : spaceBelow;
        menu.style.maxHeight = `${Math.max(1, Math.min(192, availableSpace - 2))}px`;
        menu.classList.toggle('opens-above', openAbove);
        return;
      }

      const choice = event.target.closest('[data-status-choice]');
      if (choice) {
        await saveInquiryStatus(choice.closest('[data-inquiry-status-control]'), choice.dataset.statusChoice);
        return;
      }

      if (!event.target.closest('[data-inquiry-status-control]')) {
        closeOpenInquiryStatusMenus();
      }

      const button = event.target.closest('[data-save-inquiry]');
      if (!button) return;
      const card = button.closest('[data-inquiry-card]');
      const noteInput = card.querySelector('[data-inquiry-admin-note]');
      const adminNote = noteInput.value.trim();
      const message = card.querySelector('[data-save-message]');
      button.disabled = true;
      message.className = 'text-sm text-slate-500';
      message.textContent = 'Đang lưu...';
      const { error } = await window.db.from('inquiries').update({
        admin_note: adminNote
      }).eq('id', card.dataset.inquiryId);
      button.disabled = false;
      if (error) {
        message.className = 'text-sm text-red-600';
        message.textContent = `Không thể lưu: ${error.message}`;
      } else {
        noteInput.dataset.savedNote = adminNote;
        message.className = 'text-sm text-emerald-600';
        message.textContent = 'Đã lưu.';
      }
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
