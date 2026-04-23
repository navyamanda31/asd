// server.js
// NoteXchange API — Express + Supabase.
// Supabase handles data / auth / storage / realtime.
// Express handles routing + the TF-IDF search and KNN recommendation
// endpoints (see utils/search.js and controllers/listingController.js).
require("dotenv").config();

const express    = require("express");
const helmet     = require("helmet");
const cors       = require("cors");
const morgan     = require("morgan");
const rateLimit  = require("express-rate-limit");

const app = express();

// ------------------------------------------------- security & parsing
app.use(helmet());
app.use(cors({
  origin: process.env.CLIENT_ORIGIN?.split(",") || "*",
  credentials: true,
}));
app.use(morgan("dev"));
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 60_000, max: 300 }));

// ------------------------------------------------- routes
app.get("/api/health", (_req, res) =>
  res.json({ ok: true, t: Date.now(), backend: "supabase" })
);

app.use("/api/auth",     require("./routes/auth"));
app.use("/api/users",    require("./routes/users"));
app.use("/api/listings", require("./routes/listings"));
app.use("/api/messages", require("./routes/messages"));

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || "Server error" });
});

// ------------------------------------------------- realtime
// Real-time chat is handled end-to-end by Supabase Realtime.
// When POST /api/messages inserts a row, every client subscribed to the
// `messages` table receives a `postgres_changes` event automatically —
// no fan-out code on this server.
//
// Client-side subscription pattern:
//
//   supabase
//     .channel("messages:user:" + userId)
//     .on(
//       "postgres_changes",
//       { event: "INSERT", schema: "public", table: "messages",
//         filter: `to_id=eq.${userId}` },
//       (payload) => handleNewMessage(payload.new)
//     )
//     .subscribe();
//
// No http.createServer wrapper needed — Express is enough.

// ------------------------------------------------- start
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`NoteXchange API (Supabase) on :${PORT}`));
