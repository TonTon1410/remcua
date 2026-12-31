(function () {
  const defaultCategories = Object.freeze(["Rèm hội trường", "Rèm vải", "Rèm cầu vồng", "Rèm cuốn"]);
  const defaultHeroBackgroundUrl = "https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1600&q=80";
  const defaultHeroSettings = Object.freeze({
    brand_tagline: "Sang trọng • Bền bỉ • Tinh tế",
    hero_background_url: defaultHeroBackgroundUrl,
    hero_background_opacity: 25,
    hero_badge: "Tư vấn & Đo đạc tận nơi tại TP.HCM",
    hero_title_main: "Nâng Tầm Không Gian Với",
    hero_title_highlight: "Rèm Cửa Việt Mỹ",
    hero_description: "Chuyên thiết kế, may đo và thi công rèm hội trường, rèm vải 2 lớp, rèm cầu vồng và rèm cuốn cao cấp. Cam kết chất lượng chuẩn chỉnh, giá tại xưởng.",
    hero_primary_text: "Xem Các Mẫu Rèm",
    hero_primary_link: "#san-pham",
    hero_secondary_text: "Chat Zalo Báo Giá Ngay",
    hero_secondary_link: "https://zalo.me/0399744700",
  });

  function normalizeLink(value, fallback) {
    if (typeof value !== "string") return fallback;
    const link = value.trim();
    return /^(https?:\/\/|tel:|mailto:|#)[^\s]*$/i.test(link) ? link : fallback;
  }

  function parseArray(storageKey) {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "null");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function normalize(settings) {
    const value = settings && typeof settings === "object" ? settings : {};
    const categories = Array.isArray(value.categories)
      ? value.categories.filter((category) => typeof category === "string" && category.trim())
      : [];
    const displayMode = ["newest", "featured", "random"].includes(value.display_mode)
      ? value.display_mode
      : "newest";
    return {
      logo_url: typeof value.logo_url === "string" && value.logo_url ? value.logo_url : null,
      brand_tagline: typeof value.brand_tagline === "string" ? value.brand_tagline : defaultHeroSettings.brand_tagline,
      hero_background_url: value.hero_background_url === null
        ? null
        : typeof value.hero_background_url === "string" && value.hero_background_url
          ? value.hero_background_url
          : defaultHeroSettings.hero_background_url,
      hero_background_opacity: Number.isFinite(Number(value.hero_background_opacity))
        ? Math.min(100, Math.max(0, Number(value.hero_background_opacity)))
        : defaultHeroSettings.hero_background_opacity,
      hero_badge: typeof value.hero_badge === "string" ? value.hero_badge : defaultHeroSettings.hero_badge,
      hero_title_main: typeof value.hero_title_main === "string" ? value.hero_title_main : defaultHeroSettings.hero_title_main,
      hero_title_highlight: typeof value.hero_title_highlight === "string" ? value.hero_title_highlight : defaultHeroSettings.hero_title_highlight,
      hero_description: typeof value.hero_description === "string" ? value.hero_description : defaultHeroSettings.hero_description,
      hero_primary_text: typeof value.hero_primary_text === "string" ? value.hero_primary_text : defaultHeroSettings.hero_primary_text,
      hero_primary_link: normalizeLink(value.hero_primary_link, defaultHeroSettings.hero_primary_link),
      hero_secondary_text: typeof value.hero_secondary_text === "string" ? value.hero_secondary_text : defaultHeroSettings.hero_secondary_text,
      hero_secondary_link: normalizeLink(value.hero_secondary_link, defaultHeroSettings.hero_secondary_link),
      categories: categories.length ? categories : [...defaultCategories],
      hidden_categories: Array.isArray(value.hidden_categories)
        ? value.hidden_categories.map(String).filter((category) => categories.includes(category))
        : [],
      display_mode: displayMode,
      featured: Array.isArray(value.featured) ? value.featured.map(String) : [],
      hidden: Array.isArray(value.hidden) ? value.hidden.map(String) : [],
    };
  }

  function readLegacySettings() {
    return normalize({
      logo_url: localStorage.getItem("remcua_logo"),
      categories: parseArray("remcua_categories"),
      display_mode: localStorage.getItem("remcua_display_mode"),
      featured: parseArray("remcua_featured"),
      hidden: parseArray("remcua_hidden"),
    });
  }

  window.SiteSettings = Object.freeze({
    defaultCategories,
    defaultHeroSettings,
    normalize,
    readLegacySettings,
  });
})();
