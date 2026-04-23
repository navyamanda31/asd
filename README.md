# NoteXchange

A student marketplace for buying, selling, and donating academic resources — textbooks, lecture notes, and study guides — organized by campus, subject, and semester.

**Architecture (hybrid):**
- **Supabase** handles Postgres data, Auth, Storage, and Realtime.
- **Express** handles the API surface, plus the ML-flavored endpoints (TF-IDF search, KNN recommendations) that the spec calls for.
- **Supabase Realtime** broadcasts new chat messages to recipients straight from Postgres — no Socket.io server to run.

---

## 1. The interactive demo (no setup)

Open `notexchange-demo.html` directly in a browser. That's it — no install, no build step, no server, no Supabase account. It's a fully-working single-file React app persisting to `window.storage` with an in-memory fallback.

Demo logins (all use password `demo`):
`neha@mnit.ac.in` · `aman@iitd.ac.in` · `isha@du.ac.in` · `rahul@bits.ac.in` · `sara@muj.ac.in`

The demo exists so you can try the UX immediately. The real backend below exposes the same capabilities as a REST API.

---

## 2. Backend setup (Supabase + Express)

### 2.1 Prerequisites
- Node.js ≥ 18
- A free Supabase project at <https://supabase.com>

### 2.2 Run the SQL

In the Supabase dashboard → **SQL Editor**, run these four files *in order*:

1. `server/supabase/schema.sql` — tables, enums, indexes, the `handle_new_user` trigger that auto-creates profile rows on signup, and the `recompute_user_rating` trigger that keeps aggregate ratings in sync.
2. `server/supabase/policies.sql` — Row-Level Security. Anyone can read listings & profiles, only owners can mutate their own rows, only the two participants in a conversation can see its messages.
3. `server/supabase/storage.sql` — creates the public `listings` bucket (4 MB limit, image MIME types only) and the upload/delete policies.
4. `server/supabase/realtime.sql` — adds the `messages` table to Supabase's realtime publication so subscribed clients get INSERT events live.

### 2.3 Configure the Express server

```bash
cd server
npm install
cp .env.example .env
```

Fill in `.env` with values from **Supabase → Project Settings → API**:

```env
PORT=5000
CLIENT_ORIGIN=http://localhost:3000

SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_ANON_KEY=eyJhbGciOi...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...      # server-only, never expose
```

### 2.4 Seed (optional)

```bash
npm run seed
```

Creates 5 users (password `demo1234`), 8 listings, and one seed conversation. Idempotent — safe to rerun; existing seeded users are deleted and recreated. Uses the `service_role` key so it bypasses RLS.

### 2.5 Run

```bash
npm run dev
# or
npm start
```

Health check: `GET http://localhost:5000/api/health` returns `{ ok: true, backend: "supabase" }`.

---

## 3. How auth + uploads flow

Both pieces work differently than in a typical Express+Mongo stack. Worth understanding before wiring up a real frontend.

### Auth

The client uses `@supabase/supabase-js` to sign up or log in:

```js
import { createClient } from "@supabase/supabase-js";
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Sign up — the handle_new_user trigger creates the profiles row for us.
await sb.auth.signUp({
  email, password,
  options: { data: { name, campus } },
});

// Log in
const { data: { session } } = await sb.auth.signInWithPassword({ email, password });
```

Then every call to the Express API sends the access token:

```js
fetch("/api/listings", {
  method: "POST",
  headers: {
    "Content-Type":  "application/json",
    "Authorization": `Bearer ${session.access_token}`,
  },
  body: JSON.stringify({ /* ... */ }),
});
```

The `requireAuth` middleware (`server/middleware/auth.js`) calls `supabase.auth.getUser(token)` to verify, then loads the `profiles` row and attaches it to `req.user`.

`POST /api/auth/signup` and `POST /api/auth/login` exist as thin proxies for clients that don't use the SDK. Skip them if you're already calling Supabase directly.

### Image uploads

