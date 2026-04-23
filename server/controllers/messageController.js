// controllers/messageController.js
//
// Real-time delivery note:
// We don't emit anything from this server. The INSERT on `public.messages`
// triggers a Supabase Realtime event that every subscribed client receives
// automatically (see server.js for the client-side subscription pattern).
// That's the whole point of the Supabase-first rewrite — the database is
// the broadcast channel.
//
const { supabaseAdmin } = require("../config/supabase");

// POST /api/messages  { to, text, listing? }
exports.send = async (req, res) => {
  try {
    const { to, text, listing } = req.body;
    if (!to || !text) return res.status(400).json({ error: "Missing to/text" });
    if (to === req.user.id) {
      return res.status(400).json({ error: "Cannot message yourself" });
    }

    const { data, error } = await supabaseAdmin
      .from("messages")
      .insert({
        from_id:    req.user.id,
        to_id:      to,
        listing_id: listing || null,
        text:       String(text).slice(0, 2000),
      })
      .select("*")
      .single();
    if (error) return res.status(400).json({ error: error.message });

    // Recipient's subscribed client receives this via Supabase Realtime.
    res.status(201).json(data);
  } catch (err) {
    console.error("send error:", err);
    res.status(500).json({ error: "Could not send message" });
  }
};

// GET /api/messages/conversations
// Roll up the message log in Node: for each distinct "other" user, keep
// the most recent message and count unread ones.
exports.listConversations = async (req, res) => {
  try {
    const me = req.user.id;

    const { data: msgs, error } = await supabaseAdmin
      .from("messages")
      .select("*")
      .or(`from_id.eq.${me},to_id.eq.${me}`)
      .order("created_at", { ascending: false })
      .limit(2000);
    if (error) return res.status(400).json({ error: error.message });

    const byOther = new Map();
    for (const m of msgs) {
      const other = m.from_id === me ? m.to_id : m.from_id;
      let entry = byOther.get(other);
      if (!entry) {
        entry = { other, last: m, unread: 0 };
        byOther.set(other, entry);
      }
      if (m.to_id === me && !m.read) entry.unread += 1;
    }

    const partners = Array.from(byOther.values());
    if (!partners.length) return res.json([]);

    const ids = partners.map(p => p.other);
    const { data: users } = await supabaseAdmin
      .from("profiles")
      .select("id, name, avatar_url, avatar_color, campus")
      .in("id", ids);
    const userById = new Map((users || []).map(u => [u.id, u]));

    res.json(
      partners.map(p => ({
        other:  p.other,
        user:   userById.get(p.other) || null,
        last:   p.last,
        unread: p.unread,
      }))
    );
  } catch (err) {
    console.error("listConversations error:", err);
    res.status(500).json({ error: "Could not load conversations" });
  }
};

// GET /api/messages/:otherUserId
exports.getThread = async (req, res) => {
  try {
    const me    = req.user.id;
    const other = req.params.otherUserId;

    const { data, error } = await supabaseAdmin
      .from("messages")
      .select("*")
      .or(`and(from_id.eq.${me},to_id.eq.${other}),and(from_id.eq.${other},to_id.eq.${me})`)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) return res.status(400).json({ error: error.message });

    res.json(data || []);
  } catch (err) {
    console.error("getThread error:", err);
    res.status(500).json({ error: "Could not load thread" });
  }
};

// PATCH /api/messages/:otherUserId/read
exports.markRead = async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from("messages")
      .update({ read: true })
      .eq("from_id", req.params.otherUserId)
      .eq("to_id", req.user.id)
      .eq("read", false)
      .select("id");
    if (error) return res.status(400).json({ error: error.message });
    res.json({ updated: data ? data.length : 0 });
  } catch (err) {
    console.error("markRead error:", err);
    res.status(500).json({ error: "Could not mark as read" });
  }
};
