// routes/users.js
const router = require("express").Router();
const { getUserById, updateMe, rateUser } = require("../controllers/userController");
const { requireAuth } = require("../middleware/auth");

// PATCH /api/users/me — update current user's own profile fields.
// Must come BEFORE "/:id" so the literal "me" isn't parsed as an ObjectId.
router.patch("/me", requireAuth, updateMe);

// GET /api/users/:id — public profile + their listings + ratings.
router.get("/:id", getUserById);

// POST /api/users/:id/ratings — rate another user (1-5 + optional comment).
router.post("/:id/ratings", requireAuth, rateUser);

module.exports = router;
