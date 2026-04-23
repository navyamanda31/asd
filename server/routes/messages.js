// routes/messages.js
const router = require("express").Router();
const {
  send,
  listConversations,
  getThread,
  markRead,
} = require("../controllers/messageController");
const { requireAuth } = require("../middleware/auth");

// All message routes require authentication.
router.use(requireAuth);

// GET  /api/messages/conversations        — inbox list w/ last msg + unread
// POST /api/messages                      — send a new message
// GET  /api/messages/:otherUserId         — full thread with that user
// PATCH /api/messages/:otherUserId/read   — mark their messages to me as read

// Keep "/conversations" BEFORE "/:otherUserId" so it isn't swallowed by the
// param route (Express matches in order of declaration).
router.get("/conversations", listConversations);
router.post("/", send);
router.get("/:otherUserId", getThread);
router.patch("/:otherUserId/read", markRead);

module.exports = router;
