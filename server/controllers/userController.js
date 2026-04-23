// controllers/userController.js
const { supabaseAdmin } = require("../config/supabase");

// GET /api/users/:id
// Public profile + that user's available listings + incoming ratings.
exports.getUserById = async (req, res) => {
  try {
    const id = req.params.id;
    const { data: profile, error } = await supabaseAdmin
      .from("profiles").select("*").eq("id", id).maybeSingle();
    if (error || !profile) return res.status(404).json({ error: "Not found" });

    const [listingsRes, ratingsRes] = await Promise.all([
      supabaseAdmin
        .from("listings")
        .select("*")
        .eq("owner_id", id)
        .eq("status", "available")
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("ratings")
        .select("*, from:profiles!ratings_from_id_fkey(id, name, avatar_color, avatar_url)")
        .eq("rated_id", id)
        .order("created_at", { ascending: false }),
    ]);

    res.json({
      ...profile,
      listings: listingsRes.data || [],
      ratings:  ratingsRes.data  || [],
    });
  } catch (err) {
    console.error("getUserById error:", err);
    res.status(500).json({ error: "Could not load user" });
  }
};

// PATCH /api/users/me
// Only whitelisted columns are writable — never expose arbitrary updates.
exports.updateMe = async (req, res) => {
  try {
    const allowed = [
      "name", "bio", "campus",
      "avatar_url", "avatar_color",
      "latitude", "longitude",
    ];
    const patch = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) patch[key] = req.body[key];
    }
    if (!Object.keys(patch).length) return res.json(req.user);

    const { data, error } = await supabaseAdmin
      .from("profiles")
      .update(patch)
      .eq("id", req.user.id)
      .select("*")
      .single();
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
  } catch (err) {
    console.error("updateMe error:", err);
    res.status(500).json({ error: "Could not update profile" });
  }
};

// POST /api/users/:id/ratings  { value: 1-5, comment? }
// One rating per (rated, from) pair — upsert handles the update case.
// The on_rating_change trigger in schema.sql recomputes the target's
// profiles.rating and profiles.rating_count, so no manual aggregation.
exports.rateUser = async (req, res) => {
  try {
    const rated = req.params.id;
    const from  = req.user.id;
    if (rated === from) {
      return res.status(400).json({ error: "Cannot rate yourself" });
    }
    const value = Number(req.body.value);
    if (!(value >= 1 && value <= 5)) {
      return res.status(400).json({ error: "Value must be 1-5" });
    }

    const { data, error } = await supabaseAdmin
      .from("ratings")
      .upsert(
        {
          rated_id: rated,
          from_id:  from,
          value,
          comment:  (req.body.comment || "").slice(0, 1000),
        },
        { onConflict: "rated_id,from_id" }
      )
      .select("*")
      .single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  } catch (err) {
    console.error("rateUser error:", err);
    res.status(500).json({ error: "Could not submit rating" });
  }
};
