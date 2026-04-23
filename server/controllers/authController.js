// controllers/authController.js
//
// With Supabase, auth is handled by Supabase itself — we don't hash
// passwords, we don't sign tokens. These endpoints exist as thin
// server-side proxies so that:
//   (a) clients without the supabase-js SDK can still sign up / log in
//       over plain HTTP, and
//   (b) there's one consistent API surface between the Mongo and
//       Supabase variants of this backend.
//
// A SPA with @supabase/supabase-js can skip these entirely and call
//    sb.auth.signInWithPassword(...) / sb.auth.signUp(...) directly.
//
const { supabaseAnon } = require("../config/supabase");

// POST /api/auth/signup  { email, password, name, campus? }
exports.signup = async (req, res) => {
  try {
    const { email, password, name, campus } = req.body;
    if (!email || !password || !name) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // user_metadata is read by the on_auth_user_created trigger to seed
    // the matching public.profiles row with the correct name + campus.
    const { data, error } = await supabaseAnon.auth.signUp({
      email,
      password,
      options: { data: { name, campus: campus || "" } },
    });
    if (error) return res.status(400).json({ error: error.message });

    res.json({ user: data.user, session: data.session });
  } catch (err) {
    console.error("signup error:", err);
    res.status(500).json({ error: "Signup failed" });
  }
};

// POST /api/auth/login  { email, password }
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Missing email/password" });
    }
    const { data, error } = await supabaseAnon.auth.signInWithPassword({ email, password });
    if (error) return res.status(401).json({ error: error.message });
    res.json({ user: data.user, session: data.session });
  } catch (err) {
    console.error("login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
};

// GET /api/auth/me
// The canonical "who am I?" endpoint. requireAuth has already decoded the
// Supabase JWT and hydrated req.user with the profile row.
exports.me = async (req, res) => {
  res.json({ user: req.user });
};
