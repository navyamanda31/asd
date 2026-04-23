// scripts/seed.js
//
// Populates a fresh Supabase project with the same demo data used by the
// HTML prototype. Uses the service_role key to create real auth users so
// you can log in with any of them and actually use the app end-to-end.
//
//   node scripts/seed.js
//
// Idempotent: existing seeded users are deleted and recreated. Listings
// belonging to those users cascade-delete along with the auth user.
//
// NOTE: run supabase/schema.sql, policies.sql, and storage.sql in the
// Supabase SQL editor BEFORE running this script.
//
require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL              = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const CAMPUSES = {
  "MNIT Jaipur":                { lat: 26.8628, lng: 75.8135 },
  "IIT Delhi":                  { lat: 28.5450, lng: 77.1926 },
  "Delhi University":           { lat: 28.6889, lng: 77.2100 },
  "BITS Pilani":                { lat: 28.3670, lng: 75.5886 },
  "Manipal University Jaipur":  { lat: 26.8433, lng: 75.5646 },
};

const USERS = [
  { email: "neha@mnit.ac.in",  password: "demo1234", name: "Neha Agarwal", campus: "MNIT Jaipur",
    bio: "Third-year CSE. Hoarder of algorithm books. Will trade for chai.",
    avatar_color: "#C1440E" },
  { email: "aman@iitd.ac.in",  password: "demo1234", name: "Aman Verma", campus: "IIT Delhi",
    bio: "Mech E. I kept every textbook; they deserve new homes.",
    avatar_color: "#2F4A3A" },
  { email: "isha@du.ac.in",    password: "demo1234", name: "Isha Kapoor", campus: "Delhi University",
    bio: "Econ major. Passing forward what once helped me.",
    avatar_color: "#6A4C12" },
  { email: "rahul@bits.ac.in", password: "demo1234", name: "Rahul Mehta", campus: "BITS Pilani",
    bio: "EEE. Circuits, signals, and second-hand coffee cups.",
    avatar_color: "#1E3124" },
  { email: "sara@muj.ac.in",   password: "demo1234", name: "Sara Khan", campus: "Manipal University Jaipur",
    bio: "Lit + Philosophy. My notes are color-coded. You will love them.",
    avatar_color: "#8F3309" },
];

const LISTINGS = [
  { ownerEmail: "neha@mnit.ac.in",  title: "Introduction to Algorithms (CLRS), 3rd ed.",
    subject: "Computer Science", semester: 4, condition: "Good", price: 650, donate: false, campus: "MNIT Jaipur",
    description: "The classic doorstop. Minor highlighting in chapters 1-6 (sorting). Spine intact. Owner: algorithms fanatic, graduating and shedding weight." },
  { ownerEmail: "aman@iitd.ac.in",  title: "Strength of Materials - R.K. Bansal",
    subject: "Mechanical", semester: 3, condition: "Used", price: 0, donate: true, campus: "IIT Delhi",
    description: "Free to anyone who needs it. Used it all four semesters. A few margin notes that actually help." },
  { ownerEmail: "isha@du.ac.in",    title: "Semester 5 Microeconomics - Handwritten Notes",
    subject: "Economics", semester: 5, condition: "New", price: 120, donate: false, campus: "Delhi University",
    description: "80 pages, indexed, color-coded. Covers Hicksian/Marshallian, Slutsky, utility. Scored AA. Scans included if preferred." },
  { ownerEmail: "rahul@bits.ac.in", title: "Signals and Systems - Oppenheim",
    subject: "Electronics", semester: 4, condition: "Good", price: 450, donate: false, campus: "BITS Pilani",
    description: "The blue one. Good shape, no writing. Solutions for odd exercises taped inside back cover." },
  { ownerEmail: "sara@muj.ac.in",   title: "The Norton Anthology of English Literature, Vol. 2",
    subject: "Literature", semester: 2, condition: "Used", price: 300, donate: false, campus: "Manipal University Jaipur",
    description: "Tissue-thin pages, all there. Read cover to cover. Will part with it only for a good home." },
  { ownerEmail: "neha@mnit.ac.in",  title: "DSA in Java - full semester notes + 200 problems",
    subject: "Computer Science", semester: 3, condition: "New", price: 0, donate: true, campus: "MNIT Jaipur",
    description: "Donating: recursion, trees, graphs, DP. Problems with two-line hints, not full solutions - you should still think." },
  { ownerEmail: "rahul@bits.ac.in", title: "Organic Chemistry - Clayden, Greeves, Warren",
    subject: "Chemistry", semester: 3, condition: "Good", price: 800, donate: false, campus: "BITS Pilani",
    description: "The colored one. Covers everything second-year throws at you and then some. A few yellow sticky notes still inside." },
  { ownerEmail: "isha@du.ac.in",    title: "Indian Economy since 1991 - curated readings + essays",
    subject: "Economics", semester: 6, condition: "New", price: 180, donate: false, campus: "Delhi University",
    description: "Essay questions from five years of papers with model answers. Made this for myself; sharing the pdf + printed copy." },
];

