import { json } from "../../../_lib/http.js";
import { requireAccessIdentity } from "../../../_lib/admin-auth.js";
import { requireSameOrigin } from "../../../_lib/origin-check.js";
import Render from "../../../../js/render.js";
import { slugify, uniqueSlug } from "../../../_lib/slug.js";

// "published" is deliberately excluded here: it's a guarded, validated
// action of its own now (see [slug]/publish.js), not one field among many
// in a bulk save.
const EDITABLE_FIELDS = [
  "name", "status", "categories", "subcategories", "newFace", "featured",
  "location", "presence", "visitFrom", "visitTo", "height", "measurementUnit", "bust", "waist", "hips", "neck", "chest",
  "sleeve", "inseam", "measurements",
  "shoeSize", "shoeSystem", "clothingSize", "clothingSystem", "trouserSize", "trouserSystem", "hair", "eyes", "languages", "skills",
  "displayOrder", "swatch", "seoTitle", "seoDescription",
];

export async function onRequestGet({ request, env, params }) {
  if (!(await requireAccessIdentity(request))) return json({ error: "Unauthorized" }, 401);
  const model = await env.ROSTER_KV?.get(`model:${params.slug}`, { type: "json" });
  if (!model) return json({ error: "Not found" }, 404);
  return json(model);
}

function pushHistory(model, entry) {
  const history = Array.isArray(model.history) ? model.history : [];
  history.push(entry);
  model.history = history.slice(-50);
}

/* The web address that matches `name`, or the current one if it already does. */
async function renamedSlug(env, current, name) {
  const base = slugify(name);
  if (!base || current === base || (current.startsWith(`${base}-`) && /^\d+$/.test(current.slice(base.length + 1)))) return current;
  const list = await env.ROSTER_KV.list({ prefix: "model:" });
  const taken = list.keys.map((k) => ({ slug: k.name.slice("model:".length) })).filter((m) => m.slug !== current);
  return uniqueSlug(base, taken);
}

/* Retires the old address: it redirects to the new one (see model-page.js),
   earlier redirects follow, and the source application points at the new slug.
   Photos keep their stored keys. */
async function moveAddress(env, from, to, model) {
  const aliases = await env.ROSTER_KV.list({ prefix: "alias:" });
  for (const k of aliases.keys) {
    if ((await env.ROSTER_KV.get(k.name)) === from) await env.ROSTER_KV.put(k.name, to);
  }
  await env.ROSTER_KV.delete(`alias:${to}`);
  await env.ROSTER_KV.put(`alias:${from}`, to);
  await env.ROSTER_KV.delete(`model:${from}`);
  if (model.sourceApplicationId && env.APPLICATIONS_KV) {
    const key = `application:${model.sourceApplicationId}`;
    const application = await env.APPLICATIONS_KV.get(key, { type: "json" });
    if (application) await env.APPLICATIONS_KV.put(key, JSON.stringify({ ...application, rosterSlug: to }));
  }
}

export async function onRequestPut({ request, env, params }) {
  if (!requireSameOrigin(request)) return json({ error: "Cross-origin request blocked." }, 403);
  const actor = await requireAccessIdentity(request);
  if (!actor) return json({ error: "Unauthorized" }, 401);
  const model = await env.ROSTER_KV?.get(`model:${params.slug}`, { type: "json" });
  if (!model) return json({ error: "Not found" }, 404);
  if (model.archived) return json({ error: "This model is archived. Restore it before editing." }, 409);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const oldName = String(model.name || "");
  if ("name" in body) {
    body.name = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!body.name) return json({ error: "Name cannot be empty." }, 400);
  }
  for (const field of EDITABLE_FIELDS) {
    if (field in body) model[field] = body[field];
  }
  // Sizes are short labels in a fixed set of sizing systems.
  const SYSTEMS = { shoeSystem: ["EU", "UK", "US"], clothingSystem: ["EU", "UK", "US", "SML"], trouserSystem: ["EU", "UK", "US", "WAIST_IN"] };
  for (const f of ["shoeSize", "clothingSize", "trouserSize"]) if (f in body) model[f] = String(body[f] || "").trim().slice(0, 12);
  for (const [f, allowed] of Object.entries(SYSTEMS)) if (f in body) model[f] = allowed.includes(body[f]) ? body[f] : "";
  // Optional one-line approved statement shown under the profile intro (English).
  if ("bio" in body) model.bio = String(body.bio || "").replace(/\s+/g, " ").trim().slice(0, 300);
  // Optional cover-crop focal point for roster cards, e.g. "66% 50%" (x y).
  if ("cardFocus" in body) {
    const v = String(body.cardFocus || "").trim();
    model.cardFocus = /^(100|\d{1,2})% (100|\d{1,2})%$/.test(v) ? v : "";
  }
  // One stored spelling per city ("Dubai, UAE"), whatever was typed, so the
  // roster's location filter and the profile pages always agree.
  if ("location" in body) model.location = Render.canonicalLocation(body.location);
  // Based in the UAE (default) or visiting for a dated stay. Dates are kept only for a visit.
  if ("presence" in body || "visitFrom" in body || "visitTo" in body) {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    model.presence = model.presence === "visiting" ? "visiting" : "resident";
    if (model.presence === "visiting") {
      if (!day.test(String(model.visitFrom || "")) || !day.test(String(model.visitTo || "")) || model.visitTo < model.visitFrom) {
        return json({ error: "A visiting model needs an arrival date and a departure date, and the departure cannot be before the arrival." }, 400);
      }
    } else {
      model.visitFrom = "";
      model.visitTo = "";
    }
  }
  // A corrected name carries through to the text that quotes it.
  if (oldName && model.name !== oldName) {
    for (const f of ["seoTitle", "seoDescription", "bio"]) {
      if (model[f]) model[f] = String(model[f]).split(oldName).join(model.name);
    }
  }
  model.updatedAt = new Date().toISOString();
  pushHistory(model, { action: "edited", actor, at: model.updatedAt });

  const slug = body.renameUrl ? await renamedSlug(env, params.slug, model.name) : params.slug;
  if (slug !== params.slug) {
    model.slug = slug;
    pushHistory(model, { action: `address_changed:${params.slug}`, actor, at: model.updatedAt });
  }
  await env.ROSTER_KV.put(`model:${slug}`, JSON.stringify(model));
  if (slug !== params.slug) await moveAddress(env, params.slug, slug, model);
  return json({ ok: true, model, slug });
}

// Soft delete: the profile is unpublished and hidden from the default admin
// list, but the record and its R2 images are kept so it can be restored.
// There is deliberately no hard-delete path here; see functions/api/admin/
// models/[slug]/restore.js for the reverse action.
export async function onRequestDelete({ request, env, params }) {
  if (!requireSameOrigin(request)) return json({ error: "Cross-origin request blocked." }, 403);
  const actor = await requireAccessIdentity(request);
  if (!actor) return json({ error: "Unauthorized" }, 401);
  const model = await env.ROSTER_KV?.get(`model:${params.slug}`, { type: "json" });
  if (!model) return json({ error: "Not found" }, 404);

  model.archived = true;
  model.published = false;
  model.archivedAt = new Date().toISOString();
  model.archivedBy = actor;
  model.updatedAt = model.archivedAt;
  pushHistory(model, { action: "archived", actor, at: model.archivedAt });

  await env.ROSTER_KV.put(`model:${params.slug}`, JSON.stringify(model));
  return json({ ok: true, archived: true });
}