With Supabase Storage, the frontend uploads the image **directly to the bucket** and passes the resulting URL + path to Express — so Express never handles multipart data. The RLS policy on the bucket forces each user's uploads under their own `<user_id>/` folder, so no one can dump into anyone else's space.

```js
const file = ev.target.files[0];
const path = `${session.user.id}/${Date.now()}-${file.name}`;

const { error } = await sb.storage.from("listings").upload(path, file, {
  contentType: file.type,
});
if (error) throw error;

const { data: { publicUrl } } = sb.storage.from("listings").getPublicUrl(path);

// Now create the listing with a full public URL already in hand.
await fetch("/api/listings", {
  method: "POST",
  headers: {
    "Content-Type":  "application/json",
    "Authorization": `Bearer ${session.access_token}`,
  },
  body: JSON.stringify({
    title, description, subject, semester, condition, price, donate,
    image_url:  publicUrl,
    image_path: path,    // kept so delete can clean up Storage too
  }),
});
```

---

## 4. API reference

All mutating endpoints require `Authorization: Bearer <supabase-access-token>`.

### Auth
| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/signup` | Proxy for `supabase.auth.signUp`. Body: `{ email, password, name, campus? }`. |
| POST | `/api/auth/login` | Proxy for `supabase.auth.signInWithPassword`. |
| GET | `/api/auth/me` | Returns the profile for the user identified by the JWT. |

### Users
| Method | Path | Description |
|---|---|---|
| GET | `/api/users/:id` | Public profile + their listings + incoming ratings. |
| PATCH | `/api/users/me` | Whitelisted fields: `name`, `bio`, `campus`, `avatar_url`, `avatar_color`, `latitude`, `longitude`. |
| POST | `/api/users/:id/ratings` | `{ value: 1-5, comment? }`. One row per (rater, rated); upsert updates the existing row. Trigger recomputes aggregates. |

### Listings
| Method | Path | Description |
|---|---|---|
| GET | `/api/listings` | Filter + search. Query params: `q`, `subject`, `semester`, `condition`, `mode` (`buy`/`donate`), `maxPrice`, `lat`, `lng`, `radiusKm`. TF-IDF cosine re-ranking when `q` is present. |
| POST | `/api/listings` | Create. JSON body with optional `image_url` + `image_path`. |
| GET | `/api/listings/:id` | Single listing (includes owner profile). |
| GET | `/api/listings/:id/similar` | **KNN**: top 6 similar listings. |
| DELETE | `/api/listings/:id` | Owner only. Cleans up the Storage object too. |

### Messages (all require auth)
| Method | Path | Description |
|---|---|---|
| GET | `/api/messages/conversations` | Inbox: partners + last message + unread count. |
| GET | `/api/messages/:otherUserId` | Full thread between the current user and someone. |
| POST | `/api/messages` | `{ to, text, listing? }`. The DB INSERT triggers a Supabase Realtime event on the recipient's subscribed channel. |
| PATCH | `/api/messages/:otherUserId/read` | Mark their messages to me as read. |

### Supabase Realtime (chat)
On the client, subscribe once after login:

```js
const channel = sb
  .channel("messages-for-me")
  .on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "messages",
      filter: `to_id=eq.${session.user.id}` },
    (payload) => handleIncomingMessage(payload.new)
  )
  .subscribe();
