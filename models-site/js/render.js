/*
 * Shared roster rendering and city handling.
 *
 * One source for two runtimes: browsers load this as a classic script
 * (window.PhotoczaroRender) and the Pages Functions import it, so the
 * server-rendered roster/profile HTML that crawlers see is exactly what the
 * client would build. Text that has a translation carries a data-i18n key
 * with the English copy as its content; js/i18n.js swaps it on load, and the
 * client passes a real translator into `t` so freshly rendered markup is
 * already translated.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PhotoczaroRender = api;
})(typeof self !== "undefined" ? self : this, function () {
  /* ---------- Cities ---------- */
  const UAE_CITIES = ["Dubai", "Abu Dhabi", "Al Ain", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];
  const squash = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const CITY_BY_KEY = {};
  UAE_CITIES.forEach((c) => { CITY_BY_KEY[squash(c)] = c; });
  Object.assign(CITY_BY_KEY, {
    abudabi: "Abu Dhabi", abudhabi: "Abu Dhabi", abudhabicity: "Abu Dhabi",
    dubayy: "Dubai", dubay: "Dubai", dubaicity: "Dubai",
    sharjha: "Sharjah", sharja: "Sharjah",
    uaq: "Umm Al Quwain", ummalqaiwain: "Umm Al Quwain", ummalquaiwain: "Umm Al Quwain",
    rak: "Ras Al Khaimah", rasalkhaimah: "Ras Al Khaimah", rasalkhaima: "Ras Al Khaimah",
    fujeirah: "Fujairah", alfujairah: "Fujairah", alain: "Al Ain",
  });

  /* "Dubaí , UAE" -> "Dubai"; anything that is not a UAE city -> "". */
  function canonicalCity(value) {
    const first = String(value || "").split(",")[0];
    return CITY_BY_KEY[squash(first)] || "";
  }
  /* Canonical stored form: "Dubai, UAE". Unknown text is only tidied. */
  function canonicalLocation(value) {
    const city = canonicalCity(value);
    if (city) return city + ", UAE";
    return String(value || "").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  }
  const cityKey = (city) => "city." + squash(city);

  /* ---------- Small helpers ---------- */
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tidy = (s) => {
    const v = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
    return v ? v.charAt(0).toUpperCase() + v.slice(1) : v;
  };
  // A real value is anything non-blank, including the number 0 (which a plain
  // truthiness test would wrongly treat as "not provided").
  const hasValue = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  const list = (arr) => (Array.isArray(arr) ? arr : []).map(tidy).filter(Boolean);
  const initialsOf = (name) => String(name || "").split(" ").filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const CATEGORY_FALLBACK = { women: "Women", men: "Men", commercial: "Commercial", "editorial-fashion": "Editorial / Fashion", beauty: "Beauty", fitness: "Fitness" };

  /* Default translator for server-side rendering: English fallbacks. */
  const identityT = (key, fallback) => fallback;

  /* ---------- Visiting models ---------- */
  /* A model is either based in the UAE (the default) or visiting for a dated
     window. UAE time is UTC+4 all year, so "today" is computed from that. */
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const todayUae = () => new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  /* { from, to } while the visit has not ended; null for residents, bad dates
     and visits that are over. */
  function visitInfo(m, today) {
    if (!m || m.presence !== "visiting") return null;
    const from = String(m.visitFrom || ""), to = String(m.visitTo || "");
    if (!ISO_DAY.test(from) || !ISO_DAY.test(to) || to < from) return null;
    return to < (today || todayUae()) ? null : { from, to };
  }
  /* "12 to 25 Jan" in the page language (digits stay Latin in Arabic). */
  function visitDates(v, lang) {
    const loc = !lang || lang === "en" ? "en-GB" : lang === "ar" ? "ar-AE-u-nu-latn" : lang;
    const d = (iso) => new Date(iso + "T00:00:00Z");
    try {
      const f = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", timeZone: "UTC" });
      if (v.from === v.to) return f.format(d(v.from));
      // Same month: "21-29 Dec". Different months (even across New Year): "28 Dec - 4 Jan", no years, to keep the badge short.
      if (v.from.slice(0, 7) === v.to.slice(0, 7) && typeof f.formatRange === "function") return f.formatRange(d(v.from), d(v.to));
      // Non-breaking spaces keep each date (and the dash) together if the line has to wrap.
      return (f.format(d(v.from)) + " –").replace(/ /g, "\u00A0") + " " + f.format(d(v.to)).replace(/ /g, "\u00A0");
    } catch (e) { return v.from + " - " + v.to; }
  }
  const pageLang = (opts) => (opts && opts.lang) || (typeof document !== "undefined" && document.documentElement && document.documentElement.lang) || "en";

  function cityLabel(m, t) {
    const city = canonicalCity(m.location);
    if (city) return `<span data-i18n="${cityKey(city)}">${esc(t(cityKey(city), city))}</span>`;
    return esc(String(m.location || "").split(",")[0].trim());
  }

  /* alt text states the actual subject and city, never a blanket "Dubai model". */
  function altAttrs(m, kind, n, t) {
    const city = canonicalCity(m.location) || "UAE";
    const keys = { based: visitInfo(m) ? "alt.modelVisiting" : "alt.modelBasedIn", front: "alt.fullFront", side: "alt.fullSide", photo: "alt.portfolioPhoto" };
    const fallbacks = {
      based: "{name}, model based in {city}",
      front: "{name}, full-length front photo",
      side: "{name}, full-length side photo",
      photo: "{name}, portfolio photo {n}",
    };
    const text = String(t(keys[kind], kind === "based" && visitInfo(m) ? "{name}, model visiting {city}" : fallbacks[kind]))
      .replace("{name}", m.name).replace("{city}", t(cityKey(city), city)).replace("{n}", String(n || ""));
    const vars = JSON.stringify({ name: m.name, city, n: n || "" });
    return `alt="${esc(text)}" data-i18n-alt="${keys[kind]}" data-alt-vars="${esc(vars)}"`;
  }

  /* ---------- Responsive images ----------
     Every photo has an "image set": WebP versions at several widths, named by
     a hash of the photo's bytes so a replaced photograph always gets new URLs
     (and unchanged ones stay cacheable for a year):
         <key without extension>.<hash>-<width>.webp
     The model record stores imageSets[key] = { v: hash, w, h, widths: [...] }
     (source width/height after rotation). The browser picks a version from
     srcset + sizes; nothing is chosen in JavaScript. Photos without a set fall
     back to the older -1200/-600 pair, then to the file itself. */
  const variantKey = (key, v, w) => {
    const base = String(key).replace(/\.[^./]+$/, "");
    // Keys of new uploads already end in the hash ("headshot.1fb1d1a2.webp"); don't repeat it.
    return (base.endsWith("." + v) ? base : base + "." + v) + "-" + w + ".webp";
  };
  const setFor = (m, key) => (m && m.imageSets && key && m.imageSets[key]) || null;
  const validSet = (set) => set && /^[0-9a-f]{8}$/.test(set.v || "") && Array.isArray(set.widths) && set.widths.length > 0;

  function srcAttrs(key, sizes, set) {
    if (validSet(set)) {
      const widths = set.widths.slice().sort((a, b) => a - b);
      const url = (w) => "/media/" + esc(variantKey(key, set.v, w));
      const pick = widths.filter((w) => w <= 960).pop() || widths[0];
      // Intrinsic size of the default (src) file lets the browser reserve the
      // right aspect ratio before it loads.
      const dims = set.w && set.h ? ` width="${pick}" height="${Math.round((pick * set.h) / set.w)}"` : "";
      return `src="${url(pick)}" srcset="${widths.map((w) => url(w) + " " + w + "w").join(", ")}" sizes="${esc(sizes)}"${dims}`;
    }
    const src = "/media/" + esc(key);
    if (!/-1200\.webp$/.test(key)) return `src="${src}"`;
    const small = "/media/" + esc(key.replace(/-1200\.webp$/, "-600.webp"));
    return `src="${src}" srcset="${small} 600w, ${src} 1200w" sizes="${esc(sizes)}"`;
  }

  /* A single URL for places that need one file (OG image, shortlist
     thumbnail): the smallest version that is at least minWidth wide. */
  function imageUrl(m, key, minWidth) {
    const set = setFor(m, key);
    if (!validSet(set)) return key ? "/media/" + key : "";
    const widths = set.widths.slice().sort((a, b) => a - b);
    const w = widths.find((x) => x >= (minWidth || 0)) || widths[widths.length - 1];
    return "/media/" + variantKey(key, set.v, w);
  }
  /* sizes hints, measured from the real layouts at 360/390/430/768/1440px
     (displayed CSS widths): roster grid, 4-up home + related grids, the large
     first tile on the home grid, the profile hero and the profile gallery. */
  const CARD_SIZES = "(max-width: 600px) calc(50vw - 24px), (max-width: 1100px) calc(50vw - 42px), 292px";
  const GRID_SIZES = "(max-width: 600px) calc(50vw - 18px), (max-width: 1100px) calc(50vw - 26px), 262px";
  const FEATURED_SIZES = "(max-width: 560px) calc(50vw - 18px), (max-width: 1100px) calc(100vw - 34px), 543px";
  const HERO_SIZES = "(max-width: 880px) calc(100vw - 24px), min(50vw - 36px, 683px)";
  const GALLERY_SIZES = "(max-width: 880px) calc(50vw - 20px), min(31vw, 449px)";

  /* ---------- Cards ---------- */
  function mediaHtml(m, t, sizes, priority) {
    t = t || identityT;
    if (m.images && m.images.headshot) {
      return `<img ${srcAttrs(m.images.headshot, sizes || CARD_SIZES, setFor(m, m.images.headshot))} ${altAttrs(m, "based", 0, t)} ${priority === "high" ? 'loading="eager" fetchpriority="high"' : priority === "eager" ? 'loading="eager"' : 'loading="lazy"'} decoding="async">`;
    }
    return `<span class="initials">${esc(initialsOf(m.name))}</span>`;
  }

  /* opts: { t, path, showHeight, simple } */
  function cardHtml(m, opts) {
    opts = opts || {};
    const t = opts.t || identityT;
    const path = opts.path || ((p) => p);
    const cat = m.categories[0];
    const catKey = "category." + cat;
    const meta = [`<span data-i18n="${catKey}">${esc(t(catKey, CATEGORY_FALLBACK[cat] || ""))}</span>`, cityLabel(m, t)];
    if (opts.showHeight && m.height) meta.push(esc(m.height));
    const badge = opts.simple ? "" : m.sample
      ? `<span class="model-card-badge sample-badge" data-i18n="badge.sampleProfile">${esc(t("badge.sampleProfile", "Sample profile"))}</span>`
      : m.newFace ? `<span class="model-card-badge" data-i18n="badge.newFace">${esc(t("badge.newFace", "New Face"))}</span>` : "";
    const heart = opts.simple ? "" : `<button class="model-card-shortlist" data-shortlist-toggle="${esc(m.slug)}" aria-pressed="false" data-i18n-aria-label="shortlist.addAriaLabel" aria-label="${esc(t("shortlist.addAriaLabel", "Add to shortlist"))}" onclick="event.preventDefault();window.PhotoczaroShortlist.toggle('${esc(m.slug)}')">♡</button>`;
    const overlay = opts.simple ? "" : `<div class="model-card-overlay"><span class="model-card-name">${esc(m.name)}</span></div>`;
    return `
      <a href="${esc(path("/models/" + m.slug))}" class="model-card">
        <div class="model-card-media" style="--card-a:${esc(m.swatch[0])};--card-b:${esc(m.swatch[1])}${/^\d{1,3}% \d{1,3}%$/.test(m.cardFocus || "") ? ";--card-pos:" + m.cardFocus : ""}">
          ${mediaHtml(m, t, opts.sizes || null, opts.priority)}${badge}${heart}${overlay}
        </div>
        <div class="model-card-info">
          <h2>${esc(m.name)}</h2>
          <div class="model-card-meta">${meta.join(" · ")}</div>
          ${visitInfo(m) ? `<div class="model-card-visit"><span data-i18n="visit.badge" data-i18n-vars="${esc(JSON.stringify({ dates: visitDates(visitInfo(m), pageLang(opts)) }))}">${esc(t("visit.badge", "Visiting {dates}").replace("{dates}", visitDates(visitInfo(m), pageLang(opts))))}</span></div>` : ""}
        </div>
      </a>`;
  }

  /* On the roster page the first cards are what a phone shows without
     scrolling: they load eagerly (the first two at high priority). Elsewhere
     (home, related models) everything stays lazy so the main photo of the page
     is not competing with them. */
  function gridHtml(models, opts) {
    const above = opts && opts.aboveFold;
    // The home grid enlarges its first tile when there are 5+ cards (see the
    // #home-model-grid rule in css/style.css), so that one gets its own hint.
    const featured = opts && opts.firstSizes && models.length >= 5;
    return models.map((m, i) => cardHtml(m, Object.assign({}, opts, featured && i === 0 ? { sizes: opts.firstSizes } : {}, above && i < 2 ? { priority: "high" } : above && i < 4 ? { priority: "eager" } : {}))).join("");
  }

  /* ---------- Filtering ---------- */
  function filterModels(models, f) {
    f = f || {};
    let out = models.filter((m) => m.status === "active");
    if (f.category) out = out.filter((m) => m.categories.includes(f.category));
    if (f.subcategory) out = out.filter((m) => m.subcategories.includes(f.subcategory));
    if (f.location) out = out.filter((m) => canonicalCity(m.location) === canonicalCity(f.location));
    if (f.presence === "visiting") out = out.filter((m) => visitInfo(m));
    else if (f.presence === "resident") out = out.filter((m) => !visitInfo(m));
    if (f.newFace) out = out.filter((m) => m.newFace);
    if (f.height) {
      const [min, max] = String(f.height).split("-").map(Number);
      out = out.filter((m) => { const cm = parseInt(m.height, 10); return cm >= min && cm <= max; });
    }
    return out.sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999));
  }
  /* The location filter lists every emirate, in a fixed order, whether or not
     anyone is published there yet. */
  function cityOptions() {
    return UAE_CITIES.slice();
  }
  function locationOptionsHtml(models, selected, t) {
    t = t || identityT;
    const sel = canonicalCity(selected);
    return `<option value="" data-i18n="models.allLocations">${esc(t("models.allLocations", "All Locations"))}</option>` +
      cityOptions(models).map((c) => `<option value="${esc(c)}" data-i18n="${cityKey(c)}"${c === sel ? " selected" : ""}>${esc(t(cityKey(c), c))}</option>`).join("");
  }
  /* The roster has no male profiles at all (as opposed to filters that merely exclude them). */
  const noMalesPublished = (models) => !models.some((m) => m.status === "active" && m.categories.includes("men"));

  function countHtml(n, t) {
    t = t || identityT;
    return `${n} ${t(n === 1 ? "filters.countSingular" : "filters.countPlural", n === 1 ? "model" : "models")}`;
  }

  /* ---------- Profile copy (one source for title, description and intro) ---------- */
  const slugOf = (v) => String(v == null ? "" : v).toLowerCase().replace(/[^a-z0-9]+/g, "");
  const fillTpl = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  const upFirst = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  /* Controlled vocabulary (hair, eyes, languages, skills): a translated word
     where the dictionary has one, otherwise the stored text unchanged. */
  function vocabHtml(kind, value, t) {
    const key = "vocab." + kind + "." + slugOf(value);
    return `<span data-i18n="${key}">${esc(t(key, value))}</span>`;
  }
  function unitHtml(unit, t) {
    return `<span data-i18n="vocab.unit.${unit}">${esc(t("vocab.unit." + unit, unit))}</span>`;
  }
  /* "165 cm" -> number plus a translated unit; anything else is left alone. */
  function lengthHtml(value, t) {
    const m = /^(\d+(?:\.\d+)?)\s*(cm|in)$/i.exec(String(value || "").trim());
    return m ? `${esc(m[1])} ${unitHtml(m[2].toLowerCase(), t)}` : esc(value);
  }

  /* Returns { title, description, intro } in the page's language. Built from
     the profile's own facts and the locale dictionary; nothing is invented. */
  function profileMeta(model, t, lang) {
    t = t || identityT;
    const gender = (model.categories || [])[0] === "men" ? "men" : "women";
    const city = canonicalCity(model.location);
    const cityName = city ? t(cityKey(city), city) : String(model.location || "").split(",")[0].trim() || "UAE";
    const word = (kind, v, lower) => { const w = t("vocab." + kind + "." + slugOf(v), tidy(v)); return lower ? w.toLowerCase() : w; };
    const lc = lang && lang !== "en";
    const sep = lang === "ar" ? "، " : ", ";
    const base = { name: model.name, city: cityName };
    const visit = visitInfo(model);
    const intro = visit
      ? fillTpl(t("meta.intro.visiting." + gender, gender === "men" ? "{name} is a male model visiting {city}, UAE ({dates})." : "{name} is a female model visiting {city}, UAE ({dates})."), Object.assign({ dates: visitDates(visit, lang) }, base))
      : fillTpl(t("meta.intro." + gender, gender === "men" ? "{name} is a male model based in {city}, UAE." : "{name} is a female model based in {city}, UAE."), base);
    const title = fillTpl(t("meta.title." + gender, gender === "men" ? "{name}, male model in {city} | Photoczaro Models" : "{name}, female model in {city} | Photoczaro Models"), base);
    const stats = [];
    const hm = /^(\d+(?:\.\d+)?)\s*(cm|in)$/i.exec(String(model.height || "").trim());
    if (hm) stats.push(fillTpl(t("meta.height", "{v}"), { v: hm[1] + " " + t("vocab.unit." + hm[2].toLowerCase(), hm[2].toLowerCase()) }));
    else if (model.height) stats.push(fillTpl(t("meta.height", "{v}"), { v: String(model.height) }));
    if (model.hair) stats.push(fillTpl(t("meta.hair", "{v} hair"), { v: word("hair", model.hair, true) }));
    if (model.eyes) stats.push(fillTpl(t("meta.eyes", "{v} eyes"), { v: word("eye", model.eyes, true) }));
    const statsText = stats.length ? upFirst(stats.join(sep)) + "." : "";
    const langs = list(model.languages).map((v) => word("lang", v, lc));
    const skills = list(model.skills).map((v) => word("skill", v, lc));
    const langText = langs.length ? fillTpl(t("meta.languages", "Speaks {list}."), { list: langs.join(sep) }) : "";
    const skillText = skills.length ? fillTpl(t("meta.skills", "Skills: {list}."), { list: skills.join(sep) }) : "";
    const newText = model.newFace ? t("meta.newFace", "New face.") : "";
    const cta = t("meta.cta", "Book through Photoczaro Models.");
    /* Keep the description inside the ~160 characters search results show,
       by dropping whole optional sentences (skills, then languages, then the
       "new face" note) rather than cutting one off mid-sentence. */
    const DESC_MAX = 160;
    const compose = (parts) => parts.filter(Boolean).join(" ");
    const attempts = [
      [intro, statsText, newText, langText, skillText, cta],
      [intro, statsText, newText, langText, cta],
      [intro, statsText, newText, cta],
      [intro, statsText, cta],
      [intro, cta],
    ];
    let description = "";
    for (const parts of attempts) {
      description = compose(parts);
      if (description.length <= DESC_MAX) break;
    }
    if (description.length > DESC_MAX) description = description.slice(0, DESC_MAX - 1).replace(/[\s,;:·.-]+\S*$/, "") + ".";
    return { title: title.length > 60 ? title.replace(/\s*\|\s*Photoczaro Models$/, "") : title, description, intro: [intro, statsText, langText, skillText].filter(Boolean).join(" ") };
  }

  /* ---------- Profile ---------- */
  /* opts: { t, path, models } ; returns the markup for #profile-root */
  function profileHtml(model, opts) {
    opts = opts || {};
    const t = opts.t || identityT;
    const path = opts.path || ((p) => p);
    const tx = (key, fb) => `<span data-i18n="${key}">${esc(t(key, fb))}</span>`;
    const cat = model.categories[0];
    const subs = (model.subcategories || []).map((s) => `<span class="profile-tag" data-i18n="category.${esc(s)}">${esc(t("category." + s, CATEGORY_FALLBACK[s] || s))}</span>`).join("");
    const icon = (id) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="/images/icons-v1.svg#${id}"></use></svg>`;
    const stat = (id, key, fb, value) => `<div class="profile-stat"><dt>${icon(id)}<span data-i18n="${key}">${esc(t(key, fb))}</span></dt><dd>${value}</dd></div>`;
    const dash = (s) => (s ? esc(s) : "–");
  /* Height is shown on its own; below it each body measurement is listed
     separately: bust / waist / hips for women, chest / waist / neck / sleeve /
     inseam for men. Older profiles with only the combined "81-61-88 cm" text
     fall back to that. */
  const MEASURE_FIELDS = { women: ["bust", "waist", "hips"], men: ["chest", "waist", "neck", "sleeve", "inseam"] };
  const MEASURE_LABELS = { bust: "Bust", waist: "Waist", hips: "Hips", chest: "Chest", neck: "Neck", sleeve: "Sleeve", inseam: "Inseam" };
  const measureStats = (model, cat) => {
    const fields = MEASURE_FIELDS[cat] || MEASURE_FIELDS.women;
    const unit = model.measurementUnit === "in" ? "in" : "cm";
    const sizeRow = (key, fb, size, system) => {
      const v = String(size || "").trim();
      if (!v) return "";
      const text = system === "SML" ? v : system === "WAIST_IN" ? v + " in" : v + (system ? " " + system : "");
      return stat("i-ruler", key, fb, esc(text));
    };
    const sizes = [
      sizeRow("profile.shoe", "Shoe size", model.shoeSize, model.shoeSystem),
      cat === "men" ? sizeRow("profile.clothing", "Clothing size", model.clothingSize, model.clothingSystem) : sizeRow("profile.dress", "Dress size", model.clothingSize, model.clothingSystem),
      sizeRow("profile.trouser", "Trouser size", model.trouserSize, model.trouserSystem),
    ].filter(Boolean);
    const rows = fields.filter((f) => hasValue(model[f])).map((f) =>
      stat("i-ruler", "profile." + f, MEASURE_LABELS[f], esc(String(model[f]).trim()) + " " + unitHtml(unit, t)));
    const all = rows.concat(sizes);
    if (rows.length) return all.join("\n          ");
    return [stat("i-ruler", "profile.measurements", "Measurements", model.measurements ? esc(model.measurements).replace(/\s*(cm|in)$/i, (m, u) => " " + unitHtml(u.toLowerCase(), t)) : "–")].concat(sizes).join("\n          ");
  };


    const shots = [];
    if (model.images?.fullFront) shots.push({ src: model.images.fullFront, kind: "front" });
    if (model.images?.fullSide) shots.push({ src: model.images.fullSide, kind: "side" });
    (model.images?.gallery || []).forEach((src) => shots.push({ src, kind: "photo" }));
    const gallery = shots.length
      ? `<div class="profile-gallery">${shots.map((s, i) => `<div class="model-card-media" style="--card-a:${esc(model.swatch[0])};--card-b:${esc(model.swatch[1])}"><img ${srcAttrs(s.src, GALLERY_SIZES, setFor(model, s.src))} ${altAttrs(model, s.kind, i + 1, t)} loading="lazy" decoding="async"></div>`).join("")}</div>`
      : `<p class="form-note gallery-note" data-i18n="profile.noPhotos">${esc(t("profile.noPhotos", "More photographs are available on request."))}</p>`;

    const related = (opts.models || []).filter((m) => m.slug !== model.slug && m.categories.some((c) => model.categories.includes(c))).slice(0, 4);
    const relatedHtml = related.length ? `
    <section class="section related-models reveal visible" id="related-section" style="border-top:1px solid rgba(255,255,255,0.08);">
      <div class="section-head"><span class="eyebrow" data-i18n="profile.related">${esc(t("profile.related", "Related"))}</span><h2 style="font-size:1.8rem;" data-i18n="profile.similarModels">${esc(t("profile.similarModels", "Similar models"))}</h2></div>
      <div class="model-grid" id="related-grid">${gridHtml(related, { t, path, simple: true, sizes: GRID_SIZES })}</div>
    </section>` : "";

    const mainLoc = cityLabel(model, t);
    const loc = canonicalCity(model.location) ? `${mainLoc}, <span data-i18n="country.uae">${esc(t("country.uae", "UAE"))}</span>` : esc(model.location);
    const langs = list(model.languages).map((v) => vocabHtml("lang", v, t)).join(", ");
    const skills = list(model.skills).map((v) => vocabHtml("skill", v, t)).join(", ");

    return `
    <div class="breadcrumbs"><a href="${path("/").startsWith("/ar") ? path("/") : "/"}" data-i18n="a11y.home">${esc(t("a11y.home", "Home"))}</a><span>/</span><a href="models" data-i18n="nav.allModels">${esc(t("nav.allModels", "All Models"))}</a><span>/</span><span>${esc(model.name)}</span></div>
    ${model.sample ? `<div class="profile-sample-notice"><strong data-i18n="profile.sampleStrong">${esc(t("profile.sampleStrong", "Sample profile."))}</strong> <span data-i18n="profile.sampleBody">${esc(t("profile.sampleBody", "Shown for demonstration only. Not a real person and not available for booking."))}</span></div>` : ""}
    <section class="profile-hero" style="margin-top:24px;">
      <div class="profile-media" style="--card-a:${esc(model.swatch[0])};--card-b:${esc(model.swatch[1])}">
        ${mediaHtml(model, t, HERO_SIZES, "high")}
      </div>
      <div class="profile-info">
        <span class="eyebrow"><span data-i18n="category.${esc(cat)}">${esc(t("category." + cat, CATEGORY_FALLBACK[cat] || ""))}</span>${model.newFace ? ` · <span data-i18n="badge.newFace">${esc(t("badge.newFace", "New Face"))}</span>` : ""}</span>
        <h1>${esc(model.name)}</h1>
        <p class="profile-intro">${esc(profileMeta(model, t, opts.lang).intro)}</p>
        ${hasValue(model.bio) ? `<p class="profile-bio" lang="en">${esc(String(model.bio).trim())}</p>` : ""}
        <div class="profile-tags">${subs}</div>
        <dl class="profile-stats">
          ${visitInfo(model)
            ? stat("i-pin", "profile.visiting", "Visiting the UAE", `${loc} · ${esc(visitDates(visitInfo(model), pageLang(opts)))}`)
            : stat("i-pin", "profile.location", "Location", loc)}
          ${stat("i-ruler", "profile.height", "Height", model.height ? lengthHtml(model.height, t) : "–")}
          ${measureStats(model, cat)}
          ${model.hair || model.eyes ? stat("i-eye", "profile.hairEyes", "Hair / Eyes", `${model.hair ? vocabHtml("hair", tidy(model.hair), t) : "–"} / ${model.eyes ? vocabHtml("eye", tidy(model.eyes), t) : "–"}`) : ""}
          ${langs ? stat("i-globe", "profile.languages", "Languages", langs) : ""}
          ${skills ? stat("i-star", "profile.skills", "Skills", skills) : ""}
        </dl>
        <div class="profile-actions">
          <a href="book-talent?models=${esc(model.slug)}" class="cta-btn cta-btn-primary" data-i18n="profile.checkAvailability">${esc(t("profile.checkAvailability", "Check Availability"))}</a>
          <button class="cta-btn" data-shortlist-toggle="${esc(model.slug)}" aria-pressed="false" onclick="window.PhotoczaroShortlist.toggle('${esc(model.slug)}')" data-i18n="profile.addToBookingDeck">${esc(t("profile.addToBookingDeck", "Add to Booking Deck"))}</button>
          <button class="cta-btn" id="share-profile" type="button"><span class="share-label">${icon("i-share")}<span data-i18n="profile.share">${esc(t("profile.share", "Share"))}</span></span></button>
        </div>
      </div>
    </section>

    <section class="section reveal visible">
      <div class="section-head"><span class="eyebrow" data-i18n="profile.digitals">${esc(t("profile.digitals", "Digitals"))}</span><h2 style="font-size:1.8rem;" data-i18n="profile.portfolio">${esc(t("profile.portfolio", "Portfolio"))}</h2></div>
      ${gallery}
    </section>
    ${relatedHtml}`;
  }

  return {
    UAE_CITIES, canonicalCity, canonicalLocation, cityKey, esc, tidy,
    mediaHtml, cardHtml, gridHtml, profileHtml, imageUrl, variantKey, GRID_SIZES, FEATURED_SIZES,
    visitInfo, visitDates, todayUae,
    profileMeta, filterModels, cityOptions, locationOptionsHtml, noMalesPublished, countHtml,
  };
});
