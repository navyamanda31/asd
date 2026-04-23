// routes/listings.js
const router = require("express").Router();
const { create, list, getById, similar, remove } = require("../controllers/listingController");
const { requireAuth } = require("../middleware/auth");

// GET /api/listings               — search + filter
// GET /api/listings/:id           — single
// GET /api/listings/:id/similar   — KNN recommendations
// POST /api/listings              — create (JSON body: image_url + image_path
//                                   come from a client-side upload to
//                                   Supabase Storage; no multipart here)
// DELETE /api/listings/:id        — owner only

router.get("/", list);
router.get("/:id", getById);
router.get("/:id/similar", similar);

router.post("/", requireAuth, create);
router.delete("/:id", requireAuth, remove);

module.exports = router;
