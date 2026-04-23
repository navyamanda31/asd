// middleware/auth.js
//
// Verifies a Supabase-issued user JWT and hydrates req.user with the
// matching public.profiles row.
//
// Why this replaces the old flow:
//   * Old (Mongo build): Express signed its own JWTs with JWT_SECRET, then
//     looked users up by decoded.sub in the users collection.
//   * New (Supabase): Supabase Auth signs the JWT during sign-in. Express
//     never issues tokens — it only verifies them by calling
//     supabaseAnon.auth.getUser(token).
//
// The same "fix" to the original spec's bug still holds: the client never
// tells us who it is via a stored id; we always re-derive identity from
// the bearer token.
//
const { supabaseAnon, supabaseAdmin } = require("../config/supabase");

function pickBearer(req) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token;
}

// Load the profiles row matching the authenticated user, merging the
// auth-level email so downstream handlers always have it available.
async function hydrateUser(authUser) {
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .eq("id", authUser.id)
    .maybeSingle();
  return {
    ...(profile || {}),
    id: authUser.id,
    email: authUser.email,
  };
}

exports.requireAuth = async (req, res, next) => {
  try {
    const token = pickBearer(req);
    if (!token) return res.status(401).json({ error: "Missing bearer token" });

    const { data, error } = await supabaseAnon.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    req.user = await hydrateUser(data.user);
    req.accessToken = token;
    next();
  } catch (err) {
    console.error("requireAuth error:", err);
    res.status(401).json({ error: "Authentication failed" });
  }
};

// Optional-auth variant: attach req.user when a valid token is present,
// never reject the request if not.
exports.maybeAuth = async (req, _res, next) => {
  try {
    const token = pickBearer(req);
    if (!token) return next();
    const { data } = await supabaseAnon.auth.getUser(token);
    if (data?.user) {
      req.user = await hydrateUser(data.user);
      req.accessToken = token;
    }
  } catch { /* swallow */ }
  next();
};
