import { json } from "../../../_lib/http.js";
import { requireAccessIdentity } from "../../../_lib/admin-auth.js";
import { requireSameOrigin } from "../../../_lib/origin-check.js";
import { slugify, uniqueSlug } from "../../../_lib/slug.js";
import Render from "../../../../js/render.js";

// Short content hash for stored photo names, so a different photograph never
// reuses a cached URL (see functions/api/admin/models/[slug]/images.js).
async function hash8(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestGet({ request, env, params }) {
  if (!(await requireAccessIdentity(request))) return json({ error: "Unauthorized" }, 401);
  const record = await getApplication(env, params.id);
  if (!record) return json({ error: "Not found" }, 404);
  return json(record);
}

export async function onRequestPost({ request, env, params }) {
  if (!requireSameOrigin(request)) return json({ error: "Cross-origin request blocked." }, 403);
  const actor = await requireAccessIdentity(request);
  if (!actor) return json({ error: "Unauthorized" }, 401);

  const record = await getApplication(env, params.id);
  if (!record) return json({ error: "Not found" }, 404);

  let body = {};
  try {
    body = await request.json();
  } catch {
    /* no body is fine for reject */
  }
  const action = (body.action || "").toString();

  // Correct a typo in the applicant's name or contact details. Consent, terms
  // and photos are never touched; each change keeps the previous value.
  if (action === "edit") {
    const LIMITS = { professionalName: 80, legalName: 120, email: 160, telephone: 40 };
    const changes = [];
    for (const [field, max] of Object.entries(LIMITS)) {
      if (!(field in body)) continue;
      const value = String(body[field] || "").replace(/\s+/g, " ").trim().slice(0, max);
      if (value === String(record[field] || "")) continue;
      if (!value) return json({ error: "Name and contact fields cannot be left empty." }, 400);
      if (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return json({ error: "That email address does not look right." }, 400);
      changes.push({ field, from: record[field] || "" });
      record[field] = value;
    }
    if (changes.length) {
      const at = new Date().toISOString();
      record.edits = [...(record.edits || []), ...changes.map((c) => ({ ...c, at, by: actor }))].slice(-50);
      await env.APPLICATIONS_KV.put(`application:${record.id}`, JSON.stringify(record));
    }
    return json({ ok: true, changed: changes.length });
  }

  if (action === "reject") {
    record.status = "rejected";
    record.rejectedAt = new Date().toISOString();
    record.rejectedBy = actor;
    record.rejectionReason = (body.reason || "").toString();
    await env.APPLICATIONS_KV.put(`application:${record.id}`, JSON.stringify(record));
    return json({ ok: true });
  }

  if (action === "approve") {
    // A birth year that makes the applicant under 18 is only a flag, never
    // proof, so an admin who has verified their age can proceed; anything else
    // stops here.
    if ((record.flags || []).includes("birth_year_under_18") && body.ageOverride !== true) {
      return json({ error: "This application is flagged for an age check. Verify the applicant is 18 or over first." }, 409);
    }
    const roster = await listRoster(env);
    const slug = await uniqueSlug(slugify(record.professionalName), roster);

    const images = {};
    for (const field of ["headshot", "fullFront", "fullSide", "portfolioFile"]) {
      const meta = record.files?.[field];
      if (meta?.key && env.MEDIA) {
        const object = await env.MEDIA.get(meta.key);
        if (object) {
          const ext = meta.key.split(".").pop();
          const bytes = await object.arrayBuffer();
          const destKey = `models/${slug}/${field}.${await hash8(bytes)}.${ext}`;
          await env.MEDIA.put(destKey, bytes, {
            httpMetadata: { contentType: object.httpMetadata?.contentType || meta.type },
          });
          images[field] = destKey;
        }
      }
    }

    const galleryMeta = Array.isArray(record.files?.gallery) ? record.files.gallery : [];
    const gallery = [];
    for (let i = 0; i < galleryMeta.length; i++) {
      const meta = galleryMeta[i];
      if (meta?.key && env.MEDIA) {
        const object = await env.MEDIA.get(meta.key);
        if (object) {
          const ext = meta.key.split(".").pop();
          const bytes = await object.arrayBuffer();
          const destKey = `models/${slug}/gallery-${await hash8(bytes)}.${ext}`;
          await env.MEDIA.put(destKey, bytes, {
            httpMetadata: { contentType: object.httpMetadata?.contentType || meta.type },
          });
          gallery.push(destKey);
        }
      }
    }
    if (gallery.length) images.gallery = gallery;

    const measurementUnit = record.measurementUnit || "cm";
    const measurements =
      record.category === "men"
        ? [record.chest && `Chest ${record.chest}`, record.waist && `Waist ${record.waist}`]
            .filter(Boolean)
            .join(" / ") + (record.chest || record.waist ? ` ${measurementUnit}` : "")
        : [record.bust, record.waist, record.hips].filter(Boolean).join("-") +
          (record.bust || record.waist || record.hips ? ` ${measurementUnit}` : "");

    const model = {
      slug,
      name: record.professionalName,
      sample: false,
      status: "active",
      published: false,
      categories: [record.category],
      subcategories: [],
      newFace: true,
      featured: false,
      location: record.uaeCity ? Render.canonicalLocation(record.uaeCity) : "UAE",
      presence: record.presence === "visiting" ? "visiting" : "resident",
      visitFrom: record.presence === "visiting" ? record.visitFrom || "" : "",
      visitTo: record.presence === "visiting" ? record.visitTo || "" : "",
      height: record.height ? `${record.height} ${measurementUnit}` : "",
      measurementUnit,
      bust: record.bust || "",
      waist: record.waist || "",
      hips: record.hips || "",
      neck: record.neck || "",
      chest: record.chest || "",
      sleeve: record.sleeve || "",
      inseam: record.inseam || "",
      shoeSize: record.shoeSize || "", shoeSystem: record.shoeSystem || "",
      clothingSize: record.clothingSize || "", clothingSystem: record.clothingSystem || "",
      trouserSize: record.trouserSize || "", trouserSystem: record.trouserSystem || "",
      measurements,
      hair: record.hair || "",
      eyes: record.eyes || "",
      languages: splitList(record.languages),
      skills: splitList(record.skills),
      displayOrder: roster.length + 1,
      swatch: ["#2b2621", "#14120f"],
      images,
      seoTitle: `${record.professionalName} | Photoczaro Models Dubai`,
      seoDescription: record.presence === "visiting"
        ? `${record.professionalName}, a Photoczaro Models roster talent visiting the UAE.`
        : `${record.professionalName}, a Photoczaro Models roster talent based in the UAE.`,
      sourceApplicationId: record.id,
      // Private onboarding data: never part of the public allowlist
      // (functions/_lib/public-model.js). Sizes are labels in the system the
      // applicant chose, kept so the profile can be completed before booking.
      onboarding: {
        sizing: {
          shoe: { size: record.shoeSize || "", system: record.shoeSystem || "" },
          clothing: { size: record.clothingSize || "", system: record.clothingSystem || "" },
          trouser: { size: record.trouserSize || "", system: record.trouserSystem || "" },
        },
        missingSizes: Array.isArray(record.missingSizes) ? record.missingSizes : [],
      },
      archived: false,
      history: [{ action: "created_from_application", actor, at: new Date().toISOString(), applicationId: record.id }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await env.ROSTER_KV.put(`model:${slug}`, JSON.stringify(model));

    record.status = "approved";
    record.approvedAt = new Date().toISOString();
    record.approvedBy = actor;
    record.rosterSlug = slug;
    await env.APPLICATIONS_KV.put(`application:${record.id}`, JSON.stringify(record));

    return json({ ok: true, slug });
  }

  return json({ error: "Unknown action" }, 400);
}

async function getApplication(env, id) {
  if (!env.APPLICATIONS_KV) return null;
  return env.APPLICATIONS_KV.get(`application:${id}`, { type: "json" });
}

async function listRoster(env) {
  if (!env.ROSTER_KV) return [];
  const list = await env.ROSTER_KV.list({ prefix: "model:" });
  const records = await Promise.all(list.keys.map((k) => env.ROSTER_KV.get(k.name, { type: "json" })));
  return records.filter(Boolean);
}

function splitList(value) {
  return (value || "")
    .toString()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
