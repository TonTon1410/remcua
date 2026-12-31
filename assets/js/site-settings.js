(function () {
  const defaultCategories = Object.freeze(["Rèm hội trường", "Rèm vải", "Rèm cầu vồng", "Rèm cuốn"]);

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
      categories: categories.length ? categories : [...defaultCategories],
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
    normalize,
    readLegacySettings,
  });
})();
