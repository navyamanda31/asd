// config/supabase.js
//
// Two Supabase client instances for the server:
//
//   supabaseAdmin  — authenticated with the service_role key. Bypasses RLS
//                    entirely. Use for all server-side reads/writes. NEVER
//                    expose this key to the client; it's effectively a
//                    database superuser.
//
//   supabaseAnon   — authenticated with the anon key. Used only to verify
//                    a user's JWT via auth.getUser(token), which decodes
//                    the token against the project's signing key and
//                    returns the user record if valid.
//
// If you want to issue queries as a specific user (so RLS applies), create
// an on-the-fly client by calling:
//
//     const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
//       global: { headers: { Authorization: `Bearer ${userToken}` } },
//       auth: { persistSession: false },
//     });
//
// We don't do that here — the middleware uses supabaseAnon.auth.getUser()
// to verify, then falls back to supabaseAdmin for data access, which is
// simpler and fast.
//
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL              = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY         = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn(
    "[supabase] Missing one of SUPABASE_URL / SUPABASE_ANON_KEY / " +
    "SUPABASE_SERVICE_ROLE_KEY. Set them in server/.env — see .env.example."
  );
}

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

module.exports = { supabaseAdmin, supabaseAnon };
