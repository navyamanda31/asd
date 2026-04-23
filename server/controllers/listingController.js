// controllers/listingController.js
//
// All data access goes through supabaseAdmin (service_role key, bypasses
// RLS). The TF-IDF + cosine math still runs in this Node process — that's
// the "keep Express for the ML bits" side of the hybrid architecture.
//
// Upload flow changed: with Supabase Storage, the frontend uploads the
// image directly to the `listings` bucket and POSTs the resulting public
// URL + storage path to this endpoint. That fully sidesteps the original
// "images not rendering" bug — image_url is always a full https URL that
// renders straight into <img src={imageUrl}> without any path assembly.
//
const { supabaseAdmin } = require("../config/supabase");
const { tfidfIndex, queryVec, cosine } = require("../utils/search");

// ------------------------------------------------------------ helpers
function haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lat2 == null || lon1 == null || lon2 == null) return null;
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const OWNER_JOIN =
  "owner:profiles!listings_owner_id_fkey(id, name, avatar_url, avatar_color, campus, rating, rating_count)";

// ------------------------------------------------------- POST /api/listings
exports.create = async (req, res) => {
  try {
    const {
      title, description, subject, semester, condition,
      price, donate, campus, latitude, longitude,
      image_url, image_path,
    } = req.body;

    if (!title || !description || !subject || !semester || !condition) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const row = {
      owner_id:   req.user.id,
      title:      String(title).trim(),
      description: String(description).trim(),
      subject:    String(subject).trim(),
      semester:   Number(semester),
      condition,
      price:      donate ? 0 : Math.max(0, Number(price) || 0),
      donate:     !!donate,
      image_url:  image_url || "",
      image_path: image_path || "",
      campus:     campus || req.user.campus || "",
      latitude:   latitude  ?? req.user.latitude  ?? null,
      longitude:  longitude ?? req.user.longitude ?? null,
    };

    const { data, error } = await supabaseAdmin
      .from("listings").insert(row).select(`*, ${OWNER_JOIN}`).single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  } catch (err) {
    console.error("create listing error:", err);
    res.status(500).json({ error: "Could not create listing" });
  }
};

// -------------------------------------------------------- GET /api/listings
// Query params: q, subject, semester, condition, mode (buy|donate),
//               maxPrice, lat, lng, radiusKm, limit
exports.list = async (req, res) => {
  try {
    const {
      q, subject, semester, condition, mode, maxPrice,
      lat, lng, radiusKm = 50, limit = 60,
    } = req.query;

    let query = supabaseAdmin
      .from("listings")
      .select(`*, ${OWNER_JOIN}`)
      .eq("status", "available");

    if (subject)         query = query.eq("subject", subject);
    if (semester)        query = query.eq("semester", Number(semester));
    if (condition)       query = query.eq("condition", condition);
    if (mode === "donate") query = query.eq("donate", true);
    if (mode === "buy")    query = query.eq("donate", false);
    if (maxPrice != null && maxPrice !== "") {
      query = query.lte("price", Number(maxPrice));
    }

    query = query.order("created_at", { ascending: false }).limit(Number(limit));
    const { data, error } = await query;
    if (error) return res.status(400).json({ error: error.message });

    let out = data;

    // Geo filter (Haversine in Node is fine at this scale).
    if (lat && lng) {
      const la = Number(lat), lo = Number(lng), r = Number(radiusKm);
      out = out.filter(d => {
        const dist = haversineKm(la, lo, d.latitude, d.longitude);
        return dist == null || dist <= r;
      });
    }

    // TF-IDF re-ranking when a free-text query is supplied.
    if (q && q.trim()) {
      const idx = tfidfIndex(
        out.map(d => ({
          id:   d.id,
          text: `${d.title} ${d.description} ${d.subject}`,
        }))
      );
      const qv = queryVec(q, idx.idf);
      out = out
        .map(d => ({ d, s: cosine(qv, idx.vecs.get(d.id)) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map(x => x.d);
    }

    res.json(out);
  } catch (err) {
    console.error("list listings error:", err);
    res.status(500).json({ error: "Could not load listings" });
  }
};

// ------------------------------------------------- GET /api/listings/:id
exports.getById = async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("listings")
      .select(`*, ${OWNER_JOIN}`)
      .eq("id", req.params.id)
      .maybeSingle();
    if (error || !data) return res.status(404).json({ error: "Not found" });

    // Fire-and-forget view increment. Not worth failing the request over.
    supabaseAdmin
      .from("listings")
      .update({ views: (data.views || 0) + 1 })
      .eq("id", data.id)
      .then(() => {}, () => {});

    res.json(data);
  } catch (err) {
    console.error("getById error:", err);
    res.status(500).json({ error: "Could not load listing" });
  }
};

// ------------------------------------------ GET /api/listings/:id/similar
// KNN: TF-IDF cosine + boosts for same subject / same semester / nearby
// campus. Rebuild the index over (base + candidate pool) on each call;
// on a few-hundred-listing dataset this takes low-single-digit milliseconds.
exports.similar = async (req, res) => {
  try {
    const { data: base } = await supabaseAdmin
      .from("listings").select("*").eq("id", req.params.id).maybeSingle();
    if (!base) return res.status(404).json({ error: "Not found" });

    const { data: pool, error } = await supabaseAdmin
      .from("listings")
      .select(`*, ${OWNER_JOIN}`)
      .eq("status", "available")
      .neq("id", base.id)
      .limit(300);
    if (error) return res.status(400).json({ error: error.message });

    const corpus = [
      { id: base.id, text: `${base.title} ${base.description} ${base.subject}` },
      ...pool.map(d => ({
        id:   d.id,
        text: `${d.title} ${d.description} ${d.subject}`,
      })),
    ];
    const idx = tfidfIndex(corpus);
    const baseVec = idx.vecs.get(base.id);

    const scored = pool
      .map(d => {
        let score = cosine(baseVec, idx.vecs.get(d.id));
        if (d.subject  === base.subject)  score += 0.15;
        if (d.semester === base.semester) score += 0.07;
        const dist = haversineKm(base.latitude, base.longitude, d.latitude, d.longitude);
        if (dist != null) score += Math.max(0, 0.10 - dist / 5000);
        return { d, s: score };
      })
      .filter(x => x.s > 0.05)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map(x => x.d);

    res.json(scored);
  } catch (err) {
    console.error("similar error:", err);
    res.status(500).json({ error: "Could not compute similar listings" });
  }
};

// --------------------------------------------- DELETE /api/listings/:id
exports.remove = async (req, res) => {
  try {
    const { data: listing } = await supabaseAdmin
      .from("listings").select("*").eq("id", req.params.id).maybeSingle();
    if (!listing) return res.status(404).json({ error: "Not found" });
    if (listing.owner_id !== req.user.id) {
      return res.status(403).json({ error: "Not your listing" });
    }

    // Clean up the storage object first so we don't orphan it if the row
    // delete succeeds but the storage call fails.
    if (listing.image_path) {
      await supabaseAdmin.storage
        .from("listings")
        .remove([listing.image_path])
        .catch(e => console.warn("storage remove failed:", e?.message));
    }

    const { error } = await supabaseAdmin
      .from("listings").delete().eq("id", listing.id);
    if (error) return res.status(400).json({ error: error.message });

    res.json({ ok: true });
  } catch (err) {
    console.error("remove listing error:", err);
    res.status(500).json({ error: "Could not delete listing" });
  }
};