async function deleteSeededUsers(emailsSet) {
  // admin.listUsers is paginated; one page of 1000 is plenty for demo data.
  const { data } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of data.users || []) {
    if (emailsSet.has(u.email)) {
      const { error } = await sb.auth.admin.deleteUser(u.id);
      if (error) console.warn(`  (warn) couldn't delete ${u.email}: ${error.message}`);
    }
  }
}

(async function run() {
  try {
    const emails = new Set(USERS.map(u => u.email));

    console.log("Wiping any existing seed users...");
    await deleteSeededUsers(emails);

    console.log("Creating auth users (profile rows auto-created by trigger)...");
    const idByEmail = {};
    for (const u of USERS) {
      const { data, error } = await sb.auth.admin.createUser({
        email: u.email,
        password: u.password,
        email_confirm: true,
        user_metadata: { name: u.name, campus: u.campus },
      });
      if (error) { console.error(`  ! ${u.email}: ${error.message}`); continue; }
      idByEmail[u.email] = data.user.id;

      // Patch extra profile fields the trigger doesn't populate.
      const c = CAMPUSES[u.campus] || {};
      const { error: upErr } = await sb
        .from("profiles")
        .update({
          bio:          u.bio,
          avatar_color: u.avatar_color,
          latitude:     c.lat,
          longitude:    c.lng,
        })
        .eq("id", data.user.id);
      if (upErr) console.warn(`  (warn) profile patch for ${u.email}: ${upErr.message}`);
      process.stdout.write(".");
    }
    console.log(`\n  Created ${Object.keys(idByEmail).length}/${USERS.length} users.`);

    console.log("Creating listings...");
    let listingCount = 0;
    const createdListings = [];
    for (const l of LISTINGS) {
      const owner_id = idByEmail[l.ownerEmail];
      if (!owner_id) continue;
      const c = CAMPUSES[l.campus] || {};
      const { ownerEmail, ...rest } = l;
      const { data, error } = await sb.from("listings").insert({
        ...rest,
        owner_id,
        latitude:  c.lat,
        longitude: c.lng,
      }).select("id").single();
      if (error) { console.error(`  ! "${l.title}": ${error.message}`); continue; }
      listingCount++;
      createdListings.push({ id: data.id, ...rest });
    }
    console.log(`  ${listingCount}/${LISTINGS.length} listings created.`);

    // One seed conversation so the chat UI isn't empty.
    const rahul = idByEmail["rahul@bits.ac.in"];
    const neha  = idByEmail["neha@mnit.ac.in"];
    const clrs  = createdListings.find(l => l.title.startsWith("Introduction to Algorithms"));
    if (rahul && neha && clrs) {
      await sb.from("messages").insert([
        { from_id: rahul, to_id: neha,  listing_id: clrs.id,
          text: "Is CLRS still available? Can pick up weekend at LHC.", read: false },
        { from_id: neha,  to_id: rahul, listing_id: clrs.id,
          text: "Yes — free Saturday after 3?", read: true },
      ]);
      console.log("  Seeded one conversation (rahul <-> neha).");
    }

    console.log("\nDone.");
    console.log("Demo login: any seeded email + password 'demo1234'");
    process.exit(0);
  } catch (err) {
    console.error("Seed failed:", err);
    process.exit(1);
  }
})();