```

When someone POSTs to `/api/messages`, the Postgres INSERT flows through Supabase's realtime channel and the recipient's subscription fires. No extra server, no socket handshake, no fan-out code in Express. RLS policies also gate realtime — users only receive events for rows they can read.

---

## 5. The two bugs the spec called out — still fixed

### Bug 1: "User not found" from stale / stored user IDs

The old flow fetched the current user by a hard-coded or client-stored ID, which broke every time IDs rotated.

**Fix.** A single source of truth via the Supabase JWT:
- The client never tells us its user id — it only sends the access token.
- `middleware/auth.js` verifies the token via `supabase.auth.getUser(token)` and looks up the profile every request.
- `GET /api/auth/me` is the canonical "who am I?" endpoint the client calls after login.

### Bug 2: Images not rendering

The old flow saved partial paths to the DB that didn't resolve to usable URLs in the browser.

**Fix.** The client uploads straight to Supabase Storage and gets back a full public URL before ever calling Express:
- `sb.storage.from("listings").upload(path, file)` stores the file.
- `sb.storage.from("listings").getPublicUrl(path)` returns a full `https://...supabase.co/storage/v1/object/public/listings/...` URL.
- That URL is what `POST /api/listings` receives and stores in `listings.image_url`. `<img src={image_url}>` just works — no path assembly on the client.

---

## 6. Notes on the ML

ML scope per spec: TF-IDF + cosine + KNN. All implemented in plain JS in `server/utils/search.js` and run inline in the Node process — no Python, no sidecar service.

- **Search ranking.** `GET /api/listings?q=...` pulls candidate rows through the normal filters, builds a TF-IDF index over their `title + description + subject`, and sorts by cosine similarity against the query vector. Documents and query are L2-normalized, so cosine is just a dot product. A short domain stopword list (`notes`, `book`, `pdf`) filters out terms that would otherwise dominate every listing.

- **KNN recommendations.** `GET /api/listings/:id/similar` scores each candidate against the base listing using:
  ```
  score = cosine(baseVec, candidateVec)
        + 0.15 if same subject
        + 0.07 if same semester
        + proximity bonus (inverse Haversine distance between campuses)
  ```
  Top 6 scored above a floor of 0.05 are returned. It's a hand-tuned KNN where the "distance" blends text similarity and metadata agreement — cheap to compute, obviously relevant to read.

If you outgrow this, Postgres has `pgvector` (for embeddings) and full-text `tsvector` (for keyword search) — the table already has a `tsvector` GIN index as a fallback. But you don't need either for this assignment's scope.

---

## 7. Project structure

```
notexchange-demo.html             # standalone interactive demo
README.md
server/
├── .env.example
├── package.json                  # express, @supabase/supabase-js, socket.io
├── server.js                     # Express entrypoint (no more Socket.io)
├── config/
│   └── supabase.js               # admin (service_role) + anon clients
├── middleware/
│   └── auth.js                   # verifies Supabase JWT, loads profile
├── controllers/
│   ├── authController.js         # signup, login, me (proxies + /me)
│   ├── userController.js         # profile, update, rate
│   ├── listingController.js      # CRUD + TF-IDF search + KNN
│   └── messageController.js      # send, conversations, thread, read
├── routes/
│   ├── auth.js
│   ├── users.js
│   ├── listings.js               # no multer — uploads are client-side
│   └── messages.js
├── utils/
│   └── search.js                 # TF-IDF + cosine — unchanged from v1
├── supabase/
│   ├── schema.sql                # tables, enums, triggers
│   ├── policies.sql              # RLS
│   ├── storage.sql               # bucket + bucket policies
│   └── realtime.sql              # add messages to supabase_realtime publication
└── scripts/
    └── seed.js                   # creates auth users + listings + messages
```

---

## 8. What changed from v1 (MongoDB → Supabase)

- **Removed:** Mongoose + `models/*.js`, JWT signing (bcryptjs, jsonwebtoken), Cloudinary multer pipeline, the `models/` folder.
- **Replaced:** Data access now goes through `@supabase/supabase-js` (either `supabaseAdmin` server-side, or directly from the client under RLS).
- **Unchanged:** `utils/search.js` (the TF-IDF + cosine implementation), the overall route layout, the API contract consumers call.
- **Architecturally:** the server is thinner. Supabase owns auth, storage, and RLS; Express mostly orchestrates reads/writes and runs the ML endpoints.
# NoteXchange
# NoteXchange
# NoteXchange
# NoteXchange
# NoteXchange
# asd
# asd
# asd
