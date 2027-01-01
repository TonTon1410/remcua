
      let allProducts = [];
      const galleryIndexes = {};
      let siteSettings = window.SiteSettings.normalize();
      let activeCategory = "Tất cả";
      let homeRealtimeChannel = null;
      let homeRefreshTimer = null;
      let productLoadRequest = 0;
      let scrollRevealObserver = null;

      function escapeHtml(value) {
        return String(value || "").replace(/[&<>"']/g, (character) => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#039;",
        })[character]);
      }

      function getProductImages(imageValue) {
        try {
          const parsed = JSON.parse(imageValue);
          if (Array.isArray(parsed)) {
            const images = parsed
              .map((image) => typeof image === "string" ? { url: image, ratio: "4/3" } : image)
              .filter((image) => image && typeof image.url === "string")
              .map((image) => ({
                url: image.url,
                ratio: /^\d+\/\d+$/.test(image.ratio || "") ? image.ratio : "4/3",
              }));
            if (images.length) return images;
          }
        } catch {}
        return imageValue ? [{ url: imageValue, ratio: "4/3" }] : [];
      }

      function applySiteSettings(settings) {
        siteSettings = window.SiteSettings.normalize(settings);
        const logoImage = document.getElementById("brand-logo-image");
        const logoFallback = document.getElementById("brand-logo-fallback");
        const tagline = document.getElementById("brand-tagline");
        const backgroundImage = document.getElementById("hero-background-image");
        if (siteSettings.logo_url) {
          logoImage.src = siteSettings.logo_url;
          logoImage.classList.remove("hidden");
          logoFallback.classList.add("hidden");
        } else {
          logoImage.src = "assets/favicon.png";
          logoImage.classList.remove("hidden");
          logoFallback.classList.add("hidden");
        }
        tagline.textContent = siteSettings.brand_tagline;
        tagline.classList.toggle("hidden", !siteSettings.brand_tagline);
        if (siteSettings.hero_background_url) {
          backgroundImage.src = siteSettings.hero_background_url;
          backgroundImage.classList.remove("hidden");
        } else {
          backgroundImage.removeAttribute("src");
          backgroundImage.classList.add("hidden");
        }
        backgroundImage.style.opacity = String(siteSettings.hero_background_opacity / 100);
        document.getElementById("hero-badge").textContent = siteSettings.hero_badge;
        document.getElementById("hero-badge").classList.toggle("hidden", !siteSettings.hero_badge);
        document.getElementById("hero-title-main").textContent = siteSettings.hero_title_main;
        document.getElementById("hero-title-highlight").textContent = siteSettings.hero_title_highlight;
        document.getElementById("hero-description").textContent = siteSettings.hero_description;
        const setHeroLink = (element, text, url) => {
          element.textContent = text;
          element.href = url;
          element.classList.toggle("hidden", !text || !url);
          if (/^https?:\/\//i.test(url)) {
            element.target = "_blank";
            element.rel = "noopener noreferrer";
          } else {
            element.removeAttribute("target");
            element.removeAttribute("rel");
          }
        };
        setHeroLink(
          document.getElementById("hero-primary-link"),
          siteSettings.hero_primary_text,
          siteSettings.hero_primary_link
        );
        setHeroLink(
          document.getElementById("hero-secondary-link"),
          siteSettings.hero_secondary_text,
          siteSettings.hero_secondary_link
        );
        renderCategoryFilters();
        renderCurrentProducts();
      }

      function renderCategoryFilters() {
        const categories = siteSettings.categories.filter((category) => !siteSettings.hidden_categories.includes(category));
        if (activeCategory !== "Tất cả" && !categories.includes(activeCategory)) {
          activeCategory = "Tất cả";
        }
        const filterContainer = document.getElementById("category-filters");
        const buttons = ["Tất cả", ...categories].map((category) => {
            const selected = category === activeCategory;
            const button = document.createElement("button");
            button.type = "button";
            button.className = `filter-btn px-4 py-2 rounded-full text-sm font-medium ${selected ? "bg-[#C4510C] text-white shadow-sm" : "bg-white border border-orange-200 text-slate-700 hover:border-[#C4510C] hover:text-[#C4510C]"} transition`;
            button.dataset.cat = category;
            button.textContent = category;
            button.addEventListener("click", () => filterProducts(category));
            return button;
          });
        filterContainer.replaceChildren(...buttons);
      }

      async function loadProducts() {
        const requestId = ++productLoadRequest;
        const grid = document.getElementById("product-grid");
        const [productsResult, settingsResult] = await Promise.all([
          db.from("products").select("*").order("created_at", { ascending: false }),
          db.from("site_settings").select("settings").eq("id", "main").maybeSingle(),
        ]);
        if (requestId !== productLoadRequest) return;

        if (settingsResult.error) {
          console.error("Could not load shared site settings:", settingsResult.error);
          applySiteSettings(window.SiteSettings.readLegacySettings());
        } else {
          applySiteSettings(settingsResult.data?.settings);
        }

        if (productsResult.error) {
          grid.innerHTML = `<div class="col-span-full text-center py-10 text-red-500">Không thể tải dữ liệu. Vui lòng kiểm tra bảng <b>products</b> trên Supabase.</div>`;
          console.error(productsResult.error);
          return;
        }

        allProducts = productsResult.data || [];
        renderCurrentProducts();
      }

      function getDisplayedProducts() {
        const products = allProducts.filter((product) =>
          !siteSettings.hidden.includes(String(product.id)) &&
          !siteSettings.hidden_categories.includes(product.category)
        );
        if (siteSettings.display_mode === "featured") {
          products.sort((a, b) =>
            Number(siteSettings.featured.includes(String(b.id))) - Number(siteSettings.featured.includes(String(a.id)))
          );
        } else if (siteSettings.display_mode === "random") {
          for (let i = products.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [products[i], products[j]] = [products[j], products[i]];
          }
        }
        return products;
      }

      function renderCurrentProducts() {
        const products = getDisplayedProducts();
        renderProducts(activeCategory === "Tất cả"
          ? products
          : products.filter((product) => product.category === activeCategory));
      }

      function observeScrollReveals(root) {
        const elements = root.querySelectorAll("[data-scroll-reveal]");
        const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduceMotion || !("IntersectionObserver" in window)) {
          elements.forEach((element) => element.classList.add("scroll-reveal", "is-visible"));
          return;
        }

        if (!scrollRevealObserver) {
          scrollRevealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              entry.target.classList.add("is-visible");
              observer.unobserve(entry.target);
            });
          }, { threshold: 0.12, rootMargin: "0px 0px -36px 0px" });
        }

        elements.forEach((element) => {
          if (element.dataset.revealObserved) return;
          element.dataset.revealObserved = "true";
          element.classList.add("scroll-reveal");
          scrollRevealObserver.observe(element);
        });
      }

      function setupHeaderScrollEffect() {
        const header = document.getElementById("site-header");
        const updateHeader = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
        updateHeader();
        window.addEventListener("scroll", updateHeader, { passive: true });
        observeScrollReveals(document);
      }

      function renderProducts(items) {
        const grid = document.getElementById("product-grid");
        if (scrollRevealObserver) {
          grid.querySelectorAll("[data-scroll-reveal]").forEach((element) => scrollRevealObserver.unobserve(element));
        }
        if (!items.length) {
          grid.innerHTML = `<div class="col-span-full text-center py-12 text-slate-500">Chưa có mẫu rèm nào trong danh mục này.</div>`;
          return;
        }

        grid.innerHTML = items
          .map((item) => {
            const images = getProductImages(item.image_url);
            const productId = String(item.id);
            const imageIndex = Math.min(galleryIndexes[productId] || 0, Math.max(images.length - 1, 0));
            return `
        <div data-scroll-reveal class="product-card bg-white rounded-2xl overflow-hidden border border-orange-100 shadow-sm hover:border-orange-200 hover:shadow-xl transition duration-300 flex flex-col">
          <div data-gallery-id="${escapeHtml(productId)}" class="bg-slate-100 overflow-hidden relative" style="aspect-ratio:${images[imageIndex]?.ratio || "4/3"}">
            ${renderProductGallery(item, imageIndex)}
            <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[#8F3A08] text-xs font-semibold shadow-sm">
              ${escapeHtml(item.category)}
            </span>
          </div>
          <div class="p-5 flex flex-col flex-1">
            <h3 class="text-lg font-bold text-[#3B2A20] mb-1">${escapeHtml(item.name)}</h3>
            <p class="text-sm text-slate-600 mb-4 flex-1">${escapeHtml(item.description || "Liên hệ Rèm Cửa Việt Mỹ để xem mẫu vải thực tế và nhận tư vấn chi tiết.")}</p>
            <div class="pt-3 border-t border-slate-100">
              <p class="text-[#C4510C] font-semibold text-sm mb-3">${escapeHtml(item.price || "Liên hệ tư vấn")}</p>
              <div class="grid grid-cols-2 gap-2">
                <a href="https://zalo.me/0399744700" target="_blank" rel="noopener noreferrer" class="product-contact-link min-h-11 px-2 sm:px-3 py-2 rounded-xl bg-[#C4510C] text-white text-center text-xs sm:text-sm font-semibold hover:bg-[#A64000] transition inline-flex items-center justify-center">
                  Liên hệ Zalo
                </a>
                <a href="https://www.facebook.com/mancuavietmy" target="_blank" rel="noopener noreferrer" class="product-contact-link min-h-11 px-2 sm:px-3 py-2 rounded-xl border border-[#C4510C] bg-white text-[#A64000] text-center text-xs sm:text-sm font-semibold hover:bg-orange-50 transition inline-flex items-center justify-center">
                  Facebook
                </a>
              </div>
            </div>
          </div>
        </div>
      `;
          })
          .join("");
        observeScrollReveals(grid);
      }

      function renderProductGallery(item, imageIndex) {
        const images = getProductImages(item.image_url);
        const image = images[imageIndex];
        if (!image) return '<div class="w-full h-full flex items-center justify-center text-slate-400">Chưa có hình ảnh</div>';
        const controls = images.length > 1
          ? `<button type="button" onclick="changeProductImage('${escapeHtml(String(item.id))}', -1)" aria-label="Ảnh trước" class="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 w-9 h-9 text-slate-800 shadow">‹</button>
             <span class="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">${imageIndex + 1} / ${images.length}</span>
             <button type="button" onclick="changeProductImage('${escapeHtml(String(item.id))}', 1)" aria-label="Ảnh tiếp theo" class="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 w-9 h-9 text-slate-800 shadow">›</button>`
          : "";
        return `<img src="${escapeHtml(image.url)}" alt="${escapeHtml(item.name)}" class="w-full h-full object-cover hover:scale-105 transition duration-500" loading="lazy" />${controls}`;
      }

      function changeProductImage(productId, direction) {
        const item = allProducts.find((product) => String(product.id) === String(productId));
        if (!item) return;
        const images = getProductImages(item.image_url);
        if (images.length < 2) return;
        const key = String(item.id);
        galleryIndexes[key] = ((galleryIndexes[key] || 0) + direction + images.length) % images.length;
        const gallery = Array.from(document.querySelectorAll("[data-gallery-id]"))
          .find((element) => element.dataset.galleryId === key);
        if (!gallery) return;
        gallery.style.aspectRatio = images[galleryIndexes[key]].ratio;
        gallery.innerHTML = renderProductGallery(item, galleryIndexes[key]) +
          `<span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[#8F3A08] text-xs font-semibold shadow-sm">${escapeHtml(item.category)}</span>`;
      }

      function filterProducts(cat) {
        activeCategory = cat;
        document.querySelectorAll(".filter-btn").forEach((btn) => {
          if (btn.dataset.cat === cat) {
            btn.className =
              "filter-btn px-4 py-2 rounded-full text-sm font-medium bg-[#C4510C] text-white shadow-sm transition";
          } else {
            btn.className =
              "filter-btn px-4 py-2 rounded-full text-sm font-medium bg-white border border-orange-200 text-slate-700 hover:border-[#C4510C] hover:text-[#C4510C] transition";
          }
        });
        renderCurrentProducts();
      }

      function scheduleHomeProductRefresh() {
        if (homeRefreshTimer) clearTimeout(homeRefreshTimer);
        homeRefreshTimer = setTimeout(() => {
          homeRefreshTimer = null;
          loadProducts();
        }, 100);
      }

      function startHomeRealtime() {
        homeRealtimeChannel = db
          .channel("public-site-live-updates")
          .on("postgres_changes", { event: "*", schema: "public", table: "products" }, scheduleHomeProductRefresh)
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: "site_settings" }, (payload) => {
            if (payload.new && payload.new.settings) applySiteSettings(payload.new.settings);
          })
          .subscribe((status) => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
              console.error(`Public realtime subscription ${status.toLowerCase()}.`);
            }
          });
      }

      setupHeaderScrollEffect();
      startHomeRealtime();
      loadProducts();
