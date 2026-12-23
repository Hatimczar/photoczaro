/*
 * Serves model.html for /models/:slug (and the /fr|ru|es|cs|ar/ variants)
 * with the model's own title, description and headshot written into the
 * <head>. Link-preview crawlers (WhatsApp, iMessage, Slack, Facebook, X)
 * don't run JavaScript, so the client-side meta updates in model.html never
 * reach them; without this they'd all show the generic site image.
 * Unknown or unpublished slugs get the plain template as a real 404 with
 * noindex, so search engines drop them.
 */
import Render from "../../js/render.js";
import { profileDescription, profileJsonLd } from "./profile-seo.js";
import { toPublicModel, loadPublishedModels } from "./public-model.js";
import { fetchTemplate, finish, edgeCached } from "./pages.js";
import { translateResponse, getTranslator } from "./i18n-server.js";

const LANGS = ["fr", "ru", "es", "cs", "ar"];
const ORIGIN = "https://models.photoczaro.com";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/* Relative nav links in model.html resolve through a document.write <base>,
   which browsers honour but crawlers reading the raw HTML do not: they ask for
   /models/about, /models/book-talent?models=x and so on, which would 404 as
   unknown profile slugs. These names are site pages, never profile slugs, so
   send them to the real page (Functions run before _redirects, so this cannot
   live there). */
const PAGE_SLUGS = ["about", "apply", "contact", "book-talent", "booking-terms", "application-terms", "privacy-policy", "models"];

export function renderModelPage(context, lang, slug) {
  if (PAGE_SLUGS.includes(slug)) {
    const url = new URL(context.request.url);
    const prefix = lang ? "/" + lang : "";
    return Response.redirect(`${url.origin}${prefix}/${slug}${url.search}`, 301);
  }
  return edgeCached(context, () => buildModelPage(context, lang, slug));
}

async function buildModelPage({ request, env }, lang, slug) {
  const template = await fetchTemplate({ request, env }, "/model");

  let record = null;
  if (env.ROSTER_KV && slug && /^[a-z0-9-]+$/.test(slug)) {
    record = await env.ROSTER_KV.get(`model:${slug}`, { type: "json" });
  }
  // An address retired by a name correction redirects to the current one.
  if (!record && env.ROSTER_KV && slug && /^[a-z0-9-]+$/.test(slug)) {
    const moved = await env.ROSTER_KV.get(`alias:${slug}`);
    if (moved) {
      const url = new URL(request.url);
      return Response.redirect(`${url.origin}${lang && LANGS.includes(lang) ? `/${lang}` : ""}/models/${moved}${url.search}`, 301);
    }
  }
  // A visiting model whose stay has ended is off the public roster (see loadPublishedModels).
  if (!record || !record.published || record.archived || (record.presence === "visiting" && !Render.visitInfo(record))) {
    // Unknown or unpublished profile: a real 404 that search engines drop,
    // instead of the template answering 200 with an empty page.
    const gone = new HTMLRewriter()
      .on('meta[name="robots"]', { element(el) { el.setAttribute("content", "noindex, nofollow"); } })
      .transform(template);
    return finish(gone, 404);
  }

  const model = toPublicModel(record);
  const prefix = lang && LANGS.includes(lang) ? `/${lang}` : "";
  const canonical = `${ORIGIN}${prefix}/models/${model.slug}`;
  // English keeps the editor-written title and description; every other
  // language gets copy built from the profile's own facts in that language
  // (right city, translated vocabulary), so titles, descriptions, social
  // cards, structured data and the visible intro all come from one source.
  const tx = await getTranslator({ request, env }, lang);
  const isEn = !lang || !LANGS.includes(lang);
  const meta = Render.profileMeta(model, (k, fb) => tx(k, fb), isEn ? "en" : lang);
  const title = isEn ? (model.seoTitle || `${model.name} | Photoczaro Models Dubai`) : meta.title;
  const description = isEn ? profileDescription(model) : meta.description;
  // Social/schema image: a ~1200px content-hashed version, not the full-size original.
  const image = model.images?.headshot ? `${ORIGIN}${Render.imageUrl(model, model.images.headshot, 1200)}` : null;

  const setContent = (value) => ({ element(el) { el.setAttribute("content", value); } });
  const setHref = (value) => ({ element(el) { el.setAttribute("href", value); } });

  // The profile body itself is rendered here too, so crawlers and no-JS
  // visitors get the model's details, photographs and related profiles.
  const roster = await loadPublishedModels(env);
  const body = Render.profileHtml(model, { path: (p) => `${prefix}${p}`, models: roster, t: (k, fb) => tx(k, fb), lang: isEn ? "en" : lang });

  let rewriter = new HTMLRewriter()
    .on("#profile-root", {
      element(el) {
        el.setInnerContent(body, { html: true });
        el.setAttribute("data-ssr", "1");
        el.setAttribute("data-share-url", canonical);
        el.setAttribute("data-share-title", title);
      },
    })
    .on("title", { element(el) { el.setInnerContent(title); } })
    .on("#page-description", setContent(description))
    .on("#page-canonical", setHref(canonical))
    .on("#page-og-title", setContent(title))
    .on("#page-og-description", setContent(description))
    .on("#page-og-url", setContent(canonical))
    .on("#page-twitter-title", setContent(title))
    .on("#page-twitter-description", setContent(description))
    .on("head", { element(el) { el.append(`<script type="application/ld+json">${profileJsonLd(model, canonical, image, { lang: isEn ? "en" : lang, prefix, title, description, home: tx("a11y.home", "Home"), models: tx("nav.models", "Models") })}</script>`, { html: true }); } });

  for (const code of ["en", "fr", "ru", "es", "cs", "ar", "x-default"]) {
    const p = code === "x-default" || code === "en" ? "" : `/${code}`;
    rewriter = rewriter.on(`#hreflang-${code}`, setHref(`${ORIGIN}${p}/models/${model.slug}`));
  }

  if (image) {
    rewriter = rewriter
      .on('meta[property="og:image"]', {
        element(el) {
          el.setAttribute("content", image);
        },
      })
      // The template carries the generic alt text; a profile's own photo gets the model's name.
      .on('meta[property="og:image:alt"]', setContent(model.name))
      // Real dimensions are unknown, and the template's 1200x630 would be wrong.
      .on('meta[property="og:image:width"]', { element(el) { el.remove(); } })
      .on('meta[property="og:image:height"]', { element(el) { el.remove(); } })
      .on('meta[name="twitter:image"]', setContent(image));
  }

  return finish(await translateResponse({ request, env }, rewriter.transform(template), prefix ? lang : ""), 200);
}
