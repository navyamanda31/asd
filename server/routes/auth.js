// routes/auth.js
const router = require("express").Router();
const { signup, login, me } = require("../controllers/authController");
const { requireAuth } = require("../middleware/auth");

router.post("/signup", signup);
router.post("/login",  login);

// GET /api/auth/me
// Canonical "who am I?" endpoint — the client should call this on
// boot (and after login) to get the currently authenticated user
// based on the JWT in the Authorization header. This replaces the
// old approach of fetching users by a hard-coded/stored ID, which
// is what was producing "User not found" errors.
router.get("/me", requireAuth, me);

module.exports = router;
