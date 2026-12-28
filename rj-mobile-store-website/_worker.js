// RJ Mobile Store — Cloudflare Pages advanced mode (_worker.js + Workers KV)
// Dashboard direct-upload functions/ folder ko ignore karta hai, isliye
// poori API is ek file me inline hai. /api/* -> API, baaki env.ASSETS.
// KV binding: RJ_STORE (keys: products.json, admin.json, customers.json,
// orders.json, stats.json, settings.json, customer-secret.json,
// repairs.json, staff.json, staff-secret.json, activity.json,
// secondhand.json, owner-keys.json, forgot-challenge.json,
// referrals.json, spin.json, repair-requests.json, shiprocket-settings.json,
// shiprocket-token.json,
// push-vapid.json, push-subscriptions.json)
// Endpoints:
//   GET  /api/products  -> inventory {products:[...]} or {products:null};
//                          guest ko price masked (price:null, priceMask),
//                          valid customer/admin token par full price
//   POST /api/login     -> {email,password} -> {token}
//   POST /api/setup     -> one-time first password setup -> {token}
//   POST /api/products  -> {token, products} (or Authorization: Bearer) -> save inventory
//   POST /api/customer/register -> {name,mobile,pin,address?,pincode?,location?{lat,lng}} -> {token,profile}
//   POST /api/customer/login    -> {mobile,pin} -> {token,profile}
//   GET  /api/customer/me       -> Bearer customer token -> {profile}
//   POST /api/customer/profile  -> Bearer customer token -> update profile
//   POST /api/orders            -> record order (logged-in customer only) -> {orderId}
//   GET  /api/admin/customers   -> Bearer admin token -> customers (no hashes)
//   GET  /api/admin/orders      -> Bearer admin token -> orders newest first
//   GET/POST /api/admin/shiprocket/settings -> OWNER only -> Shiprocket
//        settings (API password kabhi wapas nahi bheja jata; staff 403)
//   POST /api/admin/shiprocket/test -> OWNER only -> connection test
//   POST /api/admin/shiprocket/send -> OWNER only -> RJ ke confirm par
//        Shiprocket order + courier AWB + pickup + label (resumable,
//        duplicate nahi; order aate hi apne aap dispatch NAHI hota)
//   POST /api/admin/shiprocket/track -> OWNER only -> taaza tracking sthiti
//   GET  /api/admin/repairs     -> OWNER only -> repair job cards (no sensitive)
//   POST /api/admin/repairs     -> OWNER only -> create repair job card
//   POST /api/admin/repairs/detail -> OWNER only -> one job + encrypted sensitive
//   POST /api/admin/repairs/update -> OWNER only -> edit/status a job card
//   POST /api/admin/repairs/delete -> OWNER only -> delete a job card
//   POST /api/repair/track      -> {jobId,mobile} -> public repair status
//   POST /api/repair/request    -> customer repair request + auto estimate
//   GET  /api/admin/repair-requests -> OWNER only -> requests + badge summary
//   POST /api/admin/repair-requests/detail|update|delete -> OWNER only
//   POST /api/staff/login       -> {username,password} -> staff token
//   POST /api/staff/repairs     -> staff/owner ENTRY ONLY -> create job card
//   POST /api/staff/secondhand-buy  -> staff/owner ENTRY ONLY -> kharid entry
//   POST /api/staff/secondhand-sell -> staff/owner ENTRY ONLY -> bikri by IMEI
//   GET  /api/owner-public-key  -> staff/owner -> owner public key (encrypt ke liye)
//   GET/POST /api/admin/owner-keys -> OWNER only -> Data Lock key setup/fetch
//   POST /api/admin/forgot/challenge -> {email} -> recovery-key challenge
//   POST /api/admin/forgot/reset -> {challengeId,nonce,newPassword} -> token
//        (Owner password bhoolne par: recovery key server par kabhi
//         plaintext nahi aati — browser private key kholkar server ka
//         encrypted nonce decrypt karke wapas bhejta hai, tabhi reset hota
//         hai. Sirf Owner/Admin ke liye hai, staff ke liye nahi.)
//   GET/POST /api/admin/staff   -> OWNER only -> staff list/create
//   POST /api/admin/staff/update|delete -> OWNER only
//   GET/POST /api/admin/secondhand -> OWNER only -> second-hand list/kharid
//   POST /api/admin/secondhand/detail|update|delete -> OWNER only
//   GET  /api/admin/activity    -> OWNER only -> recent activity
//   POST /api/referral/click    -> {code,deviceId,productId?} -> referral click (dedupe)
//   GET  /api/referral/me       -> customer token -> apna code/coupons/stats
//   POST /api/referral/coupon/validate -> customer token -> coupon check
//   GET  /api/admin/referrals   -> OWNER only -> Refer & Earn data (staff 403)
//   GET  /api/spin/me           -> customer token -> aaj ka spin + bache coupon
//   POST /api/spin              -> customer token -> roz 1 spin + bache
//                                  extra spin (dost ke pehle spin par mile)
//   POST /api/spin/coupon/validate -> customer token -> RJSPIN coupon check
//   GET  /api/admin/spin        -> OWNER only -> Spin & Win data (staff 403)
//   GET  /api/admin/push        -> OWNER only -> VAPID public key + devices
//   POST /api/admin/push/subscribe|unsubscribe|test -> OWNER only
//
// Staff = sirf entry submit. Staff ko koi list/detail/update/delete nahi
// milta, apni entry bhi wapas nahi padh sakta. Sensitive jaankari (phone
// lock, poori ID + photo, address, signature, bill photo) browser me hi
// owner ki public key se encrypt hokar aati hai — KV par sirf ciphertext
// rehta hai, server use padh hi nahi sakta. Sirf owner ka browser apni
// private key (admin password / recovery key se khulti hai) se decrypt
// karke dikhata hai.
//   POST /api/visit             -> {visitorId,path} -> free visitor counter
//   GET  /api/admin/stats       -> Bearer admin token -> visitor stats
//
// Admin password modes:
//   1. ADMIN_PASSWORD env var set  -> env mode (takes precedence).
//   2. Else KV "admin.json"        -> salted PBKDF2 hash set via /api/setup.
//   3. Neither                     -> login returns 503 setup_required and
//      /api/setup may be used exactly once (first-time setup only; after a
//      password exists, setup always returns 409).
// Workers runtime: Node crypto module nahi hota, isliye WebCrypto use hota hai.
// Password/PIN hashing: PBKDF2-SHA256, 50k iterations (free plan CPU limit
// ke hisaab se tradeoff; purana hashing Workers me available nahi hai).
const PBKDF2_ITERATIONS = 50000;
const HASH_BYTES = 32; // 64 hex chars

const textEnc = new TextEncoder();
function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function randomHex(nBytes) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(nBytes)));
}
async function sha256Bytes(str) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", textEnc.encode(String(str))));
}
async function sha256Hex(str) {
  return bytesToHex(await sha256Bytes(str));
}
async function hmacB64url(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw", textEnc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, textEnc.encode(String(message)));
  return b64url(new Uint8Array(sig));
}

const PRODUCTS_KEY = "products.json";
const ADMIN_KEY = "admin.json";
const CUSTOMERS_KEY = "customers.json";
const ORDERS_KEY = "orders.json";
const CUSTOMER_SECRET_KEY = "customer-secret.json";
const STATS_KEY = "stats.json";
const SETTINGS_KEY = "settings.json";
const REPAIRS_KEY = "repairs.json";
const STAFF_KEY = "staff.json";
const STAFF_SECRET_KEY = "staff-secret.json";
const ACTIVITY_KEY = "activity.json";
const SECONDHAND_KEY = "secondhand.json";
const OWNER_KEYS_KEY = "owner-keys.json";
const FORGOT_CHALLENGE_KEY = "forgot-challenge.json";
const REFERRALS_KEY = "referrals.json";
const SPIN_KEY = "spin.json";
const REPAIR_REQUESTS_KEY = "repair-requests.json";
const SHIPROCKET_SETTINGS_KEY = "shiprocket-settings.json";
const SHIPROCKET_TOKEN_KEY = "shiprocket-token.json";
const PUSH_VAPID_KEY = "push-vapid.json";
const PUSH_SUBS_KEY = "push-subscriptions.json";
const ATTENDANCE_KEY = "attendance.json";
const ATTENDANCE_SETTINGS_KEY = "attendance-settings.json";
const SEED_MEIBO_KEY = "seed-meibo-tempered-v1.json";
const SEED_SAMSUNG_COVER_KEY = "seed-samsung-ultra-cover-v1.json";
const SEED_MEIBO_PREMIUM_KEY = "seed-meibo-premium-v1.json";
// MEIBO tempered glass — RJ ne 2026-12-23 ko add karne ko kaha.
// Pehli baar products load hone par ye KV inventory ke aakhir me jud
// jayega (purane products bilkul nahi badlenge). Marker key ki wajah
// se ek hi baar judega — RJ Admin se price/models badal ya delete
// kare to waisa hi rahega, dobara nahi judega.
const SEED_MEIBO_PRODUCT = {
  id: "meibo-arc-tempered-glass",
  name: "MEIBO ARC Borderless Tempered Glass",
  price: 249,
  img: "assets/meibo-arc-tempered-glass.jpg",
  category: "Cover & Tempered Glass",
  desc: "ARC Borderless ultra curved screen protector — 9H hardness tempered glass, HD clarity, anti-fingerprint, oil/dirt resistance. Order karte samay apna iPhone model chuniye, wahi model bheja jayega.",
  offer: 30,
  stock: null,
  inStock: true,
  featured: true,
  featuredRank: 2,
  models: ["iPhone 13", "iPhone 14", "iPhone 15", "iPhone 16", "iPhone 17",
    "iPhone 15 Pro", "iPhone 15 Pro Max", "iPhone 14 Pro Max",
    "iPhone 18 Pro", "iPhone 18 Pro Max", "iPhone Duo"],
};
// Samsung Ultra Premium Cover — RJ ne 2026-12-23 ko add karne ko kaha.
// MEIBO ki tarah ek hi baar seed hoga, lekin premium highlight ke liye
// products ke sabse upar (shuru me) judega. Marker ki wajah se RJ
// delete kare to dobara nahi judega.
const SEED_SAMSUNG_COVER_PRODUCT = {
  id: "samsung-ultra-premium-cover",
  name: "Samsung Ultra Premium MagSafe Cover",
  price: 1499,
  img: "assets/samsung-ultra-cover-brown.jpg",
  category: "Cover & Tempered Glass",
  desc: "Premium leather-finish MagSafe cover — wireless charging support, camera protection, drop protection aur slim premium look. Order karte samay apna Samsung Ultra model aur color chuniye, wahi bheja jayega.",
  offer: 30,
  stock: null,
  inStock: true,
  featured: true,
  featuredRank: 1,
  models: ["Samsung S23 Ultra", "Samsung S24 Ultra", "Samsung S25 Ultra", "Samsung S26 Ultra"],
  colors: ["Black", "Brown", "Grey"],
  colorImgs: {
    Brown: "assets/samsung-ultra-cover-brown.jpg",
    Grey: "assets/samsung-ultra-cover-grey.jpg",
  },
};
// Product ke models saaf karo: list ya comma-wali string, khaali hatao,
// dohra hatao, zyada se zyada 40 model, har naam 60 akshar tak.
function cleanModels(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") list = raw.split(",");
  const out = [];
  for (const m of list) {
    const name = cleanStr(m, 60);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= 40) break;
  }
  return out;
}
// Colors bhi models ki tarah saaf karo (list ya comma string).
function cleanColors(raw) { return cleanModels(raw); }
// Color ke hisaab se photo: sirf sahi image path/URL rakho.
function cleanColorImgs(raw) {
  const out = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const color = cleanStr(k, 60);
      const img = typeof v === "string" ? v.trim() : "";
      if (color && validImage(img)) out[color] = img;
      if (Object.keys(out).length >= 20) break;
    }
  }
  return out;
}
const REFERRAL_VISITOR_PCT = 2;   // visitor ko pehle order par extra OFF
const REFERRAL_COUPON_PCT = 5;    // refer karne wale ka coupon
const REFERRAL_COUPON_MIN = 5000; // coupon sirf Rs5,000+ order par
const REFERRAL_COUPON_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 din
const PRIME_ORDER_TARGET = 3; // 3 order pure = Prime
const PRIME_PCT = 3;          // Prime ko har order par extra 3% OFF
const MAX_REFERRAL_CLICKS = 5000;
const MAX_REFERRAL_COUPONS = 5000;
const FORGOT_CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minute
const FORGOT_MAX_ATTEMPTS = 5;
const DEFAULT_ADMIN_EMAIL = "rjmobileinfo@gmail.com";
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 256;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CUSTOMER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_CUSTOMERS = 10000;
const MAX_ORDERS = 1000;
const MAX_REPAIRS = 2000;
const MAX_REPAIR_REQUESTS = 500;
const MAX_REPAIR_REQUEST_PHOTOS = 2;
const MAX_REPAIR_REQUEST_PHOTO_CHARS = 420000; // ek compressed photo
const MAX_REPAIR_REQUEST_PHOTOS_TOTAL_CHARS = 700000;
const MAX_REPAIR_REQUESTS_PER_MOBILE_DAY = 3;
const MAX_SECOND_HAND = 2000;
const MAX_ACTIVITY = 500;
const MAX_STAFF = 50;
const MAX_PRODUCTS = 500;
const MAX_UNIQUES_PER_DAY = 5000;
const MAX_TOTAL_UNIQUES = 20000;
const STATS_KEEP_DAYS = 90;
const MAX_IMAGE_CHARS = 560000; // ~400KB binary as base64 data URL
const MAX_SENSITIVE_DATA_CHARS = 2500000; // encrypted bundle base64 limit (~1.8MB)

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

// Timing-safe string compare (hash first so lengths always match).
async function safeEqual(a, b) {
  const [ha, hb] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

function b64url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function bytesToB64(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64urlDecodeToString(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function b64urlEncodeString(str) {
  return b64url(textEnc.encode(str));
}

async function hashPassword(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey(
    "raw", textEnc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations },
    key, HASH_BYTES * 8);
  return bytesToHex(bits);
}

async function verifyPasswordHash(password, saltHex, expectedHashHex, iterations) {
  try {
    const actual = await hashPassword(password, saltHex, iterations || PBKDF2_ITERATIONS);
    return await safeEqual(actual, String(expectedHashHex || ""));
  } catch (e) {
    return false;
  }
}

// Token-signing secret for stored-hash mode. Derived from the stored hash, so
// replacing/resetting the password invalidates previously issued tokens.
function storedTokenSecret(hashHex) {
  return "rj-admin-token:" + String(hashHex);
}

function isValidStoredAdmin(data) {
  return !!data && typeof data === "object" &&
    typeof data.email === "string" && data.email.includes("@") &&
    typeof data.salt === "string" && /^[0-9a-f]{32,}$/i.test(data.salt) &&
    typeof data.hash === "string" &&
    new RegExp("^[0-9a-f]{" + HASH_BYTES * 2 + "}$", "i").test(data.hash);
}

async function makeToken(email, secret, now = Date.now()) {
  const payload = b64urlEncodeString(JSON.stringify({ type: "admin", email, exp: now + TOKEN_TTL_MS }));
  const sig = await hmacB64url(secret, payload);
  return payload + "." + sig;
}

async function verifyToken(token, secret, now = Date.now()) {
  if (!token || typeof token !== "string" || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = await hmacB64url(secret, payload);
  if (!(await safeEqual(sig, expected))) return false;
  try {
    const data = JSON.parse(b64urlDecodeToString(payload));
    if (data.type && data.type !== "admin") return false;
    return typeof data.exp === "number" && data.exp > now;
  } catch (e) {
    return false;
  }
}

function cleanStr(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function validImage(img) {
  if (typeof img !== "string" || !img) return false;
  if (img.startsWith("data:image/")) {
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img) &&
      img.length <= MAX_IMAGE_CHARS;
  }
  // Existing site assets / icons, or an https image URL. No path traversal.
  if (/^(assets|icons)\/[A-Za-z0-9._\-/]+$/.test(img) && !img.includes("..")) return true;
  if (/^https:\/\/[^\s"'<>]+$/.test(img) && img.length <= 500) return true;
  return false;
}

// Returns {products:[sanitized]} or {error:"..."}
function validateProducts(input) {
  if (!Array.isArray(input)) return { error: "products_array_required" };
  if (input.length > MAX_PRODUCTS) return { error: "too_many_products" };
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { error: "invalid_product" };
    const id = raw.id;
    if (!(typeof id === "number" && Number.isFinite(id)) &&
        !(typeof id === "string" && /^[A-Za-z0-9_\-]{1,40}$/.test(id))) {
      return { error: "invalid_product_id" };
    }
    if (seen.has(String(id))) return { error: "duplicate_product_id" };
    seen.add(String(id));

    const name = cleanStr(raw.name, 140);
    if (!name) return { error: "invalid_product_name" };

    const price = Math.round(Number(raw.price));
    if (!Number.isFinite(price) || price < 0 || price > 10000000) {
      return { error: "invalid_product_price" };
    }

    const img = typeof raw.img === "string" ? raw.img.trim() : "";
    if (!validImage(img)) return { error: "invalid_product_image" };

    let offer = Math.round(Number(raw.offer));
    if (!Number.isFinite(offer)) offer = 5;
    offer = Math.min(90, Math.max(0, offer));

    let stock = null;
    if (raw.stock !== null && raw.stock !== undefined && raw.stock !== "") {
      stock = Math.round(Number(raw.stock));
      if (!Number.isFinite(stock) || stock < 0 || stock > 100000) {
        return { error: "invalid_product_stock" };
      }
    }

    let inStock = raw.inStock !== false;
    if (stock === 0) inStock = false;

    out.push({
      id,
      name,
      price,
      img,
      category: cleanStr(raw.category || raw.cat, 60) || "General",
      desc: cleanStr(raw.desc || raw.features, 1000),
      offer,
      stock,
      inStock,
      models: cleanModels(raw.models),
      colors: cleanColors(raw.colors),
      colorImgs: cleanColorImgs(raw.colorImgs),
      featured: raw.featured === true,
      featuredRank: raw.featured === true && Number(raw.featuredRank) >= 1
        ? Math.min(999, Math.round(Number(raw.featuredRank)))
        : (raw.featured === true ? 999 : null),
    });
  }
  return { products: out };
}


function normalizeMobile(v) {
  let m = String(v || "").replace(/[\s\-()]/g, "");
  if (m.startsWith("+91")) m = m.slice(3);
  else if (/^91\d{10}$/.test(m)) m = m.slice(2);
  else if (/^0\d{10}$/.test(m)) m = m.slice(1);
  return /^[6-9]\d{9}$/.test(m) ? m : "";
}

async function makeCustomerToken(mobile, secret, now = Date.now()) {
  const payload = b64urlEncodeString(JSON.stringify({
    type: "customer", mobile, exp: now + CUSTOMER_TOKEN_TTL_MS,
  }));
  const sig = await hmacB64url(secret, payload);
  return payload + "." + sig;
}

async function verifyCustomerToken(token, secret, now = Date.now()) {
  if (!token || typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = await hmacB64url(secret, payload);
  if (!(await safeEqual(sig, expected))) return null;
  try {
    const data = JSON.parse(b64urlDecodeToString(payload));
    if (data.type !== "customer" || !normalizeMobile(data.mobile)) return null;
    if (typeof data.exp !== "number" || data.exp <= now) return null;
    return data;
  } catch (e) {
    return null;
  }
}

// Optional live location {lat,lng} customer ke phone se aati hai.
// mapsUrl hamesha server banata hai (client ke bheje URL par bharosa nahi).
// Returns {ok:true, location:null|{lat,lng,mapsUrl}} ya {ok:false}.
function cleanLocation(v) {
  if (v === undefined || v === null) return { ok: true, location: null };
  if (typeof v !== "object" || Array.isArray(v)) return { ok: false };
  const lat = Number(v.lat);
  const lng = Number(v.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { ok: false };
  }
  const rLat = Math.round(lat * 1e6) / 1e6;
  const rLng = Math.round(lng * 1e6) / 1e6;
  return {
    ok: true,
    location: {
      lat: rLat,
      lng: rLng,
      mapsUrl: "https://www.google.com/maps?q=" + rLat + "," + rLng,
    },
  };
}

function publicProfile(c) {
  return {
    name: c.name || "",
    mobile: c.mobile || "",
    address: c.address || "",
    city: c.city || "",
    state: c.state || "",
    pincode: c.pincode || "",
    location: cleanLocation(c.location).location || null,
    createdAt: c.createdAt || null,
    lastLoginAt: c.lastLoginAt || null,
  };
}

/* Prime Customer: orders.json se customer ke order gino (mobile se).
   3 order pure hote hi Prime; 4th order se extra 3% OFF. */
function primeOrderCount(orders, mobile) {
  if (!Array.isArray(orders) || !mobile) return 0;
  return orders.filter((o) => o && o.customerMobile === mobile).length;
}
function primeInfo(orderCount) {
  const count = Math.max(0, Math.round(Number(orderCount) || 0));
  return {
    orderCount: count,
    prime: count >= PRIME_ORDER_TARGET,
    ordersLeft: Math.max(0, PRIME_ORDER_TARGET - count),
    primeTarget: PRIME_ORDER_TARGET,
    primePct: PRIME_PCT,
  };
}

function bearerToken(req, body) {
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7);
  return body && typeof body.token === "string" ? body.token : "";
}

function cleanMoney(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(100000000, Math.max(0, n)) : 0;
}

// Price masking for guests: first 2 digits (price>=100) or first 1 digit
// (price<100) dikhte hain, baaki stars. 199->₹19**, 13999->₹13**, 99->₹9*, 19->₹1*
function maskPrice(price) {
  const digits = String(Math.max(0, Math.round(Number(price) || 0)));
  if (digits.length <= 1) return "₹*";
  if (digits.length === 2) return "₹" + digits.slice(0, 1) + "*";
  return "₹" + digits.slice(0, 2) + "**";
}

function maskProduct(product) {
  const offer = 30; // DEMO: हर product पर Prepaid UPI से 30% OFF
  const prepaid = Math.round((Number(product.price) || 0) * (100 - offer) / 100);
  return {
    ...product,
    price: null,
    priceMask: maskPrice(product.price),
    prepaidPriceMask: maskPrice(prepaid),
  };
}



/* ---------- Repair Job Cards (RJ Mobile Repairing) ---------- */
const REPAIR_STATUSES = ["received", "in_queue", "repairing", "ready", "delivered", "cancelled"];

/* Sensitive bundle: phone lock, poori ID (number + aage/peeche photo),
   poora address, signature photo, bill photo — ye sab browser me hi
   owner ki RSA public key se band AES-GCM key ke saath encrypt hokar
   aata hai. Server sirf format/size check karta hai, andar ka data
   server padh hi nahi sakta. Format: {v:1, wrappedKey, iv, data} base64. */
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
function cleanSensitive(v) {
  if (v === undefined || v === null || v === "") return { value: null };
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    return { error: "invalid_sensitive" };
  }
  const wrappedKey = typeof v.wrappedKey === "string" ? v.wrappedKey : "";
  const iv = typeof v.iv === "string" ? v.iv : "";
  const data = typeof v.data === "string" ? v.data : "";
  if (v.v !== 1 || !wrappedKey || wrappedKey.length > 2000 || !B64_RE.test(wrappedKey) ||
      !iv || iv.length > 64 || !B64_RE.test(iv) || !data || !B64_RE.test(data)) {
    return { error: "invalid_sensitive" };
  }
  if (data.length > MAX_SENSITIVE_DATA_CHARS) {
    return { error: "sensitive_too_large" };
  }
  return { value: { v: 1, wrappedKey, iv, data } };
}
// Purane (kabhi live nahi hue) plaintext sensitive fields agar kisi record
// me hon to list/detail/update me kabhi bahar na jayein, save par mit jayein.
const LEGACY_SENSITIVE_FIELDS = [
  "lockType", "lockValue", "lockClearedAt", "idProofType", "idProofLast4",
  "billPhoto", "sellerIdType", "sellerIdLast4", "purchaseBillPhoto",
];
function stripSensitive(record, extra) {
  const out = { ...record };
  delete out.sensitive;
  delete out.saleSensitive;
  for (const f of LEGACY_SENSITIVE_FIELDS) delete out[f];
  return { ...out, ...(extra || {}) };
}

function cleanRepairStr(v, max) {
  return String(v == null ? "" : v)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}
function repairMoney(v) {
  if (v === undefined || v === null || v === "") return { ok: true, value: 0 };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return { ok: false, value: 0 };
  return { ok: true, value: Math.round(n) };
}
function repairBalance(r) {
  const total = Number(r.finalAmount) > 0 ? Number(r.finalAmount) : Number(r.estimate) || 0;
  return Math.max(0, total - (Number(r.totalPaid) || 0));
}
// Returns {fields:{...}} or {error:"code"}. Input may be a merged
// existing job + edits (quick status change), so every field is
// re-validated/sanitized server-side on each save.
function validateRepairInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "invalid_repair" };
  }
  const customerName = cleanRepairStr(input.customerName, 80);
  if (customerName.length < 2) return { error: "invalid_customer_name" };
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) return { error: "invalid_mobile" };
  const device = cleanRepairStr(input.device, 80);
  if (!device) return { error: "invalid_device" };
  const imei = String(input.imei == null ? "" : input.imei).replace(/[\s-]/g, "");
  if (imei && !/^\d{14,17}$/.test(imei)) return { error: "invalid_imei" };
  const problem = cleanRepairStr(input.problem, 500);
  if (!problem) return { error: "invalid_problem" };
  const estimate = repairMoney(input.estimate);
  const advance = repairMoney(input.advance);
  const finalAmount = repairMoney(input.finalAmount);
  const paidIn = (input.totalPaid === undefined || input.totalPaid === null || input.totalPaid === "")
    ? advance : repairMoney(input.totalPaid);
  if (!estimate.ok || !advance.ok || !finalAmount.ok || !paidIn.ok) {
    return { error: "invalid_amount" };
  }
  const totalPaid = Math.max(paidIn.value, advance.value);
  const status = cleanRepairStr(input.status || "received", 20);
  if (!REPAIR_STATUSES.includes(status)) return { error: "invalid_status" };
  const promisedDate = cleanRepairStr(input.promisedDate, 10);
  if (promisedDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(promisedDate) ||
        isNaN(new Date(promisedDate + "T12:00:00Z").getTime())) {
      return { error: "invalid_promised_date" };
    }
  }
  let warrantyDays = 0;
  if (input.warrantyDays !== undefined && input.warrantyDays !== null && input.warrantyDays !== "") {
    warrantyDays = Math.round(Number(input.warrantyDays));
    if (!Number.isFinite(warrantyDays) || warrantyDays < 0 || warrantyDays > 3650) {
      return { error: "invalid_warranty" };
    }
  }
  return { fields: {
    customerName, mobile, device, imei, problem,
    estimate: estimate.value, advance: advance.value,
    finalAmount: finalAmount.value, totalPaid, status,
    technician: cleanRepairStr(input.technician, 60),
    promisedDate, warrantyDays,
    notes: cleanRepairStr(input.notes, 1000),
  } };
}
function makeRepairId(existing, now) {
  const key = kolkataDateKey(now); // YYYY-MM-DD (Asia/Kolkata)
  const prefix = "RJR-" + key.slice(2, 4) + key.slice(5, 7) + key.slice(8, 10) + "-";
  const taken = new Set(existing.map((r) => String(r.id || "").toUpperCase()));
  for (let i = 0; i < 50; i++) {
    const id = prefix + randomHex(2).toUpperCase();
    if (!taken.has(id)) return id;
  }
  return prefix + Date.now().toString(36).toUpperCase().slice(-4);
}
// Owner list view: sensitive ciphertext NAHI jata (list halki rahe),
// sirf hasSensitive flag. Ciphertext sirf detail endpoint deta hai.
function adminRepair(r) {
  return stripSensitive(r, {
    balance: repairBalance(r),
    hasSensitive: !!r.sensitive,
  });
}
// Staff ko submit ke baad sirf receipt wali jaankari (ID/lock/photo/notes nahi).
function receiptRepair(r) {
  return {
    id: r.id, customerName: r.customerName, mobile: r.mobile,
    device: r.device, imei: r.imei || "", problem: r.problem,
    estimate: Number(r.estimate) || 0, advance: Number(r.advance) || 0,
    finalAmount: Number(r.finalAmount) || 0,
    totalPaid: Number(r.totalPaid) || 0, balance: repairBalance(r),
    status: r.status, promisedDate: r.promisedDate || "",
    warrantyDays: Number(r.warrantyDays) || 0,
    createdAt: r.createdAt || null,
  };
}
// Public tracking view: no IMEI, mobile, name, technician, notes,
// phone lock, ID proof or bill photo — sirf status wali jaankari.
function publicRepair(r) {
  return {
    id: r.id, status: r.status, device: r.device, problem: r.problem,
    estimate: Number(r.estimate) || 0,
    finalAmount: Number(r.finalAmount) || 0,
    totalPaid: Number(r.totalPaid) || 0,
    balance: repairBalance(r),
    promisedDate: r.promisedDate || "",
    warrantyDays: Number(r.warrantyDays) || 0,
    createdAt: r.createdAt || null,
    updatedAt: r.updatedAt || null,
    deliveredAt: r.deliveredAt || null,
  };
}


/* ---------- Repair Requests (customer website se) ---------- */
const REPAIR_REQUEST_PROBLEMS = {
  screen: { label: "Screen / Display", min: 1200, max: 4500 },
  battery: { label: "Battery", min: 800, max: 1800 },
  charging: { label: "Charging Port / Charging Problem", min: 500, max: 1200 },
  software: { label: "Software / FRP Unlock", min: 500, max: 1500 },
  water: { label: "Paani gira / Water Damage", min: 1000, max: 3000 },
  motherboard: { label: "Motherboard / IC Level", min: 1500, max: 4000 },
  speaker_mic: { label: "Speaker / Mic", min: 500, max: 1000 },
  camera: { label: "Camera", min: 1000, max: 3500 },
  back_panel: { label: "Back Panel", min: 600, max: 1500 },
  other: { label: "Kuch aur problem", min: null, max: null },
};
const REPAIR_REQUEST_STATUSES = ["new", "seen", "converted", "completed", "closed"];
function repairRequestTier(device) {
  const d = " " + String(device || "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  if (/\biphone\b/.test(d) || /\bgalaxy\s*(s|z)\s*\d/.test(d) ||
      /\bsamsung\s*s\s*\d/.test(d) || /\bpixel\s*\d+\s*pro\b/.test(d) ||
      /\boneplus\s*(10|11|12|13)\b/.test(d) || /\bgalaxy\s*(fold|flip)\b/.test(d)) {
    return "premium";
  }
  if (/\b(itel|infinix|tecno|lava|micromax|karbonn)\b/.test(d) ||
      /\b(redmi|realme|poco)\s*(a|c)\s*\d/.test(d) ||
      /\bgalaxy\s*(a0|m0)\d/.test(d) || /\bsamsung\s*(a0|m0)\d/.test(d)) {
    return "budget";
  }
  return "mid";
}
function roundEstimate(v) { return Math.max(100, Math.round(v / 100) * 100); }
function repairRequestEstimate(problemType, device) {
  const p = REPAIR_REQUEST_PROBLEMS[problemType] || REPAIR_REQUEST_PROBLEMS.other;
  const tier = repairRequestTier(device);
  if (p.min === null) {
    return { problemType: problemType in REPAIR_REQUEST_PROBLEMS ? problemType : "other",
      problemLabel: p.label, tier, estimateMin: null, estimateMax: null,
      estimateText: "दुकान पर check करके बताया जाएगा" };
  }
  let min = p.min, max = p.max;
  if (tier === "premium") { min = roundEstimate(min * 1.5); max = roundEstimate(max * 1.8); }
  if (tier === "budget") { min = roundEstimate(min * 0.8); max = roundEstimate(max * 0.75); }
  if (max <= min) max = min + 300;
  return { problemType, problemLabel: p.label, tier,
    estimateMin: min, estimateMax: max,
    estimateText: "₹" + min.toLocaleString("en-IN") + " – ₹" + max.toLocaleString("en-IN") };
}
function cleanRepairRequestPhotos(v) {
  if (v === undefined || v === null || v === "") return { value: [] };
  if (!Array.isArray(v) || v.length > MAX_REPAIR_REQUEST_PHOTOS) {
    return { error: "invalid_photo" };
  }
  const out = [];
  let total = 0;
  for (const img of v) {
    if (typeof img !== "string" ||
        !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(img) ||
        img.length > MAX_REPAIR_REQUEST_PHOTO_CHARS) {
      return { error: img && img.length > MAX_REPAIR_REQUEST_PHOTO_CHARS
        ? "photo_too_large" : "invalid_photo" };
    }
    total += img.length;
    if (total > MAX_REPAIR_REQUEST_PHOTOS_TOTAL_CHARS) {
      return { error: "photo_too_large" };
    }
    out.push(img);
  }
  return { value: out };
}
function validateRepairRequestInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "invalid_repair_request" };
  }
  if (cleanRepairStr(input.website, 100)) return { error: "invalid_repair_request" };
  const customerName = cleanRepairStr(input.customerName, 80);
  if (customerName.length < 2) return { error: "invalid_customer_name" };
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) return { error: "invalid_mobile" };
  const device = cleanRepairStr(input.device, 80);
  if (device.length < 2) return { error: "invalid_device" };
  const problemType = cleanRepairStr(input.problemType, 30);
  if (!REPAIR_REQUEST_PROBLEMS[problemType]) return { error: "invalid_problem_type" };
  const problemDetail = cleanRepairStr(input.problemDetail, 1000);
  if (problemType === "other" && problemDetail.length < 3) {
    return { error: "invalid_problem_detail" };
  }
  const photos = cleanRepairRequestPhotos(input.photos);
  if (photos.error) return { error: photos.error };
  return { fields: { customerName, mobile, device, problemType, problemDetail,
    photos: photos.value, ...repairRequestEstimate(problemType, device) } };
}
function makeRepairRequestId(existing, now) {
  const key = kolkataDateKey(now);
  const prefix = "RR-" + key.slice(2, 4) + key.slice(5, 7) + key.slice(8, 10) + "-";
  const taken = new Set(existing.map((r) => String(r.id || "").toUpperCase()));
  for (let i = 0; i < 50; i++) {
    const id = prefix + randomHex(2).toUpperCase();
    if (!taken.has(id)) return id;
  }
  return prefix + Date.now().toString(36).toUpperCase().slice(-4);
}
function publicRepairRequest(r) {
  return { id: r.id, customerName: r.customerName, mobile: r.mobile,
    device: r.device, problemType: r.problemType, problemLabel: r.problemLabel,
    problemDetail: r.problemDetail || "", tier: r.tier || "mid",
    estimateMin: r.estimateMin, estimateMax: r.estimateMax,
    estimateText: r.estimateText, status: r.status || "new",
    photoCount: Array.isArray(r.photos) ? r.photos.length : 0,
    convertedJobId: r.convertedJobId || "",
    createdAt: r.createdAt || null, updatedAt: r.updatedAt || null };
}
function repairRequestSummary(list) {
  return { total: list.length,
    newCount: list.filter((r) => (r.status || "new") === "new").length,
    seenCount: list.filter((r) => r.status === "seen").length,
    convertedCount: list.filter((r) => r.status === "converted").length,
    completedCount: list.filter((r) => r.status === "completed").length };
}

/* ---------- Second-hand phones (kharid / bikri record) ---------- */
// Plaintext: device/IMEI/keemat/seller-buyer naam+mobile (owner search ke
// liye). Sensitive (seller/buyer ka poora address, ID number+photo, bill
// photo, signature) encrypted bundle me rehta hai — kharid ka `sensitive`,
// bikri ka `saleSensitive`.
function cleanShDate(v) {
  const d = cleanRepairStr(v, 10);
  if (!d) return { ok: true, value: "" };
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    !isNaN(new Date(d + "T12:00:00Z").getTime());
  return { ok, value: ok ? d : "" };
}
function cleanShWarranty(v) {
  if (v === undefined || v === null || v === "") return { ok: true, value: 0 };
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 3650) return { ok: false, value: 0 };
  return { ok: true, value: n };
}
function cleanImei(v) {
  return String(v == null ? "" : v).replace(/[\s-]/g, "");
}
// Kharid entry ke plaintext fields.
function validateSecondHandBuyInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "invalid_secondhand" };
  }
  const device = cleanRepairStr(input.device, 80);
  if (!device) return { error: "invalid_device" };
  const imei = cleanImei(input.imei);
  if (!imei || !/^\d{14,17}$/.test(imei)) return { error: "invalid_imei" };
  const purchasePrice = repairMoney(input.purchasePrice);
  if (!purchasePrice.ok || purchasePrice.value <= 0) {
    return { error: "invalid_amount" };
  }
  const sellerName = cleanRepairStr(input.sellerName, 80);
  if (sellerName.length < 2) return { error: "invalid_seller_name" };
  const sellerMobile = input.sellerMobile ? normalizeMobile(input.sellerMobile) : "";
  if (input.sellerMobile && !sellerMobile) return { error: "invalid_mobile" };
  const purchaseDate = cleanShDate(input.purchaseDate);
  if (!purchaseDate.ok) return { error: "invalid_date" };
  return { fields: {
    device, imei,
    condition: cleanRepairStr(input.condition, 120),
    storage: cleanRepairStr(input.storage, 40),
    color: cleanRepairStr(input.color, 40),
    purchaseDate: purchaseDate.value,
    purchasePrice: purchasePrice.value,
    sellerName, sellerMobile,
    notes: cleanRepairStr(input.notes, 1000),
  } };
}
// Bikri entry ke plaintext fields (IMEI se stock wala phone match hota hai).
function validateSecondHandSellInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "invalid_secondhand" };
  }
  const imei = cleanImei(input.imei);
  if (!imei || !/^\d{14,17}$/.test(imei)) return { error: "invalid_imei" };
  const salePrice = repairMoney(input.salePrice);
  if (!salePrice.ok || salePrice.value <= 0) return { error: "invalid_amount" };
  const buyerName = cleanRepairStr(input.buyerName, 80);
  if (buyerName.length < 2) return { error: "invalid_buyer_name" };
  const buyerMobile = input.buyerMobile ? normalizeMobile(input.buyerMobile) : "";
  if (input.buyerMobile && !buyerMobile) return { error: "invalid_mobile" };
  const saleDate = cleanShDate(input.saleDate);
  if (!saleDate.ok) return { error: "invalid_date" };
  const warranty = cleanShWarranty(input.warrantyDays);
  if (!warranty.ok) return { error: "invalid_warranty" };
  return { fields: {
    imei,
    saleDate: saleDate.value,
    salePrice: salePrice.value,
    buyerName, buyerMobile,
    warrantyDays: warranty.value,
  } };
}
// Owner edit: kharid + bikri dono ke plaintext fields ek saath.
function validateSecondHandInput(input) {
  const buy = validateSecondHandBuyInput(input);
  if (buy.error) return buy;
  const status = cleanRepairStr(input.status || "in_stock", 20);
  if (!["in_stock", "sold"].includes(status)) return { error: "invalid_status" };
  if (status === "in_stock") {
    return { fields: { ...buy.fields, status, saleDate: "", salePrice: 0,
      buyerName: "", buyerMobile: "", warrantyDays: 0 } };
  }
  const sell = validateSecondHandSellInput(input);
  if (sell.error) return sell;
  const { imei, ...saleFields } = sell.fields;
  return { fields: { ...buy.fields, status, ...saleFields } };
}
function makeSecondHandId(existing, now) {
  const key = kolkataDateKey(now);
  const prefix = "SH-" + key.slice(2, 4) + key.slice(5, 7) + key.slice(8, 10) + "-";
  const taken = new Set(existing.map((r) => String(r.id || "").toUpperCase()));
  for (let i = 0; i < 50; i++) {
    const id = prefix + randomHex(2).toUpperCase();
    if (!taken.has(id)) return id;
  }
  return prefix + Date.now().toString(36).toUpperCase().slice(-4);
}
// Owner list view: ciphertext nahi, sirf flags + profit.
function adminSecondHand(r) {
  return stripSensitive(r, {
    hasSensitive: !!r.sensitive,
    hasSaleSensitive: !!r.saleSensitive,
    profit: r.status === "sold"
      ? (Number(r.salePrice) || 0) - (Number(r.purchasePrice) || 0) : null,
  });
}
// Staff ko submit ke baad sirf receipt wali jaankari.
function receiptSecondHand(r) {
  return {
    id: r.id, device: r.device, imei: r.imei || "",
    condition: r.condition || "", storage: r.storage || "", color: r.color || "",
    purchaseDate: r.purchaseDate || "",
    purchasePrice: Number(r.purchasePrice) || 0,
    sellerName: r.sellerName, sellerMobile: r.sellerMobile || "",
    status: r.status, saleDate: r.saleDate || "",
    salePrice: Number(r.salePrice) || 0,
    buyerName: r.buyerName || "", buyerMobile: r.buyerMobile || "",
    warrantyDays: Number(r.warrantyDays) || 0,
    createdAt: r.createdAt || null,
  };
}
function publicStaff(st) {
  return { id: st.id, name: st.name || "", username: st.username || "",
    active: st.active !== false, createdAt: st.createdAt || null };
}
async function makeStaffToken(staff, secret, now = Date.now()) {
  const payload = b64urlEncodeString(JSON.stringify({
    type: "staff", staffId: staff.id, name: staff.name,
    username: staff.username, exp: now + TOKEN_TTL_MS,
  }));
  const sig = await hmacB64url(secret, payload);
  return payload + "." + sig;
}
async function verifyStaffToken(token, secret, now = Date.now()) {
  if (!token || typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = await hmacB64url(secret, payload);
  if (!(await safeEqual(sig, expected))) return null;
  try {
    const data = JSON.parse(b64urlDecodeToString(payload));
    if (data.type !== "staff" || !data.staffId) return null;
    if (typeof data.exp !== "number" || data.exp <= now) return null;
    return data;
  } catch (e) { return null; }
}

/* ---------- Visitor analytics (own counter, no third-party tracker) ---------- */
// Date key Asia/Kolkata me, taaki "aaj" owner ke din ke hisaab se gina jaye.
function kolkataDateKey(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(now));
  const get = (t) => parts.find((x) => x.type === t).value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

function shiftDateKey(dateKey, deltaDays) {
  const d = new Date(dateKey + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function cleanVisitPath(v) {
  let path = String(v || "/").split("?")[0].split("#")[0].trim();
  if (!path.startsWith("/")) return "";
  if (path.length > 100) path = path.slice(0, 100);
  if (/[\s<>"']/.test(path)) return "";
  return path || "/";
}

function emptyStats() {
  return { days: {}, totalVisits: 0, totalUniques: [] };
}

function normalizeStats(data) {
  const stats = emptyStats();
  if (!data || typeof data !== "object") return stats;
  if (data.days && typeof data.days === "object") {
    for (const [date, day] of Object.entries(data.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day !== "object") continue;
      stats.days[date] = {
        visits: Math.max(0, Math.round(Number(day.visits) || 0)),
        uniques: Array.isArray(day.uniques)
          ? day.uniques.filter((x) => typeof x === "string").slice(0, MAX_UNIQUES_PER_DAY)
          : [],
        paths: (day.paths && typeof day.paths === "object") ? day.paths : {},
      };
    }
  }
  stats.totalVisits = Math.max(0, Math.round(Number(data.totalVisits) || 0));
  stats.totalUniques = Array.isArray(data.totalUniques)
    ? data.totalUniques.filter((x) => typeof x === "string").slice(0, MAX_TOTAL_UNIQUES)
    : [];
  return stats;
}

function pruneStats(stats, todayKey) {
  const cutoff = shiftDateKey(todayKey, -(STATS_KEEP_DAYS - 1));
  for (const date of Object.keys(stats.days)) {
    if (date < cutoff) delete stats.days[date];
  }
  return stats;
}

// visitorHash: sha256 hex of the browser's random visitorId (raw ID/IP kabhi store nahi).
function recordVisit(stats, visitorHash, path, dateKey) {
  pruneStats(stats, dateKey);
  let day = stats.days[dateKey];
  if (!day) day = stats.days[dateKey] = { visits: 0, uniques: [], paths: {} };
  day.visits += 1;
  if (!day.uniques.includes(visitorHash) && day.uniques.length < MAX_UNIQUES_PER_DAY) {
    day.uniques.push(visitorHash);
  }
  day.paths[path] = Math.min(100000000, (Math.round(Number(day.paths[path]) || 0)) + 1);
  stats.totalVisits += 1;
  if (!stats.totalUniques.includes(visitorHash) &&
      stats.totalUniques.length < MAX_TOTAL_UNIQUES) {
    stats.totalUniques.push(visitorHash);
  }
  return stats;
}

function summarizeStats(rawStats, todayKey) {
  const stats = pruneStats(normalizeStats(rawStats), todayKey);
  const dayOf = (date) => {
    const d = stats.days[date];
    return { date, visits: d ? d.visits : 0, uniques: d ? d.uniques.length : 0 };
  };
  const last30 = [];
  for (let i = 29; i >= 0; i--) last30.push(dayOf(shiftDateKey(todayKey, -i)));
  const sum = (arr) => ({
    visits: arr.reduce((a, d) => a + d.visits, 0),
    uniques: arr.reduce((a, d) => a + d.uniques, 0),
  });
  const pathCounts = {};
  for (const [date, day] of Object.entries(stats.days)) {
    if (date < shiftDateKey(todayKey, -29)) continue;
    for (const [path, count] of Object.entries(day.paths || {})) {
      pathCounts[path] = (pathCounts[path] || 0) + (Math.round(Number(count)) || 0);
    }
  }
  const topPaths = Object.entries(pathCounts)
    .map(([path, visits]) => ({ path, visits }))
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 10);
  return {
    today: dayOf(todayKey),
    yesterday: dayOf(shiftDateKey(todayKey, -1)),
    last7: sum(last30.slice(-7)),
    last30: sum(last30),
    allTime: { visits: stats.totalVisits, uniques: stats.totalUniques.length },
    days: last30,
    topPaths,
  };
}


/* ---------- Theme settings (design only; products/data untouched) ---------- */
// Owner Admin Panel se theme badal sakta hai. Arbitrary HTML/zip upload nahi —
// sirf allowlist preset + validated hex colors, taaki site kabhi toote nahi.
const THEME_PRESETS = {
  "navy-yellow": {
    bg: "#07182e", surface: "#0a2242", card: "#132c4d",
    accent: "#f5a623", accent2: "#22c55e", text: "#ffffff", muted: "#b9c7da",
  },
  "black-gold": {
    bg: "#050505", surface: "#141414", card: "#1f1f1f",
    accent: "#d4af37", accent2: "#f5d76e", text: "#ffffff", muted: "#c9c9c9",
  },
  "white-blue": {
    bg: "#ffffff", surface: "#eef4ff", card: "#ffffff",
    accent: "#2563eb", accent2: "#16a34a", text: "#0f172a", muted: "#475569",
  },
  "green-fresh": {
    bg: "#052e22", surface: "#0b3d2c", card: "#11543d",
    accent: "#22c55e", accent2: "#facc15", text: "#ffffff", muted: "#bbf7d0",
  },
  "purple-royal": {
    bg: "#1b0733", surface: "#2a0a4a", card: "#3b1470",
    accent: "#c084fc", accent2: "#f5a623", text: "#ffffff", muted: "#ddd6fe",
  },
  "red-black": {
    bg: "#0a0a0a", surface: "#1a0505", card: "#2b0a0a",
    accent: "#ef4444", accent2: "#f5a623", text: "#ffffff", muted: "#fecaca",
  },
};
const DEFAULT_THEME = {
  preset: "navy-yellow",
  colors: { ...THEME_PRESETS["navy-yellow"] },
  radius: 20,
};
const THEME_COLOR_KEYS = ["bg", "surface", "card", "accent", "accent2", "text", "muted"];

function validHexColor(v) {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

// Input: {preset, colors:{...}, radius?} (ya {theme:{...}} wrapper handler me).
// Preset allowlist se hona chahiye; colors preset se shuru hokar sirf valid
// hex values se override hote hain. Galat color/preset -> {error}.
function validateTheme(input) {
  if (!input || typeof input !== "object") return { error: "invalid_theme" };
  const preset = typeof input.preset === "string" ? input.preset.trim() : "navy-yellow";
  if (!Object.prototype.hasOwnProperty.call(THEME_PRESETS, preset)) {
    return { error: "invalid_theme_preset" };
  }
  const colors = { ...THEME_PRESETS[preset] };
  const rawColors = (input.colors && typeof input.colors === "object") ? input.colors : {};
  for (const key of Object.keys(rawColors)) {
    if (!THEME_COLOR_KEYS.includes(key)) return { error: "invalid_theme_color" };
    if (!validHexColor(rawColors[key])) return { error: "invalid_theme_color" };
    colors[key] = rawColors[key].trim().toLowerCase();
  }
  let radius = DEFAULT_THEME.radius;
  if (input.radius !== undefined && input.radius !== null && input.radius !== "") {
    radius = Math.round(Number(input.radius));
    if (!Number.isFinite(radius) || radius < 0 || radius > 32) {
      return { error: "invalid_theme_radius" };
    }
  }
  return { theme: { preset, colors, radius } };
}

// KV me saved theme ko safe normalize karo; kuch galat ho to default.
function normalizeTheme(data) {
  const raw = data && typeof data === "object"
    ? (data.theme && typeof data.theme === "object" ? data.theme : data)
    : null;
  if (!raw) return { preset: DEFAULT_THEME.preset, colors: { ...DEFAULT_THEME.colors }, radius: DEFAULT_THEME.radius };
  const result = validateTheme(raw);
  if (result.error) {
    return { preset: DEFAULT_THEME.preset, colors: { ...DEFAULT_THEME.colors }, radius: DEFAULT_THEME.radius };
  }
  return result.theme;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


/* ---------- Refer & Earn ----------
   Customer apna link (?ref=CODE) share karta hai. Visitor ko pehle order
   par sab products par 2% extra OFF (prepaid discount ke baad wale
   subtotal par, COD par bhi). Visitor sach me order kare tabhi refer
   karne wale ko 5% coupon (RJ5-XXXXXX) milta hai — sirf Rs5,000+ order
   par, 30 din validity, one-time, usi ke mobile se bandha.
   Self-refer block hai; ek visitor mobile ko zindagi me ek hi baar 2%
   milta hai; ek converted visitor par ek hi coupon banta hai. */
const REF_CODE_RE = /^[A-Z0-9]{6,10}$/;
const COUPON_CODE_RE = /^RJ5-[A-Z0-9]{6}$/;
const REF_CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // confusing 0/O/1/I/L nahi
function randomRefChars(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  let out = "";
  for (let i = 0; i < n; i++) out += REF_CODE_CHARS[bytes[i] % REF_CODE_CHARS.length];
  return out;
}
function cleanRefCode(v) {
  const c = String(v || "").trim().toUpperCase();
  return REF_CODE_RE.test(c) ? c : "";
}
function cleanCouponCode(v) {
  const c = String(v || "").trim().toUpperCase();
  return COUPON_CODE_RE.test(c) ? c : "";
}
function cleanProductId(v) {
  const s = String(v == null ? "" : v).trim();
  return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : "";
}
function cleanDeviceId(v) {
  const d = String(v || "").trim();
  return /^[A-Za-z0-9_\-]{8,80}$/.test(d) ? d : "";
}
function emptyReferrals() {
  return { codes: {}, clicks: [], coupons: [], usedVisitors: {} };
}
function normalizeReferrals(data) {
  const out = emptyReferrals();
  if (!data || typeof data !== "object") return out;
  if (data.codes && typeof data.codes === "object" && !Array.isArray(data.codes)) {
    for (const [mobile, v] of Object.entries(data.codes)) {
      if (normalizeMobile(mobile) && v && cleanRefCode(v.code)) {
        out.codes[mobile] = {
          code: cleanRefCode(v.code),
          name: cleanStr(v.name, 80),
          createdAt: v.createdAt || null,
        };
      }
    }
  }
  if (Array.isArray(data.clicks)) {
    out.clicks = data.clicks.filter((c) => c && typeof c === "object" &&
      cleanRefCode(c.code) && normalizeMobile(c.referrerMobile));
  }
  if (Array.isArray(data.coupons)) {
    out.coupons = data.coupons.filter((c) => c && typeof c === "object" &&
      cleanCouponCode(c.code) && normalizeMobile(c.referrerMobile));
  }
  if (data.usedVisitors && typeof data.usedVisitors === "object" &&
      !Array.isArray(data.usedVisitors)) {
    for (const [mobile, v] of Object.entries(data.usedVisitors)) {
      if (normalizeMobile(mobile) && v && typeof v === "object") {
        out.usedVisitors[mobile] = v;
      }
    }
  }
  return out;
}
function couponStatus(coupon, nowMs) {
  if (coupon.status === "used") return "used";
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= nowMs) {
    return "expired";
  }
  return "pending";
}
function publicCoupon(coupon, nowMs) {
  return {
    code: coupon.code,
    percent: REFERRAL_COUPON_PCT,
    minOrder: REFERRAL_COUPON_MIN,
    issuedAt: coupon.issuedAt || null,
    expiresAt: coupon.expiresAt || null,
    status: couponStatus(coupon, nowMs),
    usedAt: coupon.usedAt || null,
  };
}
// Coupon eligibility check. amount = prepaid+referral discount ke baad
// wala product subtotal (delivery chhodkar).
// Returns {coupon, discount} ya {error: "..."}.
function checkCoupon(refData, couponCode, mobile, amount, nowMs) {
  const coupon = refData.coupons.find((c) => c.code === couponCode);
  if (!coupon) return { error: "coupon_invalid" };
  if (coupon.referrerMobile !== mobile) return { error: "coupon_not_yours" };
  const st = couponStatus(coupon, nowMs);
  if (st === "used") return { error: "coupon_used" };
  if (st === "expired") return { error: "coupon_expired" };
  if (amount < REFERRAL_COUPON_MIN) return { error: "coupon_min_order" };
  return { coupon, discount: Math.round(amount * REFERRAL_COUPON_PCT / 100) };
}

/* ---------- Spin & Win — Bada Dhamaka ----------
   Logged-in customer ko roz (Asia/Kolkata date) sirf 1 spin. Prize
   server par crypto random + weights se banta hai, client sirf wheel
   animation dikhata hai. Jeet par RJSPIN-XXXXXX coupon: sirf usi
   customer ke account par, 7 din valid, ek baar use, sirf Prepaid UPI
   order par. Minimum order ka hisaab 30% prepaid + referral 2% ke
   baad wale amount par lagta hai (spin coupon se pehle). Discount ka
   kram: 30% prepaid -> referral 2% -> spin coupon -> Prime 3%. */
const SPIN_COUPON_RE = /^RJSPIN-[A-Z0-9]{6}$/;
const SPIN_COUPON_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 din
const MAX_SPINS = 5000;
const MAX_SPIN_COUPONS = 5000;
const SPIN_PRIZES = [
  { id: "extra5", label: "Extra 5% OFF", type: "percent", percent: 5,
    amount: 0, minOrder: 999, cap: 150, weight: 28 },
  { id: "try1", label: "Try Again", type: "try", percent: 0,
    amount: 0, minOrder: 0, cap: 0, weight: 14 },
  { id: "freedelivery", label: "Free Delivery", type: "free_delivery",
    percent: 0, amount: 0, minOrder: 399, cap: 0, weight: 16 },
  { id: "cash100", label: "₹100 OFF", type: "cash", percent: 0,
    amount: 100, minOrder: 999, cap: 0, weight: 14 },
  { id: "extra10", label: "Extra 10% OFF", type: "percent", percent: 10,
    amount: 0, minOrder: 1999, cap: 300, weight: 8 },
  { id: "try2", label: "Try Again", type: "try", percent: 0,
    amount: 0, minOrder: 0, cap: 0, weight: 10 },
  { id: "cash200", label: "₹200 OFF", type: "cash", percent: 0,
    amount: 200, minOrder: 1999, cap: 0, weight: 7 },
  { id: "jackpot20", label: "Jackpot Extra 20% OFF", type: "percent",
    percent: 20, amount: 0, minOrder: 2999, cap: 500, weight: 3 },
];
function cleanSpinCouponCode(v) {
  const c = String(v || "").trim().toUpperCase();
  return SPIN_COUPON_RE.test(c) ? c : "";
}
function pickSpinPrizeIndex() {
  // Weights ka kul 100 hai; modulo bias hatane ke liye rejection sampling.
  const limit = Math.floor(4294967296 / 100) * 100;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  let roll = buf[0] % 100;
  for (let i = 0; i < SPIN_PRIZES.length; i++) {
    if (roll < SPIN_PRIZES[i].weight) return i;
    roll -= SPIN_PRIZES[i].weight;
  }
  return SPIN_PRIZES.length - 1;
}
function emptySpin() {
  return { spins: [], coupons: [], extraBalances: {},
    extraEarned: [], rewardedFriends: {} };
}
function normalizeSpin(data) {
  const out = emptySpin();
  if (!data || typeof data !== "object") return out;
  if (Array.isArray(data.spins)) {
    out.spins = data.spins.filter((x) => x && typeof x === "object" &&
      normalizeMobile(x.mobile) && typeof x.date === "string");
  }
  if (Array.isArray(data.coupons)) {
    out.coupons = data.coupons.filter((c) => c && typeof c === "object" &&
      cleanSpinCouponCode(c.code) && normalizeMobile(c.mobile));
  }
  if (data.extraBalances && typeof data.extraBalances === "object" &&
      !Array.isArray(data.extraBalances)) {
    for (const [mobile, v] of Object.entries(data.extraBalances)) {
      const n = Math.max(0, Math.round(Number(v) || 0));
      if (normalizeMobile(mobile) && n > 0) out.extraBalances[mobile] = n;
    }
  }
  if (Array.isArray(data.extraEarned)) {
    out.extraEarned = data.extraEarned.filter((x) => x &&
      typeof x === "object" && normalizeMobile(x.referrerMobile) &&
      normalizeMobile(x.friendMobile));
  }
  if (data.rewardedFriends && typeof data.rewardedFriends === "object" &&
      !Array.isArray(data.rewardedFriends)) {
    for (const [friend, referrer] of Object.entries(data.rewardedFriends)) {
      if (normalizeMobile(friend) && normalizeMobile(referrer)) {
        out.rewardedFriends[friend] = referrer;
      }
    }
  }
  return out;
}
function pruneSpinData(data, nowMs) {
  // KV phule nahi: 90 din se purane spin aur 30 din se purane
  // used/expired coupon hatao, phir hard cap lagao.
  const spinCut = nowMs - 90 * 24 * 60 * 60 * 1000;
  data.spins = data.spins.filter((x) => {
    const t = new Date(x.at || 0).getTime();
    return !t || t >= spinCut;
  }).slice(-MAX_SPINS);
  const couponCut = nowMs - 30 * 24 * 60 * 60 * 1000;
  data.coupons = data.coupons.filter((c) => {
    if (couponStatus(c, nowMs) === "pending") return true;
    const t = new Date(c.usedAt || c.expiresAt || c.issuedAt || 0).getTime();
    return !t || t >= couponCut;
  }).slice(-MAX_SPIN_COUPONS);
  // Extra spin ki kamai ka record cap me rakho; rewardedFriends
  // zindagi-bhar wala lock hai, use prune nahi karte (warna ek dost
  // se dobara extra spin mil sakta hai).
  data.extraEarned = data.extraEarned.slice(-MAX_SPINS);
  return data;
}
function publicSpinCoupon(coupon, nowMs) {
  return {
    code: coupon.code,
    label: coupon.label || "",
    type: coupon.type || "",
    percent: cleanMoney(coupon.percent),
    amount: cleanMoney(coupon.amount),
    minOrder: cleanMoney(coupon.minOrder),
    cap: cleanMoney(coupon.cap),
    issuedAt: coupon.issuedAt || null,
    expiresAt: coupon.expiresAt || null,
    status: couponStatus(coupon, nowMs),
    usedAt: coupon.usedAt || null,
  };
}
// Spin coupon check. amount = 30% prepaid + referral ke baad wala
// amount (spin coupon se pehle, delivery chhodkar).
// Returns {coupon, discount, freeDelivery} ya {error, minOrder?}.
function checkSpinCoupon(spinData, couponCode, mobile, amount,
    paymentType, nowMs) {
  const coupon = spinData.coupons.find((c) => c.code === couponCode);
  if (!coupon) return { error: "coupon_invalid" };
  if (coupon.mobile !== mobile) return { error: "coupon_not_yours" };
  const st = couponStatus(coupon, nowMs);
  if (st === "used") return { error: "coupon_used" };
  if (st === "expired") return { error: "coupon_expired" };
  if (paymentType !== "prepaid") return { error: "coupon_prepaid_only" };
  const minOrder = cleanMoney(coupon.minOrder);
  if (amount < minOrder) return { error: "coupon_min_order", minOrder };
  let discount = 0;
  if (coupon.type === "percent") {
    discount = Math.round(amount * cleanMoney(coupon.percent) / 100);
    if (cleanMoney(coupon.cap) > 0) {
      discount = Math.min(discount, cleanMoney(coupon.cap));
    }
  } else if (coupon.type === "cash") {
    discount = Math.min(cleanMoney(coupon.amount), amount);
  }
  return { coupon, discount,
    freeDelivery: coupon.type === "free_delivery" };
}

function createHandler(deps = {}) {
  // deps.kv: Workers KV namespace binding (env.RJ_STORE), get/setJSON adapter.
  const kv = deps.kv;
  const getStoreFn = deps.getStore || (() => ({
    async get(key) {
      if (!kv) throw new Error("RJ_STORE KV binding missing");
      return await kv.get(key, "json");
    },
    async setJSON(key, value) {
      if (!kv) throw new Error("RJ_STORE KV binding missing");
      await kv.put(key, JSON.stringify(value));
    },
  }));
  const envObj = deps.env || {};
  const getEnv = (name) => envObj[name] || "";
  // Shiprocket ke liye fetch/base test me mock ho sakta hai; asal me
  // Cloudflare Worker ka global fetch aur Shiprocket ka asal API base.
  const fetchFn = deps.fetch || ((...args) => fetch(...args));
  const shiprocketBase = String(deps.shiprocketBase ||
    getEnv("SHIPROCKET_BASE_URL") ||
    "https://apiv2.shiprocket.in/v1/external").replace(/\/+$/, "");
  const nowFn = deps.now || (() => Date.now());

  function expectedAdminEmail() {
    return (getEnv("ADMIN_EMAIL") || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  }

  // Resolves current admin auth config:
  //   { mode:"env",    email, secret, password }
  //   { mode:"stored", email, secret, salt, hash }
  //   { mode:"none",   email }                    -> setup required
  //   { mode:"invalid", email }                   -> admin.json exists but malformed
  async function getAdminConfig() {
    const email = expectedAdminEmail();
    const envPassword = getEnv("ADMIN_PASSWORD");
    if (envPassword) {
      return { mode: "env", email, secret: envPassword, password: envPassword };
    }
    const store = getStoreFn();
    const data = await store.get(ADMIN_KEY, { type: "json" });
    if (data === null || data === undefined) return { mode: "none", email };
    if (!isValidStoredAdmin(data)) return { mode: "invalid", email };
    const storedEmail = data.email.trim().toLowerCase();
    return {
      mode: "stored",
      email: storedEmail,
      secret: storedTokenSecret(data.hash),
      salt: data.salt,
      hash: data.hash,
      iterations: data.iterations || PBKDF2_ITERATIONS,
    };
  }


  async function readList(key, field) {
    const store = getStoreFn();
    const data = await store.get(key, { type: "json" });
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data[field])) return data[field];
    return [];
  }

  async function writeList(key, field, list) {
    const store = getStoreFn();
    await store.setJSON(key, { [field]: list, updatedAt: new Date().toISOString() });
  }

  // Customer-token secret: random value generated once and kept in KV,
  // distinct from the admin secret so customer/admin tokens never cross over.
  async function customerSecret() {
    const store = getStoreFn();
    const data = await store.get(CUSTOMER_SECRET_KEY, { type: "json" });
    if (data && typeof data.secret === "string" && data.secret.length >= 32) {
      return data.secret;
    }
    const secret = randomHex(32);
    await store.setJSON(CUSTOMER_SECRET_KEY, { secret });
    return secret;
  }

  async function customerFromRequest(req, body) {
    const token = bearerToken(req, body);
    if (!token) return null;
    const secret = await customerSecret();
    const data = await verifyCustomerToken(token, secret);
    if (!data) return null;
    const customers = await readList(CUSTOMERS_KEY, "customers");
    const customer = customers.find((c) => c.mobile === data.mobile);
    return customer ? { customer, customers } : null;
  }

  async function staffSecret() {
    const store = getStoreFn();
    const data = await store.get(STAFF_SECRET_KEY, { type: "json" });
    if (data && typeof data.secret === "string" && data.secret.length >= 32) {
      return data.secret;
    }
    const secret = randomHex(32);
    await store.setJSON(STAFF_SECRET_KEY, { secret });
    return secret;
  }

  // Owner ya staff dono ke liye — SIRF entry submit endpoints aur
  // owner-public-key ke liye. List/detail/update/delete/activity sab
  // sirf owner ke liye requireAdmin se band hai; staff kuch dekh nahi sakta.
  async function requireOwnerOrStaff(req) {
    const token = bearerToken(req, null);
    const config = await getAdminConfig();
    if ((config.mode === "env" || config.mode === "stored") &&
        (await verifyToken(token, config.secret))) {
      return { role: "owner", actor: "Owner (RJ)", config };
    }
    const secret = await staffSecret();
    const data = await verifyStaffToken(token, secret);
    if (data) {
      const staff = await readList(STAFF_KEY, "staff");
      const found = staff.find((x) => x.id === data.staffId && x.active !== false);
      if (found) return { role: "staff", actor: found.name, staff: found };
    }
    if (config.mode === "none") return { error: json(503, { error: "setup_required" }) };
    if (config.mode === "invalid") return { error: json(500, { error: "server_error" }) };
    return { error: json(401, { error: "unauthorized" }) };
  }

  // Activity log: kisne kab kya kiya. Summary me lock/ID/photo jaisi
  // sensitive jaankari kabhi nahi jaati.
  async function addActivity(auth, action, refId, summary) {
    try {
      const list = await readList(ACTIVITY_KEY, "activity");
      list.unshift({
        id: randomHex(6),
        at: new Date(nowFn()).toISOString(),
        actor: auth.actor || "Owner (RJ)",
        role: auth.role || "owner",
        action, refId: refId || "", summary,
      });
      await writeList(ACTIVITY_KEY, "activity", list.slice(0, MAX_ACTIVITY));
    } catch (e) { /* activity fail ho to main kaam na ruke */ }
  }


  /* ---------- Owner Web Push notification (sirf Owner, free) ----------
     VAPID keys server par banti hain aur KV me rehti hain. Subscription
     sirf owner login se judti hai; staff ko 403. Notification fail ho
     to order/entry ka kaam kabhi nahi rukta. Payload RFC 8291
     aes128gcm se encrypt hota hai, isliye beech wala push service
     order ki jaankari padh nahi sakta. */
  function b64urlBytes(bytes) {
    let bin = "";
    new Uint8Array(bytes).forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(str) {
    const pad = "=".repeat((4 - (String(str).length % 4)) % 4);
    const bin = atob(String(str).replace(/-/g, "+").replace(/_/g, "/") + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function pushVapidKeys() {
    const store = getStoreFn();
    const data = await store.get(PUSH_VAPID_KEY, { type: "json" });
    if (data && data.publicKey && data.privateJwk) return data;
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const rawPub = await crypto.subtle.exportKey("raw", pair.publicKey);
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const keys = { publicKey: b64urlBytes(rawPub), privateJwk,
      createdAt: new Date(nowFn()).toISOString() };
    await store.setJSON(PUSH_VAPID_KEY, keys);
    return keys;
  }
  async function vapidJwt(endpoint, keys) {
    const aud = new URL(endpoint).origin;
    const head = b64urlBytes(textEnc.encode(JSON.stringify(
      { typ: "JWT", alg: "ES256" })));
    const body = b64urlBytes(textEnc.encode(JSON.stringify({
      aud, exp: Math.floor(nowFn() / 1000) + 12 * 60 * 60,
      sub: "mailto:Rjmobileinfo@gmail.com" })));
    const signing = head + "." + body;
    const priv = await crypto.subtle.importKey("jwk", keys.privateJwk,
      { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, priv, textEnc.encode(signing));
    return signing + "." + b64urlBytes(sig);
  }
  async function hkdfBits(ikm, salt, info, bits) {
    const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false,
      ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt, info }, key, bits));
  }
  async function encryptPushPayload(sub, payloadText) {
    const uaPublic = b64urlToBytes(sub.keys.p256dh);
    const authSecret = b64urlToBytes(sub.keys.auth);
    const eph = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const asPublic = new Uint8Array(
      await crypto.subtle.exportKey("raw", eph.publicKey));
    const uaKey = await crypto.subtle.importKey("raw", uaPublic,
      { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey }, eph.privateKey, 256));
    const info = new Uint8Array([
      ...textEnc.encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
    const ikm = await hkdfBits(shared, authSecret, info, 256);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const cek = await hkdfBits(ikm, salt,
      textEnc.encode("Content-Encoding: aes128gcm\0"), 128);
    const nonce = await hkdfBits(ikm, salt,
      textEnc.encode("Content-Encoding: nonce\0"), 96);
    const plain = new Uint8Array(
      [...textEnc.encode(payloadText), 2]); // 0x02 = aakhri record
    const aesKey = await crypto.subtle.importKey("raw", cek,
      { name: "AES-GCM" }, false, ["encrypt"]);
    const cipher = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce }, aesKey, plain));
    const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
    header.set(salt, 0);
    header.set([0, 0, 16, 0], 16); // record size 4096
    header[20] = asPublic.length;
    header.set(asPublic, 21);
    return new Uint8Array([...header, ...cipher]);
  }
  async function readPushSubs() {
    return readList(PUSH_SUBS_KEY, "subscriptions");
  }
  async function sendOwnerPush(title, body, url, tag) {
    try {
      const subs = await readPushSubs();
      if (!subs.length) return { sent: 0, removed: 0 };
      const keys = await pushVapidKeys();
      const payload = JSON.stringify({ title, body, url, tag });
      const kept = [];
      let sent = 0, removed = 0;
      for (const sub of subs) {
        try {
          const jwt = await vapidJwt(sub.endpoint, keys);
          const encrypted = await encryptPushPayload(sub, payload);
          const res = await fetchFn(sub.endpoint, {
            method: "POST",
            headers: {
              "TTL": "86400",
              "Urgency": "high",
              "Content-Encoding": "aes128gcm",
              "Content-Type": "application/octet-stream",
              "Authorization": "vapid t=" + jwt + ", k=" + keys.publicKey,
            },
            body: encrypted,
          });
          if (res.status === 404 || res.status === 410) { removed++; continue; }
          if (res.status >= 200 && res.status < 300) sent++;
          kept.push(sub);
        } catch (e) { kept.push(sub); }
      }
      if (removed) {
        await writeList(PUSH_SUBS_KEY, "subscriptions", kept);
      }
      return { sent, removed };
    } catch (e) { return { sent: 0, removed: 0 }; }
  }
  function moneyInr(n) {
    return "₹" + cleanMoney(n).toLocaleString("en-IN");
  }

  async function requireAdmin(req) {
    const config = await getAdminConfig();
    if (config.mode === "none") return { error: json(503, { error: "setup_required" }) };
    if (config.mode === "invalid") return { error: json(500, { error: "server_error" }) };
    if (!(await verifyToken(bearerToken(req, null), config.secret))) {
      return { error: json(401, { error: "unauthorized" }) };
    }
    return { config, role: "owner", actor: "Owner (RJ)" };
  }


  /* ---------- Shiprocket (sirf Owner; RJ confirm kare tabhi dispatch) ----------
     API password server/KV par rehta hai, Admin ko kabhi wapas nahi
     bheja jata. Staff ko har Shiprocket endpoint par 403 milta hai.
     Order aate hi apne aap kuch nahi hota — RJ payment confirm karke
     Admin Orders me "Shiprocket bhejiye" dabata hai tabhi ye chalta hai.
     Har kadam ke baad sthiti order par save hoti hai, isliye beech me
     galti aaye to dobara dabane par wahi se aage badhta hai, duplicate
     Shiprocket order nahi banta. */
  async function requireOwnerOnly(req) {
    if (await isStaffRequest(req)) {
      return { error: json(403, { error: "forbidden",
        message: "Ye kaam sirf Owner kar sakte hain।" }) };
    }
    return requireAdmin(req);
  }
  async function readShiprocketSettings() {
    const data = await getStoreFn().get(SHIPROCKET_SETTINGS_KEY, { type: "json" });
    return (data && typeof data === "object" && !Array.isArray(data)) ? data : null;
  }
  function shiprocketDims(input, fallback) {
    const f = fallback || {};
    const num = (v, d, min, max) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= min && n <= max ? n : d;
    };
    return {
      weight: num(input && input.weight, num(f.weight, 0.5, 0.01, 100), 0.01, 100),
      length: num(input && input.length, num(f.length, 20, 0.5, 500), 0.5, 500),
      breadth: num(input && input.breadth, num(f.breadth, 15, 0.5, 500), 0.5, 500),
      height: num(input && input.height, num(f.height, 10, 0.5, 500), 0.5, 500),
    };
  }
  function publicShiprocketSettings(st) {
    const dims = shiprocketDims(st || {}, {});
    return {
      configured: !!(st && st.email && st.password && st.pickupLocation),
      email: (st && st.email) || "",
      passwordSaved: !!(st && st.password),
      pickupLocation: (st && st.pickupLocation) || "",
      pickupPincode: (st && st.pickupPincode) || "",
      ...dims,
      updatedAt: (st && st.updatedAt) || null,
    };
  }
  function validateShiprocketSettings(body, existing) {
    const email = cleanStr(body && body.email, 160).toLowerCase();
    const givenPassword = typeof (body && body.password) === "string"
      ? body.password : "";
    const password = givenPassword || ((existing && existing.password) || "");
    const pickupLocation = cleanStr(body && body.pickupLocation, 120);
    const pickupPincode = cleanStr(body && body.pickupPincode, 6);
    const dimsIn = {
      weight: Number(body && body.weight), length: Number(body && body.length),
      breadth: Number(body && body.breadth), height: Number(body && body.height),
    };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return { error: "shiprocket_email", message: "Shiprocket API email sahi likhiye।" };
    }
    if (!password) {
      return { error: "shiprocket_password",
        message: "Shiprocket API password likhiye (Settings → API me bana API User wala)।" };
    }
    if (password.length > 256) {
      return { error: "shiprocket_password", message: "API password bahut lamba hai।" };
    }
    if (!pickupLocation) {
      return { error: "shiprocket_pickup",
        message: "Pickup location ka nickname likhiye — Shiprocket account me saved address ke nickname se bilkul waisa hi hona chahiye।" };
    }
    if (!/^\d{6}$/.test(pickupPincode)) {
      return { error: "shiprocket_pickup_pincode",
        message: "Pickup address ka PIN code 6 ank ka sahi likhiye।" };
    }
    if (!(dimsIn.weight >= 0.01 && dimsIn.weight <= 100) ||
        !(dimsIn.length >= 0.5 && dimsIn.length <= 500) ||
        !(dimsIn.breadth >= 0.5 && dimsIn.breadth <= 500) ||
        !(dimsIn.height >= 0.5 && dimsIn.height <= 500)) {
      return { error: "shiprocket_dims",
        message: "Parcel ka weight (kg) aur lambai-chaudai-unchai (cm) sahi likhiye।" };
    }
    return { settings: { email, password, pickupLocation, pickupPincode,
      ...dimsIn } };
  }
  function srFail(code, message, status) {
    const e = new Error(message);
    e.shiprocket = true; e.code = code; e.status = status || 502;
    return e;
  }
  function shiprocketApiMessage(data, status) {
    let msg = "";
    if (data && typeof data === "object") {
      msg = cleanStr(data.message || data.error || "", 240);
      if (!msg && data.errors && typeof data.errors === "object") {
        const first = Object.values(data.errors).flat()[0];
        msg = cleanStr(first, 240);
      }
    }
    if (status === 401 || status === 403) {
      return "Shiprocket API email/password sahi nahi hai। Settings → API me bana API User wala email-password check kijiye।";
    }
    if (msg) return "Shiprocket ne kaha: " + msg;
    return "Shiprocket se jawab nahi mila। Thodi der baad phir try kijiye।";
  }
  async function shiprocketLogin(settings, force) {
    const store = getStoreFn();
    if (!force) {
      try {
        const cached = await store.get(SHIPROCKET_TOKEN_KEY, { type: "json" });
        if (cached && cached.token && cached.email === settings.email &&
            Number(cached.expiresAt) > nowFn()) return cached.token;
      } catch (e) { /* cache na mile to naya login */ }
    }
    let res, data = {};
    try {
      res = await fetchFn(shiprocketBase + "/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: settings.email, password: settings.password }),
      });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      throw srFail("shiprocket_network",
        "Shiprocket se sampark nahi hua। Internet/server check karke phir try kijiye।");
    }
    if (!res.ok || !data.token) {
      throw srFail("shiprocket_login",
        shiprocketApiMessage(data, res.status), res.status === 401 ? 400 : 502);
    }
    // Token 10 din chalta hai; suraksha ke liye 9 din cache rakho.
    try {
      await store.setJSON(SHIPROCKET_TOKEN_KEY, {
        token: data.token, email: settings.email,
        expiresAt: nowFn() + 9 * 24 * 60 * 60 * 1000,
      });
    } catch (e) { /* cache save na ho to bhi token chalega */ }
    return data.token;
  }
  async function shiprocketRequest(settings, path, options, retry) {
    const token = await shiprocketLogin(settings, false);
    let res, data = {};
    try {
      res = await fetchFn(shiprocketBase + path, {
        method: (options && options.method) || "GET",
        headers: { "content-type": "application/json",
          "authorization": "Bearer " + token },
        body: options && options.body !== undefined
          ? JSON.stringify(options.body) : undefined,
      });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      if (e && e.shiprocket) throw e;
      throw srFail("shiprocket_network",
        "Shiprocket se sampark nahi hua। Thodi der baad phir try kijiye।");
    }
    if (res.status === 401 && retry !== false) {
      // Token expire/badla hua ho sakta hai — naya login karke ek baar aur.
      await shiprocketLogin(settings, true);
      return shiprocketRequest(settings, path, options, false);
    }
    const statusCode = Number(data && data.status_code);
    if (!res.ok || (Number.isFinite(statusCode) && statusCode >= 400)) {
      throw srFail("shiprocket_api",
        shiprocketApiMessage(data, res.status), 502);
    }
    return data;
  }
  function shiprocketMissing(order) {
    const missing = [];
    if (!cleanStr(order && order.name, 80) || cleanStr(order.name, 80).length < 3) missing.push("customer ka naam");
    if (!normalizeMobile(order && order.mobile)) missing.push("sahi 10 ank ka mobile number");
    if (cleanStr(order && order.address, 500).length < 12) missing.push("pura address");
    if (cleanStr(order && order.city, 80).length < 2) missing.push("shahar (city)");
    if (cleanStr(order && order.state, 80).length < 2) missing.push("rajya (state)");
    if (!/^\d{6}$/.test(cleanStr(order && order.pincode, 6))) missing.push("6 ank ka PIN code");
    if (!Array.isArray(order && order.items) || !order.items.length) missing.push("order ke products");
    if (!(cleanMoney(order && order.totals && order.totals.total) > 0)) missing.push("order ki kul rakam");
    return missing;
  }
  async function saveOrderShiprocket(orderId, sr) {
    const orders = await readList(ORDERS_KEY, "orders");
    const found = orders.find((o) => String(o.id) === String(orderId));
    if (found) {
      found.shiprocket = sr;
      await writeList(ORDERS_KEY, "orders", orders.slice(0, MAX_ORDERS));
    }
    return found || null;
  }
  function shiprocketTrackingText(raw) {
    const t = String(raw || "").trim();
    const low = t.toLowerCase();
    if (!t) return "";
    if (low.includes("delivered")) return "✅ Deliver ho gaya";
    if (low.includes("out for delivery")) return "🛵 Delivery ke liye nikal gaya hai";
    if (low.includes("rto")) return "↩️ Parcel wapas aa raha hai (RTO)";
    if (low.includes("pickup") && (low.includes("done") || low.includes("complete") || low.includes("picked"))) return "📦 Pickup ho gaya";
    if (low.includes("in transit") || low.includes("shipped") || low.includes("reached") || low.includes("departed")) return "🚚 Raste me hai";
    if (low.includes("pickup")) return "⏳ Pickup ka intezaar hai";
    if (low.includes("cancel")) return "❌ Cancel ho gaya";
    return t;
  }
  async function shiprocketSendOrder(order, settings, dimsInput) {
    const dims = shiprocketDims(dimsInput || {}, settings);
    const totals = order.totals || {};
    const total = cleanMoney(totals.total);
    const balance = cleanMoney(totals.balance);
    const isCod = order.paymentType === "cod";
    const codAmount = isCod ? balance : 0;
    const sr = (order.shiprocket && typeof order.shiprocket === "object")
      ? { ...order.shiprocket } : {};
    if (sr.awb && sr.pickupScheduled && sr.labelUrl) {
      return { shiprocket: sr, alreadySent: true };
    }
    if (sr.sendingAt && !sr.shipmentId &&
        nowFn() - (Date.parse(sr.sendingAt) || 0) < 2 * 60 * 1000) {
      throw srFail("shiprocket_sending",
        "Ye order Shiprocket ko bheja ja raha hai। Thodi der ruk kar Orders refresh kijiye, dobara mat dabaiye।", 409);
    }
    sr.status = sr.status || "sending";
    sr.weight = dims.weight; sr.length = dims.length;
    sr.breadth = dims.breadth; sr.height = dims.height;
    sr.codAmount = codAmount;
    sr.lastError = "";
    sr.sendingAt = new Date(nowFn()).toISOString();
    sr.updatedAt = sr.sendingAt;
    order.shiprocket = sr;
    await saveOrderShiprocket(order.id, sr);
    try {
      if (!sr.shipmentId) {
        const nameParts = cleanStr(order.name, 80).split(/\s+/);
        const firstName = nameParts[0] || cleanStr(order.name, 80);
        const lastName = nameParts.slice(1).join(" ") || firstName;
        const discountTotal = cleanMoney(totals.discount) +
          cleanMoney(totals.referralDiscount) + cleanMoney(totals.couponDiscount) +
          cleanMoney(totals.primeDiscount);
        // COD me customer 50% advance de chuka hai; courier ko sirf
        // bachi rakam leni hai, isliye Shiprocket ka sub_total wahi
        // bachi rakam hai aur advance comment + discount me saaf likha hai.
        const advancePaid = isCod ? cleanMoney(totals.payNow) : 0;
        const payload = {
          order_id: String(order.id),
          order_date: String(order.createdAt || new Date(nowFn()).toISOString())
            .slice(0, 16).replace("T", " "),
          pickup_location: settings.pickupLocation,
          comment: isCod
            ? "RJ Mobile Store order " + order.id + " — COD advance Rs" +
              advancePaid + " mil chuka hai, delivery par sirf Rs" +
              codAmount + " lena hai। Kul order Rs" + total + "।"
            : "RJ Mobile Store order " + order.id + " — prepaid, delivery par paisa nahi lena hai।",
          billing_customer_name: firstName,
          billing_last_name: lastName,
          billing_address: cleanStr(order.address, 500),
          billing_address_2: "",
          billing_city: cleanStr(order.city, 80),
          billing_pincode: cleanStr(order.pincode, 6),
          billing_state: cleanStr(order.state, 80),
          billing_country: "India",
          billing_email: cleanStr(order.email, 160) || "rjmobileinfo@gmail.com",
          billing_phone: normalizeMobile(order.mobile),
          shipping_is_billing: true,
          order_items: order.items.map((it) => {
            const variant = [cleanStr(it.model, 60), cleanStr(it.color, 60)]
              .filter(Boolean).join(", ");
            let nm = cleanStr(it.name, 140);
            if (variant && !nm.includes("(" + variant + ")")) nm += " (" + variant + ")";
            return {
              name: nm,
              sku: cleanStr(String(it.id == null ? nm : it.id), 60) || nm,
              units: Math.max(1, Math.round(Number(it.qty) || 1)),
              selling_price: cleanMoney(it.price),
            };
          }),
          payment_method: isCod ? "COD" : "Prepaid",
          shipping_charges: cleanMoney(totals.delivery),
          total_discount: discountTotal + advancePaid,
          sub_total: isCod ? codAmount : total,
          length: dims.length, breadth: dims.breadth,
          height: dims.height, weight: dims.weight,
        };
        const created = await shiprocketRequest(settings,
          "/orders/create/adhoc", { method: "POST", body: payload });
        if (!created.shipment_id) {
          throw srFail("shiprocket_create",
            "Shiprocket order nahi bana। Pickup location nickname aur address check karke phir try kijiye।");
        }
        sr.shiprocketOrderId = created.order_id || "";
        sr.shipmentId = created.shipment_id;
        sr.status = "created";
        sr.updatedAt = new Date(nowFn()).toISOString();
        order.shiprocket = sr;
        await saveOrderShiprocket(order.id, sr);
      }
      if (!sr.awb) {
        const qs = new URLSearchParams({
          pickup_postcode: settings.pickupPincode,
          delivery_postcode: cleanStr(order.pincode, 6),
          cod: isCod ? "1" : "0",
          weight: String(dims.weight),
        });
        const svc = await shiprocketRequest(settings,
          "/courier/serviceability/?" + qs.toString(), { method: "GET" });
        const companies = (svc && svc.data &&
          Array.isArray(svc.data.available_courier_companies))
          ? svc.data.available_courier_companies : [];
        const usable = companies.filter((c) =>
          c && (c.courier_company_id || c.id) &&
          Number.isFinite(Number(c.rate != null ? c.rate : c.freight_charge)));
        if (!usable.length) {
          throw srFail("shiprocket_no_courier",
            "Is PIN code par abhi koi courier nahi mila। Shiprocket order ban gaya hai — baad me dobara dabane par wahi se aage badhega।");
        }
        usable.sort((a, b) => {
          const ra = Number(a.rate != null ? a.rate : a.freight_charge);
          const rb = Number(b.rate != null ? b.rate : b.freight_charge);
          if (ra !== rb) return ra - rb;
          const da = Number(a.estimated_delivery_days) || 99;
          const db = Number(b.estimated_delivery_days) || 99;
          if (da !== db) return da - db;
          return (Number(b.rating) || 0) - (Number(a.rating) || 0);
        });
        const chosen = usable[0];
        const courierId = chosen.courier_company_id || chosen.id;
        const assigned = await shiprocketRequest(settings,
          "/courier/assign/awb", { method: "POST", body: {
            shipment_id: sr.shipmentId, courier_id: courierId } });
        const awbData = (assigned && assigned.response && assigned.response.data) ||
          (assigned && assigned.data) || assigned || {};
        const awb = cleanStr(awbData.awb_code || assigned.awb_code || "", 80);
        if (!awb) {
          throw srFail("shiprocket_awb",
            "Courier book nahi hua (AWB nahi mila)। Shiprocket wallet me paisa hai ya nahi check karke dobara try kijiye — order dobara nahi banega।");
        }
        sr.awb = awb;
        sr.courierId = courierId;
        sr.courierName = cleanStr(awbData.courier_name || chosen.courier_name || "", 120);
        sr.courierRate = Number(chosen.rate != null ? chosen.rate : chosen.freight_charge) || null;
        sr.trackingUrl = "https://shiprocket.co/tracking/" + encodeURIComponent(awb);
        sr.status = "awb_assigned";
        sr.updatedAt = new Date(nowFn()).toISOString();
        order.shiprocket = sr;
        await saveOrderShiprocket(order.id, sr);
      }
      if (!sr.pickupScheduled) {
        const pickup = await shiprocketRequest(settings,
          "/courier/generate/pickup", { method: "POST", body: {
            shipment_id: [sr.shipmentId] } });
        const pickupOk = pickup && (pickup.pickup_status === 1 ||
          pickup.pickup_status === "1" ||
          (pickup.response && pickup.response.data) || pickup.message);
        if (!pickupOk) {
          throw srFail("shiprocket_pickup",
            "Pickup schedule nahi hua। AWB ban gaya hai — dobara dabane par sirf pickup try hoga।");
        }
        sr.pickupScheduled = true;
        sr.pickupStatus = cleanStr(
          (pickup.response && pickup.response.data &&
            pickup.response.data.pickup_scheduled_date) || pickup.message || "Pickup schedule ho gaya", 160);
        sr.status = "pickup_scheduled";
        sr.updatedAt = new Date(nowFn()).toISOString();
        order.shiprocket = sr;
        await saveOrderShiprocket(order.id, sr);
      }
      if (!sr.labelUrl) {
        try {
          const label = await shiprocketRequest(settings,
            "/courier/generate/label", { method: "POST", body: {
              shipment_id: [sr.shipmentId] } });
          sr.labelUrl = cleanStr(label.label_url ||
            (label.response && label.response.data && label.response.data.label_url) || "", 500);
          if (!sr.labelUrl) sr.labelError = "Label abhi nahi bana — dobara dabane par label banega।";
          else sr.labelError = "";
        } catch (e) {
          sr.labelError = (e && e.message) || "Label abhi nahi bana।";
        }
        sr.updatedAt = new Date(nowFn()).toISOString();
        order.shiprocket = sr;
        await saveOrderShiprocket(order.id, sr);
      }
      sr.status = sr.labelUrl ? "completed" : "pickup_scheduled";
      sr.lastError = "";
      sr.sendingAt = "";
      sr.updatedAt = new Date(nowFn()).toISOString();
      order.shiprocket = sr;
      await saveOrderShiprocket(order.id, sr);
      return { shiprocket: sr, alreadySent: false };
    } catch (e) {
      sr.lastError = (e && e.message) || "Shiprocket me galti aayi।";
      sr.sendingAt = "";
      sr.updatedAt = new Date(nowFn()).toISOString();
      order.shiprocket = sr;
      try { await saveOrderShiprocket(order.id, sr); } catch (e2) {}
      throw e;
    }
  }
  async function shiprocketTrackOrder(order, settings) {
    const sr = (order.shiprocket && typeof order.shiprocket === "object")
      ? { ...order.shiprocket } : {};
    if (!sr.awb) {
      throw srFail("shiprocket_no_awb",
        "Is order ka AWB abhi nahi bana hai। Pehle Shiprocket bhejiye।", 400);
    }
    const data = await shiprocketRequest(settings,
      "/courier/track/awb/" + encodeURIComponent(sr.awb), { method: "GET" });
    const td = (data && data.tracking_data) || data || {};
    const trackList = Array.isArray(td.shipment_track) ? td.shipment_track : [];
    const first = trackList[0] || {};
    const rawStatus = cleanStr(first.current_status || td.shipment_status ||
      td.current_status || "", 160);
    sr.trackingStatus = shiprocketTrackingText(rawStatus) || sr.trackingStatus || "";
    sr.trackingRawStatus = rawStatus;
    if (td.track_url) sr.trackingUrl = cleanStr(td.track_url, 500);
    sr.trackingUpdatedAt = new Date(nowFn()).toISOString();
    sr.updatedAt = sr.trackingUpdatedAt;
    order.shiprocket = sr;
    await saveOrderShiprocket(order.id, sr);
    return sr;
  }

  // Owner Data Lock keys (public key + password/recovery se band private
  // key). Server private key khol hi nahi sakta — password owner ke paas hai.
  async function readOwnerKeys() {
    const store = getStoreFn();
    const data = await store.get(OWNER_KEYS_KEY, { type: "json" });
    if (data && data.publicKeyJwk && typeof data.publicKeyJwk === "object") {
      return data;
    }
    return null;
  }


  // Seed + premium upgrade: KV inventory ho to MEIBO aur Samsung cover
  // ek-ek baar jodo. MEIBO pehle se live inventory me hai to ek hi baar
  // sirf premium badge/kram lagao — price, models aur baaki jaankari
  // bilkul mat badlo. Marker ke baad RJ Admin se jo badle, waisa rahega;
  // delete kiya product dobara nahi judega. Inventory na ho to kuch nahi.
  async function ensureSeedProduct() {
    try {
      const store = getStoreFn();
      const meiboMarker = await store.get(SEED_MEIBO_KEY, { type: "json" });
      const coverMarker = await store.get(SEED_SAMSUNG_COVER_KEY, { type: "json" });
      const glassPremiumMarker = await store.get(
        SEED_MEIBO_PREMIUM_KEY, { type: "json" });
      if (meiboMarker && coverMarker && glassPremiumMarker) return;
      const data = await store.get(PRODUCTS_KEY, { type: "json" });
      const products = data && Array.isArray(data.products) ? data.products : null;
      if (!products) return;
      let changed = false;
      if (!meiboMarker &&
          !products.some((p) => String(p.id) === SEED_MEIBO_PRODUCT.id)) {
        products.push({ ...SEED_MEIBO_PRODUCT });
        changed = true;
      }
      if (!coverMarker &&
          !products.some((p) => String(p.id) === SEED_SAMSUNG_COVER_PRODUCT.id)) {
        products.unshift({ ...SEED_SAMSUNG_COVER_PRODUCT });
        changed = true;
      }
      if (!glassPremiumMarker) {
        const cover = products.find(
          (p) => String(p.id) === SEED_SAMSUNG_COVER_PRODUCT.id);
        const glass = products.find(
          (p) => String(p.id) === SEED_MEIBO_PRODUCT.id);
        if (cover) {
          if (cover.featured !== true || cover.featuredRank !== 1) changed = true;
          cover.featured = true;
          cover.featuredRank = 1;
        }
        if (glass) {
          if (glass.featured !== true || glass.featuredRank !== 2) changed = true;
          glass.featured = true;
          glass.featuredRank = 2;
        }
        // Kram pakka: cover pehla, glass dusra; baaki products ka
        // aapas ka kram waisa hi. Delete kiya product wapas nahi aayega.
        const premium = [cover, glass].filter(Boolean);
        if (premium.length) {
          const rest = products.filter((p) => !premium.includes(p));
          const ordered = [...premium, ...rest];
          if (ordered.some((p, i) => p !== products[i])) changed = true;
          products.splice(0, products.length, ...ordered);
        }
      }
      if (changed) {
        await store.setJSON(PRODUCTS_KEY, {
          products, updatedAt: new Date(nowFn()).toISOString(),
        });
      }
      if (!meiboMarker) {
        await store.setJSON(SEED_MEIBO_KEY, { seededAt: new Date(nowFn()).toISOString() });
      }
      if (!coverMarker) {
        await store.setJSON(SEED_SAMSUNG_COVER_KEY, { seededAt: new Date(nowFn()).toISOString() });
      }
      if (!glassPremiumMarker) {
        await store.setJSON(SEED_MEIBO_PREMIUM_KEY, {
          seededAt: new Date(nowFn()).toISOString(),
        });
      }
    } catch (e) { /* seed na jude to bhi site chalti rahe */ }
  }
  async function readReferrals() {
    const store = getStoreFn();
    return normalizeReferrals(await store.get(REFERRALS_KEY, { type: "json" }));
  }
  async function writeReferrals(data) {
    const store = getStoreFn();
    data.clicks = data.clicks.slice(-MAX_REFERRAL_CLICKS);
    data.coupons = data.coupons.slice(-MAX_REFERRAL_COUPONS);
    await store.setJSON(REFERRALS_KEY, { ...data, updatedAt: new Date(nowFn()).toISOString() });
  }
  async function readSpin() {
    const store = getStoreFn();
    return normalizeSpin(await store.get(SPIN_KEY, { type: "json" }));
  }
  async function writeSpin(data) {
    const store = getStoreFn();
    pruneSpinData(data, nowFn());
    await store.setJSON(SPIN_KEY, { ...data, updatedAt: new Date(nowFn()).toISOString() });
  }
  // Product share link se aaya click: product ka naam inventory se
  // (na mile to khaali — purana/delete product click ko roke nahi).
  async function productNameById(productId) {
    try {
      const invData = await getStoreFn().get(PRODUCTS_KEY, { type: "json" });
      const inventory = invData && Array.isArray(invData.products)
        ? invData.products : [];
      const prod = inventory.find((x) => String(x.id) === String(productId));
      return prod ? cleanStr(prod.name, 120) : "";
    } catch (e) { return ""; }
  }

  // Customer ka referral code; na ho to bana kar save karo (unique).
  async function ensureRefCode(refData, customer) {
    const existing = refData.codes[customer.mobile];
    if (existing) {
      if (customer.name && existing.name !== customer.name) existing.name = customer.name;
      return existing.code;
    }
    const taken = new Set(Object.values(refData.codes).map((v) => v.code));
    let code = randomRefChars(7);
    while (taken.has(code)) code = randomRefChars(7);
    refData.codes[customer.mobile] = {
      code, name: customer.name || "",
      createdAt: new Date(nowFn()).toISOString(),
    };
    return code;
  }
  function referrerByCode(refData, code) {
    for (const [mobile, v] of Object.entries(refData.codes)) {
      if (v.code === code) return { mobile, name: v.name || "" };
    }
    return null;
  }
  // Staff token valid hai to true (admin referrals par 403 dene ke liye).
  async function isStaffRequest(req) {
    const secret = await staffSecret();
    const data = await verifyStaffToken(bearerToken(req, null), secret);
    if (!data) return false;
    const staff = await readList(STAFF_KEY, "staff");
    return staff.some((x) => x.id === data.staffId && x.active !== false);
  }


  /* ---------- Staff Attendance (live location + selfie) ----------
     Shop location owner set karta hai (default Nehra approx).
     Radius ke andar + selfie = auto APPROVED, warna REJECTED reason ke saath.
     Staff sirf apni entry/history, owner sab dekhta hai. */
  const SHOP_DEFAULT = { lat: 26.3145, lng: 85.9712, radius: 150, cutoff: "10:00" };
  function validCutoff(v){
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v||""));
    return m ? m[1]+":"+m[2] : null;
  }
  function kolkataMinutes(now){
    const parts = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",
      hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
    const h = Number(parts.find(x=>x.type==="hour").value);
    const mi = Number(parts.find(x=>x.type==="minute").value);
    return h*60+mi;
  }
  async function attendanceSettings(){
    const d = await getStoreFn().get(ATTENDANCE_SETTINGS_KEY, { type: "json" });
    if (d && isFinite(Number(d.lat)) && isFinite(Number(d.lng)))
      return { lat: Number(d.lat), lng: Number(d.lng),
        radius: Math.min(2000, Math.max(30, Number(d.radius) || 150)),
        cutoff: validCutoff(d.cutoff) || "10:00",
        setByOwner: !!d.setByOwner };
    return { ...SHOP_DEFAULT, setByOwner: false };
  }
  function haversineM(a,b,c,d){
    const R=6371000, t=x=>x*Math.PI/180;
    const h=Math.sin(t(c-a)/2)**2+Math.cos(t(a))*Math.cos(t(c))*Math.sin(t(d-b)/2)**2;
    return Math.round(2*R*Math.asin(Math.sqrt(h)));
  }

  return async function handler(req) {
    const url = new URL(req.url);
    // /api/login -> /login
    const path = url.pathname
      .replace(/^\/api/, "")
      .replace(/\/+$/, "") || "/";
    const segments = path.split("/").filter(Boolean);
    const route = segments[0] || "";
    const subRoute = segments[1] || "";
    const subRoute2 = segments[2] || "";

    if (req.method === "OPTIONS") return json(204, {});

    try {


      if (route === "attendance" && req.method === "GET") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        const settings = await attendanceSettings();
        let list = await readList(ATTENDANCE_KEY, "attendance");
        if (auth.role === "staff")
          list = list.filter(x => x.staffId === auth.staff.id);
        const date = url.searchParams.get("date") || "";
        if (date) list = list.filter(x => x.date === date);
        return json(200, { ok:true, role:auth.role, settings,
          attendance: list.slice(0, 300) });
      }
      if (route === "attendance" && subRoute === "settings" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body={}; try{ body=await req.json(); }catch(e){}
        const cur = await attendanceSettings();
        const hasLoc = body.lat!=null && body.lng!=null;
        const lat=hasLoc?Number(body.lat):cur.lat;
        const lng=hasLoc?Number(body.lng):cur.lng;
        const radius=Math.min(2000, Math.max(30,
          Number(body.radius)||cur.radius||150));
        const cutoff = body.cutoff!=null ? validCutoff(body.cutoff) : cur.cutoff;
        if (!isFinite(lat)||!isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)
          return json(400,{error:"bad_location"});
        if (!cutoff) return json(400,{error:"bad_cutoff"});
        const setByOwner = hasLoc ? true : cur.setByOwner;
        await getStoreFn().setJSON(ATTENDANCE_SETTINGS_KEY,
          { lat, lng, radius, cutoff, setByOwner,
            at:new Date(nowFn()).toISOString() });
        return json(200,{ok:true,settings:{lat,lng,radius,cutoff,setByOwner}});
      }
      if (route === "attendance" && subRoute === "decision" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body={}; try{ body=await req.json(); }catch(e){}
        const decision = body.decision==="approved" ? "approved"
          : body.decision==="rejected" ? "rejected" : "";
        if (!decision || !body.id) return json(400,{error:"bad_decision"});
        let list = await readList(ATTENDANCE_KEY, "attendance");
        const entry = list.find(x => x.id === String(body.id));
        if (!entry) return json(404,{error:"not_found"});
        if (entry.status !== "pending")
          return json(409,{error:"already_decided",status:entry.status});
        entry.status = decision;
        entry.reason = decision==="approved"
          ? "Owner ne approve kiya" : "Owner ne reject kiya";
        entry.decidedBy = auth.actor;
        entry.decidedAt = new Date(nowFn()).toISOString();
        await writeList(ATTENDANCE_KEY, "attendance", list);
        await addActivity(auth,"attendance",entry.id,
          (decision==="approved"?"✅ Attendance owner-approved":"❌ Attendance owner-rejected")+
          " — "+entry.name);
        return json(200,{ok:true,entry:{...entry,selfie:undefined}});
      }
      if (route === "attendance" && req.method === "POST") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        let body={}; try{ body=await req.json(); }catch(e){}
        const settings = await attendanceSettings();
        const lat=Number(body.lat), lng=Number(body.lng);
        const hasLoc = isFinite(lat)&&isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
        const selfie = typeof body.selfie==="string" &&
          body.selfie.startsWith("data:image/") && body.selfie.length<=90000
          ? body.selfie : "";
        const dist = hasLoc ? haversineM(settings.lat,settings.lng,lat,lng) : null;
        let status="approved", reason="";
        if (!hasLoc){ status="rejected"; reason="Location nahi mili"; }
        else if (!selfie){ status="rejected"; reason="Selfie nahi hai"; }
        else if (dist > settings.radius){
          status="rejected";
          reason="Dukaan se "+dist+" meter door hain (allowed "+settings.radius+"m)";
        }
        const now = new Date(nowFn());
        if (status==="approved" && auth.role==="staff") {
          const cm = settings.cutoff.split(":");
          const cutoffMin = Number(cm[0])*60 + Number(cm[1]);
          if (kolkataMinutes(now) >= cutoffMin) {
            status = "pending";
            reason = settings.cutoff + " baje ke baad lagi hai — Owner approval ka wait kijiye";
          }
        }
        const entry = { id: randomHex(6),
          staffId: auth.role==="staff" ? auth.staff.id : "owner",
          name: auth.actor, role: auth.role,
          date: now.toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}),
          at: now.toISOString(),
          lat: hasLoc?lat:null, lng: hasLoc?lng:null,
          accuracy: isFinite(Number(body.accuracy))?Math.round(Number(body.accuracy)):null,
          distance: dist, selfie, status, reason };
        let list = await readList(ATTENDANCE_KEY, "attendance");
        list.unshift(entry);
        list = list.slice(0, 500);
        await writeList(ATTENDANCE_KEY, "attendance", list);
        if (auth.role==="staff") {
          await addActivity(auth,"attendance",entry.id,
            (status==="approved"?"✅ Attendance approved":
             status==="pending"?"⏳ Attendance pending — Owner approval chahiye":
             "❌ Attendance rejected")+
            " — "+auth.actor+(dist!=null?" · dukaan se "+dist+"m":""));
          try{ await sendOwnerPush("👥 Staff Attendance",
            auth.actor+" — "+(status==="approved"?"✅ Approved":
              status==="pending"?"⏳ Pending — aapka approval chahiye":"❌ Rejected")+
            (dist!=null?", dukaan se "+dist+"m":""),
            "/admin/?tab=attendance","attendance"); }catch(e){}
        }
        return json(200,{ok:true,entry:{...entry,selfie:undefined},settings});
      }

      if (route === "social" && subRoute === "youtube" && req.method === "GET") {
        const YT_CHANNEL_ID = "UCxwNTSa1LVkHeu2vykAOOeA";
        const YT_CACHE_KEY = "youtube-cache.json";
        const YT_TTL = 60 * 60 * 1000;
        const ytDedupe = (list) => {
          const seenIds = new Set(), seenTitles = new Set(), out = [];
          for (const v of (Array.isArray(list) ? list : [])) {
            const id = String((v && v.videoId) || "");
            const titleKey = String((v && v.title) || "").trim().toLowerCase().replace(/\s+/g, " ");
            if (!id || seenIds.has(id) || (titleKey && seenTitles.has(titleKey))) continue;
            seenIds.add(id); if (titleKey) seenTitles.add(titleKey); out.push(v);
            if (out.length >= 3) break;
          }
          return out;
        };
        const store = getStoreFn();
        let cache = null;
        try { cache = await store.get(YT_CACHE_KEY, { type: "json" }); } catch (e) {}
        const cachedVideos = cache && Array.isArray(cache.videos) ? ytDedupe(cache.videos) : [];
        if (cache && Array.isArray(cache.videos) && cache.fetchedAt &&
            Date.now() - cache.fetchedAt < YT_TTL &&
            (cachedVideos.length >= 3 || cache.videos.length < 3)) {
          return json(200, { ok: true, videos: cachedVideos, cached: true,
            channel: "https://youtube.com/@rjmobile-repairing" });
        }
        try {
          const r = await fetch(
            "https://www.youtube.com/feeds/videos.xml?channel_id=" + YT_CHANNEL_ID,
            { headers: { "User-Agent": "RJMobileStore/1.0" } });
          if (!r.ok) throw new Error("rss " + r.status);
          const xml = await r.text();
          const dec = (s) => String(s || "")
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
            .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
          const videos = [];
          const entries = xml.split("<entry>").slice(1);
          for (const e of entries) {
            const id = (e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
            if (!id) continue;
            const title = dec((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
            const published = dec((e.match(/<published>([^<]+)<\/published>/) || [])[1]);
            const thumb = (e.match(/<media:thumbnail url="([^"]+)"/) || [])[1] ||
              ("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg");
            const titleKey = title.trim().toLowerCase().replace(/\s+/g, " ");
            if (videos.some((v) => v.videoId === id ||
                (titleKey && v.title.trim().toLowerCase().replace(/\s+/g, " ") === titleKey))) continue;
            videos.push({ videoId: id, title, published, thumbnail: thumb,
              url: "https://www.youtube.com/watch?v=" + id });
            if (videos.length >= 3) break;
          }
          if (!videos.length) throw new Error("rss empty");
          try { await store.setJSON(YT_CACHE_KEY,
            { fetchedAt: Date.now(), videos }); } catch (e) {}
          return json(200, { ok: true, videos, cached: false,
            channel: "https://youtube.com/@rjmobile-repairing" });
        } catch (e) {
          if (cache && Array.isArray(cache.videos) && cache.videos.length) {
            return json(200, { ok: true, videos: ytDedupe(cache.videos), cached: true, stale: true,
              channel: "https://youtube.com/@rjmobile-repairing" });
          }
          return json(200, { ok: false, videos: [],
            channel: "https://youtube.com/@rjmobile-repairing" });
        }
      }

      if (route === "products" && req.method === "GET") {
        await ensureSeedProduct();
        const store = getStoreFn();
        const data = await store.get(PRODUCTS_KEY, { type: "json" });
        const products = data && Array.isArray(data.products) ? data.products : null;
        if (!products) return json(200, { products: null, pricesVisible: false });
        // Full price sirf valid customer ya admin token par; guest ko masked.
        let pricesVisible = false;
        const token = bearerToken(req, null);
        if (token) {
          const config = await getAdminConfig();
          if ((config.mode === "env" || config.mode === "stored") &&
              (await verifyToken(token, config.secret))) {
            pricesVisible = true;
          } else if (await customerFromRequest(req, null)) {
            pricesVisible = true;
          }
        }
        return json(200, {
          products: pricesVisible ? products : products.map(maskProduct),
          pricesVisible,
        });
      }

      if (route === "login" && req.method === "POST") {
        const config = await getAdminConfig();
        if (config.mode === "none") {
          return json(503, { error: "setup_required" });
        }
        if (config.mode === "invalid") {
          return json(500, { error: "server_error" });
        }
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        const okEmail = await safeEqual(email, config.email);
        const okPass = config.mode === "env"
          ? await safeEqual(password, config.password)
          : password.length <= MAX_PASSWORD_LENGTH &&
            (await verifyPasswordHash(password, config.salt, config.hash, config.iterations));
        if (!okEmail || !okPass) {
          await sleep(500); // slow down guessing
          return json(401, { error: "invalid_credentials" });
        }
        return json(200, { token: await makeToken(config.email, config.secret), role: "owner", name: "Owner (RJ)" });
      }

      if (route === "setup" && req.method === "POST") {
        // One-time only: allowed solely when no env password and no
        // admin.json exist yet. Once a password is set this returns 409.
        const config = await getAdminConfig();
        if (config.mode !== "none") {
          await sleep(500);
          return json(409, { error: "already_setup" });
        }
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "");
        const okEmail = await safeEqual(email, config.email);
        const okPass = password.length >= MIN_PASSWORD_LENGTH &&
          password.length <= MAX_PASSWORD_LENGTH;
        if (!okEmail || !okPass) {
          await sleep(500); // generic error, slow down guessing
          return json(400, { error: "invalid_setup" });
        }
        const salt = randomHex(16);
        const hash = await hashPassword(password, salt);
        const store = getStoreFn();
        await store.setJSON(ADMIN_KEY, {
          email: config.email, salt, hash, iterations: PBKDF2_ITERATIONS,
        });
        return json(200, {
          token: await makeToken(config.email, storedTokenSecret(hash)),
        });
      }

      if (route === "products" && req.method === "POST") {
        const config = await getAdminConfig();
        if (config.mode === "none") {
          return json(503, { error: "setup_required" });
        }
        if (config.mode === "invalid") {
          return json(500, { error: "server_error" });
        }
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const auth = req.headers.get("authorization") || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : body.token;
        if (!(await verifyToken(token, config.secret))) {
          return json(401, { error: "unauthorized" });
        }
        const result = validateProducts(body.products);
        if (result.error) return json(400, { error: result.error });
        const store = getStoreFn();
        await store.setJSON(PRODUCTS_KEY, {
          products: result.products,
          updatedAt: new Date().toISOString(),
        });
        return json(200, { ok: true, count: result.products.length });
      }


      /* ---------- Customer accounts (mobile + PIN, no SMS OTP) ---------- */
      if (route === "customer" && subRoute === "register" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const name = cleanStr(body.name, 80);
        const mobile = normalizeMobile(body.mobile);
        const pin = String(body.pin || body.password || "");
        const address = cleanStr(body.address, 500);
        const city = cleanStr(body.city, 80);
        const state = cleanStr(body.state, 80);
        const pincode = cleanStr(body.pincode || body.pinCode, 6);
        const loc = cleanLocation(body.location);
        if (name.length < 2 || !mobile || pin.length < 4 || pin.length > 64 ||
            !loc.ok || (pincode && !/^\d{6}$/.test(pincode))) {
          await sleep(500);
          return json(400, { error: "invalid_registration" });
        }
        const customers = await readList(CUSTOMERS_KEY, "customers");
        if (customers.some((c) => c.mobile === mobile)) {
          return json(409, { error: "mobile_exists" });
        }
        if (customers.length >= MAX_CUSTOMERS) {
          return json(400, { error: "too_many_customers" });
        }
        const salt = randomHex(16);
        const nowIso = new Date(nowFn()).toISOString();
        const customer = {
          name, mobile, address, city, state, pincode, location: loc.location,
          salt, hash: await hashPassword(pin, salt), iterations: PBKDF2_ITERATIONS,
          createdAt: nowIso, lastLoginAt: nowIso,
        };
        /* Spin referral: dost ke link (?ref=CODE) se aakar NAYA account
           banaya ho to referrer yaad rakho. Us dost ke pehle spin par
           referrer ko 1 extra spin milega. Purane customer ke login par
           ye nahi lagta, aur apne hi mobile se self-refer bhi nahi. */
        const refCode = cleanRefCode(body.referralCode);
        if (refCode) {
          const refData = await readReferrals();
          const referrer = referrerByCode(refData, refCode);
          if (referrer && referrer.mobile !== mobile) {
            customer.referredByCode = refCode;
            customer.referredByMobile = referrer.mobile;
            customer.referredAt = nowIso;
          }
        }
        customers.push(customer);
        await writeList(CUSTOMERS_KEY, "customers", customers);
        const secret = await customerSecret();
        return json(201, {
          token: await makeCustomerToken(mobile, secret),
          profile: publicProfile(customer),
        });
      }

      if (route === "customer" && subRoute === "login" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const mobile = normalizeMobile(body.mobile);
        const pin = String(body.pin || body.password || "");
        const customers = await readList(CUSTOMERS_KEY, "customers");
        const customer = mobile ? customers.find((c) => c.mobile === mobile) : null;
        const ok = !!customer && pin.length <= 64 &&
          (await verifyPasswordHash(pin, customer.salt, customer.hash, customer.iterations));
        if (!ok) {
          await sleep(500);
          return json(401, { error: "invalid_credentials" });
        }
        customer.lastLoginAt = new Date().toISOString();
        await writeList(CUSTOMERS_KEY, "customers", customers);
        const secret = await customerSecret();
        return json(200, {
          token: await makeCustomerToken(mobile, secret),
          profile: publicProfile(customer),
        });
      }

      if (route === "customer" && subRoute === "me" && req.method === "GET") {
        const found = await customerFromRequest(req, null);
        if (!found) return json(401, { error: "unauthorized" });
        return json(200, { profile: publicProfile(found.customer) });
      }

      if (route === "customer" && subRoute === "profile" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const found = await customerFromRequest(req, body);
        if (!found) return json(401, { error: "unauthorized" });
        const c = found.customer;
        if (body.name !== undefined) {
          const name = cleanStr(body.name, 80);
          if (name.length < 2) return json(400, { error: "invalid_profile" });
          c.name = name;
        }
        if (body.address !== undefined) c.address = cleanStr(body.address, 500);
        if (body.city !== undefined) c.city = cleanStr(body.city, 80);
        if (body.state !== undefined) c.state = cleanStr(body.state, 80);
        if (body.pincode !== undefined || body.pinCode !== undefined) {
          const pincode = cleanStr(body.pincode || body.pinCode, 6);
          if (pincode && !/^\d{6}$/.test(pincode)) {
            return json(400, { error: "invalid_profile" });
          }
          c.pincode = pincode;
        }
        if (body.location !== undefined) {
          const loc = cleanLocation(body.location);
          if (!loc.ok) return json(400, { error: "invalid_profile" });
          c.location = loc.location;
        }
        await writeList(CUSTOMERS_KEY, "customers", found.customers);
        return json(200, { profile: publicProfile(c) });
      }

      /* ---------- Orders (logged-in customer only) ---------- */
      if (route === "orders" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const found = await customerFromRequest(req, body);
        if (!found) return json(401, { error: "login_required" });
        const account = found.customer;
        const name = cleanStr(body.name, 80) || (account ? account.name : "");
        const mobile = normalizeMobile(body.mobile) || (account ? account.mobile : "");
        const address = cleanStr(body.address, 500) || (account ? account.address : "");
        const city = cleanStr(body.city, 80) || (account ? account.city || "" : "");
        const state = cleanStr(body.state, 80) || (account ? account.state || "" : "");
        const pincode = cleanStr(body.pincode || body.pinCode, 6) ||
          (account ? account.pincode : "");
        const paymentType = body.paymentType === "cod" ? "cod" : "prepaid";
        // Order ki live location; na bheji ho to profile wali saved location.
        const loc = body.location !== undefined
          ? cleanLocation(body.location)
          : cleanLocation(account ? account.location : null);
        const missingAddr = [];
        if (!name || name.length < 3) missingAddr.push("customer ka naam");
        if (!mobile) missingAddr.push("sahi 10 ank ka mobile number");
        if (!address || address.length < 12) missingAddr.push("pura address");
        if (!city || city.length < 2) missingAddr.push("shahar (city)");
        if (!state || state.length < 2) missingAddr.push("rajya (state)");
        if (!/^\d{6}$/.test(pincode || "")) missingAddr.push("6 ank ka PIN code");
        if (!Array.isArray(body.items) || body.items.length < 1 ||
            body.items.length > 100 || !loc.ok) {
          return json(400, { error: "invalid_order" });
        }
        if (missingAddr.length) {
          return json(400, { error: "address_incomplete", missing: missingAddr,
            message: "Delivery ke liye ye jaankari baki hai: " + missingAddr.join(", ") + "।" });
        }
        const items = [];
        for (const raw of body.items) {
          if (!raw || typeof raw !== "object") return json(400, { error: "invalid_order" });
          const itemName = cleanStr(raw.name, 140);
          const qty = Math.round(Number(raw.qty));
          if (!itemName || !Number.isFinite(qty) || qty < 1 || qty > 999) {
            return json(400, { error: "invalid_order" });
          }
          items.push({
            id: (typeof raw.id === "number" || typeof raw.id === "string") ? raw.id : null,
            name: itemName,
            model: cleanStr(raw.model, 60),
            color: cleanStr(raw.color, 60),
            price: cleanMoney(raw.price),
            qty,
          });
        }
        let t = (body.totals && typeof body.totals === "object") ? body.totals : {};
        // Inventory available ho to price/offer/total server se recompute karo
        // (client ke bheje totals par bharosa nahi).
        await ensureSeedProduct();
        const invData = await getStoreFn().get(PRODUCTS_KEY, { type: "json" });
        const inventory = invData && Array.isArray(invData.products)
          ? invData.products : null;
        let subtotal = cleanMoney(t.subtotal);
        let discount = cleanMoney(t.discount);
        if (inventory) {
          const byId = new Map(inventory.map((x) => [String(x.id), x]));
          subtotal = 0;
          const byPct = {};
          for (const item of items) {
            const prod = byId.get(String(item.id));
            if (!prod) return json(400, { error: "invalid_order" });
            // Model wala product: customer ka chuna model list me hona
            // chahiye, warna order roko — galat model aage nahi jayega.
            const prodModels = cleanModels(prod.models);
            if (prodModels.length && !prodModels.includes(item.model)) {
              return json(400, { error: "invalid_model" });
            }
            if (!prodModels.length) item.model = "";
            const prodColors = cleanColors(prod.colors);
            if (prodColors.length && !prodColors.includes(item.color)) {
              return json(400, { error: "invalid_color" });
            }
            if (!prodColors.length) item.color = "";
            const variant = [item.model, item.color].filter(Boolean).join(", ");
            item.name = (cleanStr(prod.name, 140) || item.name) +
              (variant ? " (" + variant + ")" : "");
            item.price = cleanMoney(prod.price);
            subtotal += item.price * item.qty;
            const offer = 30; // DEMO: Prepaid पर सब products पर 30% OFF, COD पर नहीं
            if (paymentType === "prepaid" && offer) {
              byPct[offer] = (byPct[offer] || 0) + item.price * item.qty;
            }
          }
          discount = Object.keys(byPct).reduce((sum, pct) =>
            sum + Math.round(byPct[pct] * Number(pct) / 100), 0);
        }
        if (subtotal <= 0) return json(400, { error: "invalid_order" });
        discount = Math.min(discount, subtotal);

        /* ----- Refer & Earn: sab eligibility server par check hoti hai,
           client ke bheje discount par bharosa nahi. ----- */
        const nowMs = nowFn();
        const nowIso = new Date(nowMs).toISOString();
        const clientOrderKey = cleanStr(body.clientOrderKey, 80);
        const ordersExisting = await readList(ORDERS_KEY, "orders");
        if (clientOrderKey) {
          const dup = ordersExisting.find((o) =>
            o.clientOrderKey === clientOrderKey &&
            o.customerMobile === account.mobile);
          if (dup) {
            // Wahi order dobara submit hua — duplicate order/coupon nahi.
            return json(200, { ok: true, orderId: dup.id, id: dup.id,
              duplicate: true, totals: dup.totals,
              primeDiscount: cleanMoney(dup.totals && dup.totals.primeDiscount),
              prime: primeInfo(primeOrderCount(ordersExisting, account.mobile)) });
          }
        }
        const refData = await readReferrals();
        let referralDiscount = 0;
        let referralApplied = null; // {code, referrerMobile, referrerName}
        const refCode = cleanRefCode(body.referralCode);
        if (refCode) {
          const referrer = referrerByCode(refData, refCode);
          // Self-refer par na 2% na coupon; ek visitor ko zindagi me ek hi
          // baar 2% (usedVisitors). Galat code chup-chaap ignore.
          if (referrer && referrer.mobile !== account.mobile &&
              !refData.usedVisitors[account.mobile]) {
            referralDiscount = Math.round(
              (subtotal - discount) * REFERRAL_VISITOR_PCT / 100);
            if (referralDiscount > 0) {
              referralApplied = { code: refCode,
                referrerMobile: referrer.mobile, referrerName: referrer.name };
            }
          }
        }
        const afterReferral = subtotal - discount - referralDiscount;
        /* Ek order par ek hi coupon: ya RJ5- (Refer) ya RJSPIN-
           (Spin & Win). Spin coupon sirf Prepaid UPI par, minimum
           order afterReferral amount par, percent par cap ke saath.
           Sab check server par dobara hota hai. */
        let couponDiscount = 0;
        let couponApplied = null;
        let spinCouponApplied = null;
        let spinFreeDelivery = false;
        let spinData = null;
        const couponCode = cleanCouponCode(body.couponCode);
        const spinCouponCode = cleanSpinCouponCode(body.couponCode);
        if (body.couponCode) {
          if (spinCouponCode) {
            spinData = await readSpin();
            const chk = checkSpinCoupon(spinData, spinCouponCode,
              account.mobile, afterReferral, paymentType, nowMs);
            if (chk.error) {
              return json(400, { error: chk.error,
                minOrder: chk.minOrder || 0, amount: afterReferral });
            }
            couponDiscount = chk.discount;
            spinCouponApplied = chk.coupon;
            spinFreeDelivery = !!chk.freeDelivery;
          } else if (couponCode) {
            const chk = checkCoupon(refData, couponCode, account.mobile,
              afterReferral, nowMs);
            if (chk.error) return json(400, { error: chk.error });
            couponDiscount = chk.discount;
            couponApplied = chk.coupon;
          } else {
            return json(400, { error: "coupon_invalid" });
          }
        }
        const afterCoupon = afterReferral - couponDiscount;
        /* Prime 3%: server khud pichhle order ginta hai (3+ = Prime),
           client ke bheje discount par bharosa nahi. Prepaid/referral/
           coupon ke baad bache amount par lagta hai, COD par bhi. */
        const prevOrderCount = primeOrderCount(ordersExisting, account.mobile);
        const primeDiscount = prevOrderCount >= PRIME_ORDER_TARGET
          ? Math.round(afterCoupon * PRIME_PCT / 100) : 0;
        const afterDiscount = afterCoupon - primeDiscount;
        const delivery = spinFreeDelivery ? 0
          : (afterDiscount >= 599 ? 0 : 99);
        const total = afterDiscount + delivery;
        const payNow = paymentType === "cod" ? Math.round(total * 0.50) : total;
        t = { subtotal, discount, referralDiscount, couponDiscount,
          spinDiscount: spinCouponApplied ? couponDiscount : 0,
          spinFreeDelivery,
          primeDiscount, delivery, total, payNow, balance: total - payNow };

        const orderId = "RJ" + Date.now().toString(36).toUpperCase() +
          randomHex(2).toUpperCase().slice(0, 3);
        const order = {
          id: orderId,
          clientOrderKey: clientOrderKey || null,
          customerMobile: account ? account.mobile : null,
          name, mobile, address, city, state, pincode, location: loc.location,
          items,
          totals: {
            subtotal: cleanMoney(t.subtotal),
            discount: cleanMoney(t.discount),
            referralDiscount: cleanMoney(t.referralDiscount),
            couponDiscount: cleanMoney(t.couponDiscount),
            spinDiscount: cleanMoney(t.spinDiscount),
            spinFreeDelivery: !!t.spinFreeDelivery,
            primeDiscount: cleanMoney(t.primeDiscount),
            delivery: cleanMoney(t.delivery),
            total: cleanMoney(t.total),
            payNow: cleanMoney(t.payNow),
            balance: cleanMoney(t.balance),
          },
          primeApplied: primeDiscount > 0,
          orderNumber: prevOrderCount + 1,
          referralCode: referralApplied ? referralApplied.code : null,
          couponCode: couponApplied ? couponApplied.code
            : (spinCouponApplied ? spinCouponApplied.code : null),
          spinCoupon: spinCouponApplied ? {
            code: spinCouponApplied.code,
            label: spinCouponApplied.label || "",
            type: spinCouponApplied.type || "",
            discount: couponDiscount,
            freeDelivery: spinFreeDelivery,
          } : null,
          paymentType,
          status: "WhatsApp par bheja gaya",
          createdAt: nowIso,
        };
        const orders = ordersExisting;
        orders.unshift(order);
        await writeList(ORDERS_KEY, "orders", orders.slice(0, MAX_ORDERS));

        /* Referral conversion + coupon issue/redeem (order banne ke baad).
           Visitor ka order hi refer karne wale ko coupon dilata hai. */
        let refChanged = false;
        if (referralApplied) {
          refData.usedVisitors[account.mobile] = {
            code: referralApplied.code,
            referrerMobile: referralApplied.referrerMobile,
            orderId, at: nowIso,
          };
          const deviceId = cleanDeviceId(body.deviceId);
          let click = deviceId ? refData.clicks.find((c) =>
            c.code === referralApplied.code && c.deviceId === deviceId &&
            !c.convertedOrderId) : null;
          if (!click) {
            click = { id: randomHex(6), code: referralApplied.code,
              referrerMobile: referralApplied.referrerMobile,
              referrerName: referralApplied.referrerName,
              deviceId: deviceId || "", at: nowIso,
              productId: cleanProductId(body.productId) || null,
              productName: "", visitorMobile: null,
              visitorName: "", convertedOrderId: null, orderAmount: null,
              orderAt: null, couponCode: null };
            refData.clicks.push(click);
          }
          click.visitorMobile = account.mobile;
          click.visitorName = account.name || name;
          click.convertedOrderId = orderId;
          click.orderAmount = total;
          click.orderAt = nowIso;
          // Ek converted visitor par ek hi coupon.
          let coupon = refData.coupons.find((c) =>
            c.fromVisitorMobile === account.mobile);
          if (!coupon) {
            const taken = new Set(refData.coupons.map((c) => c.code));
            let code = "RJ5-" + randomRefChars(6);
            while (taken.has(code)) code = "RJ5-" + randomRefChars(6);
            coupon = {
              code,
              referrerMobile: referralApplied.referrerMobile,
              referrerName: referralApplied.referrerName,
              percent: REFERRAL_COUPON_PCT, minOrder: REFERRAL_COUPON_MIN,
              issuedAt: nowIso,
              expiresAt: new Date(nowMs + REFERRAL_COUPON_TTL_MS).toISOString(),
              status: "pending", usedAt: null, usedOrderId: null,
              fromVisitorMobile: account.mobile, fromOrderId: orderId,
            };
            refData.coupons.push(coupon);
          }
          click.couponCode = coupon.code;
          refChanged = true;
        }
        if (couponApplied) {
          couponApplied.status = "used";
          couponApplied.usedAt = nowIso;
          couponApplied.usedOrderId = orderId;
          refChanged = true;
        }
        if (refChanged) await writeReferrals(refData);
        if (spinCouponApplied && spinData) {
          spinCouponApplied.status = "used";
          spinCouponApplied.usedAt = nowIso;
          spinCouponApplied.usedOrderId = orderId;
          await writeSpin(spinData);
        }
        await sendOwnerPush("🛍️ नया Order आया है!",
          name + " ने order किया — " +
          items.map((i) => i.name + " × " + i.qty).join(", ") +
          " · कुल " + moneyInr(total) + " · " +
          (paymentType === "cod"
            ? "COD (advance " + moneyInr(payNow) + ", बाकी " +
              moneyInr(total - payNow) + ")"
            : "Prepaid UPI"),
          "/admin/?tab=orders", "order-" + orderId);
        return json(201, { ok: true, orderId, id: orderId, totals: order.totals,
          referralDiscount, couponDiscount,
          spinDiscount: spinCouponApplied ? couponDiscount : 0,
          spinFreeDelivery,
          couponCode: order.couponCode,
          primeDiscount,
          prime: { ...primeInfo(prevOrderCount + 1),
            justBecamePrime: prevOrderCount + 1 === PRIME_ORDER_TARGET } });
      }


      /* ---------- Refer & Earn ---------- */
      if (route === "referral" && subRoute === "click" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const code = cleanRefCode(body.code || body.referralCode);
        const deviceId = cleanDeviceId(body.deviceId);
        const productId = cleanProductId(body.productId);
        if (!code || !deviceId) return json(400, { error: "invalid_click" });
        const refData = await readReferrals();
        const referrer = referrerByCode(refData, code);
        if (!referrer) return json(200, { ok: false, valid: false });
        // Login customer apna hi link khole to click nahi gina jayega.
        const found = await customerFromRequest(req, body);
        if (found && found.customer.mobile === referrer.mobile) {
          return json(200, { ok: true, valid: true, self: true, counted: false });
        }
        const existing = refData.clicks.find((c) =>
          c.code === code && c.deviceId === deviceId);
        if (existing) {
          // Pehle bina product ke click hua tha aur ab product link se
          // aaya hai to product jod do (count dobara nahi badhega).
          if (productId && !existing.productId) {
            existing.productId = productId;
            existing.productName = await productNameById(productId);
            await writeReferrals(refData);
          }
          return json(200, { ok: true, valid: true, counted: false, deduped: true });
        }
        refData.clicks.push({
          id: randomHex(6), code,
          referrerMobile: referrer.mobile, referrerName: referrer.name,
          deviceId, at: new Date(nowFn()).toISOString(),
          productId: productId || null,
          productName: productId ? await productNameById(productId) : "",
          visitorMobile: null, visitorName: "",
          convertedOrderId: null, orderAmount: null, orderAt: null,
          couponCode: null,
        });
        await writeReferrals(refData);
        return json(200, { ok: true, valid: true, counted: true });
      }

      if (route === "referral" && subRoute === "me" && req.method === "GET") {
        const found = await customerFromRequest(req, null);
        if (!found) return json(401, { error: "login_required" });
        const refData = await readReferrals();
        const code = await ensureRefCode(refData, found.customer);
        await writeReferrals(refData);
        const nowMs = nowFn();
        const myClicks = refData.clicks.filter((c) =>
          c.referrerMobile === found.customer.mobile);
        const myOrders = await readList(ORDERS_KEY, "orders");
        const myCoupons = refData.coupons
          .filter((c) => c.referrerMobile === found.customer.mobile)
          .slice().sort((a, b) =>
            String(b.issuedAt || "").localeCompare(String(a.issuedAt || "")));
        return json(200, {
          code,
          visitorPct: REFERRAL_VISITOR_PCT,
          couponPct: REFERRAL_COUPON_PCT,
          couponMinOrder: REFERRAL_COUPON_MIN,
          clicks: myClicks.length,
          visitors: new Set(myClicks.map((c) => c.deviceId)).size,
          convertedOrders: myClicks.filter((c) => c.convertedOrderId).length,
          coupons: myCoupons.map((c) => publicCoupon(c, nowMs)),
          visitorDiscountUsed: !!refData.usedVisitors[found.customer.mobile],
          prime: primeInfo(primeOrderCount(myOrders, found.customer.mobile)),
        });
      }

      /* ---------- Spin & Win — Bada Dhamaka ---------- */
      if (route === "spin" && subRoute === "me" && req.method === "GET") {
        const found = await customerFromRequest(req, null);
        if (!found) return json(401, { error: "login_required" });
        const spinData = await readSpin();
        const nowMs = nowFn();
        const today = kolkataDateKey(nowMs);
        const todaySpin = spinData.spins.find((x) =>
          x.mobile === found.customer.mobile && x.date === today) || null;
        const todayCoupon = todaySpin && todaySpin.couponCode
          ? spinData.coupons.find((c) => c.code === todaySpin.couponCode)
          : null;
        const myCoupons = spinData.coupons
          .filter((c) => c.mobile === found.customer.mobile &&
            couponStatus(c, nowMs) === "pending")
          .slice().sort((a, b) =>
            String(b.issuedAt || "").localeCompare(String(a.issuedAt || "")));
        const extraSpins =
          Math.max(0, Math.round(Number(
            spinData.extraBalances[found.customer.mobile]) || 0));
        const spinsToday = spinData.spins.filter((x) =>
          x.mobile === found.customer.mobile && x.date === today).length;
        // Dost ko bhejne wala link: purana referral code hi reuse hota
        // hai, taaki Refer & Earn 2%/5% bhi waisa hi chale.
        const refData = await readReferrals();
        const shareCode = await ensureRefCode(refData, found.customer);
        await writeReferrals(refData);
        return json(200, {
          ok: true, date: today,
          spunToday: !!todaySpin,
          spinsToday,
          extraSpins,
          canSpin: !todaySpin || extraSpins > 0,
          extraEarnedToday: spinData.extraEarned.filter((x) =>
            x.referrerMobile === found.customer.mobile &&
            x.date === today).length,
          shareCode,
          sharePath: "/?ref=" + shareCode + "#spin",
          today: todaySpin ? {
            prizeIndex: todaySpin.prizeIndex,
            label: todaySpin.label || "",
            at: todaySpin.at || null,
            coupon: todayCoupon ? publicSpinCoupon(todayCoupon, nowMs) : null,
          } : null,
          coupons: myCoupons.map((c) => publicSpinCoupon(c, nowMs)),
          prizes: SPIN_PRIZES.map((x, i) => ({ index: i, label: x.label,
            type: x.type, percent: x.percent, amount: x.amount,
            minOrder: x.minOrder, cap: x.cap })),
        });
      }

      if (route === "spin" && !subRoute && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* khaali body chalegi */ }
        const found = await customerFromRequest(req, body);
        if (!found) return json(401, { error: "login_required" });
        const spinData = await readSpin();
        const nowMs = nowFn();
        const nowIso = new Date(nowMs).toISOString();
        const today = kolkataDateKey(nowMs);
        const todaySpins = spinData.spins.filter((x) =>
          x.mobile === found.customer.mobile && x.date === today);
        const extraBalance = Math.max(0, Math.round(Number(
          spinData.extraBalances[found.customer.mobile]) || 0));
        // Pehla spin roz wala; uske baad ke spin bache extra balance se.
        const useExtra = todaySpins.length >= 1;
        if (useExtra && extraBalance <= 0) {
          const already = todaySpins[todaySpins.length - 1];
          const cpn = already.couponCode
            ? spinData.coupons.find((c) => c.code === already.couponCode)
            : null;
          return json(409, { error: "spin_already_today", date: today,
            extraSpins: 0, spinsToday: todaySpins.length,
            today: { prizeIndex: already.prizeIndex,
              label: already.label || "", at: already.at || null,
              coupon: cpn ? publicSpinCoupon(cpn, nowMs) : null } });
        }
        const firstEverSpin = !spinData.spins.some((x) =>
          x.mobile === found.customer.mobile);
        // Prize sirf server par banta hai (crypto random + weights).
        const prizeIndex = pickSpinPrizeIndex();
        const prize = SPIN_PRIZES[prizeIndex];
        let coupon = null;
        if (prize.type !== "try") {
          const taken = new Set(spinData.coupons.map((c) => c.code));
          let code = "RJSPIN-" + randomRefChars(6);
          while (taken.has(code)) code = "RJSPIN-" + randomRefChars(6);
          coupon = {
            code,
            mobile: found.customer.mobile,
            name: found.customer.name || "",
            prizeIndex, prizeId: prize.id, label: prize.label,
            type: prize.type, percent: prize.percent,
            amount: prize.amount, minOrder: prize.minOrder,
            cap: prize.cap,
            issuedAt: nowIso,
            expiresAt: new Date(nowMs + SPIN_COUPON_TTL_MS).toISOString(),
            status: "pending", usedAt: null, usedOrderId: null,
          };
          spinData.coupons.push(coupon);
        }
        spinData.spins.push({
          id: randomHex(6),
          mobile: found.customer.mobile,
          name: found.customer.name || "",
          date: today, prizeIndex, prizeId: prize.id,
          label: prize.label,
          kind: useExtra ? "extra" : "daily",
          couponCode: coupon ? coupon.code : null,
          at: nowIso,
        });
        if (useExtra) {
          spinData.extraBalances[found.customer.mobile] = extraBalance - 1;
          if (spinData.extraBalances[found.customer.mobile] <= 0) {
            delete spinData.extraBalances[found.customer.mobile];
          }
        }
        /* Spin referral reward: naya dost link se account banakar apna
           PEHLA spin kare tabhi referrer ko 1 extra spin. Ek dost se
           zindagi me sirf 1 baar, self-refer par kabhi nahi, aur ek
           din me adhiktam 3 extra spin earn ho sakte hain. */
        const referrerMobile = normalizeMobile(
          found.customer.referredByMobile);
        if (firstEverSpin && referrerMobile &&
            referrerMobile !== found.customer.mobile &&
            !spinData.rewardedFriends[found.customer.mobile]) {
          spinData.rewardedFriends[found.customer.mobile] = referrerMobile;
          const earnedToday = spinData.extraEarned.filter((x) =>
            x.referrerMobile === referrerMobile &&
            x.date === today).length;
          if (earnedToday < 3) {
            spinData.extraBalances[referrerMobile] =
              Math.max(0, Math.round(Number(
                spinData.extraBalances[referrerMobile]) || 0)) + 1;
            spinData.extraEarned.push({
              id: randomHex(6),
              referrerMobile,
              friendMobile: found.customer.mobile,
              friendName: found.customer.name || "",
              date: today, at: nowIso,
            });
          }
        }
        await writeSpin(spinData);
        const extraLeft = Math.max(0, Math.round(Number(
          spinData.extraBalances[found.customer.mobile]) || 0));
        return json(200, { ok: true, date: today, prizeIndex,
          label: prize.label, type: prize.type,
          usedExtra: useExtra,
          spinsToday: todaySpins.length + 1,
          extraSpins: extraLeft,
          canSpinAgain: extraLeft > 0,
          coupon: coupon ? publicSpinCoupon(coupon, nowMs) : null });
      }

      if (((route === "referral" && subRoute === "coupon") ||
           (route === "spin" && subRoute === "coupon")) &&
          subRoute2 === "validate" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const found = await customerFromRequest(req, body);
        if (!found) return json(401, { error: "login_required" });
        const couponCode = cleanCouponCode(body.couponCode);
        const spinCouponCode = cleanSpinCouponCode(body.couponCode);
        if (!couponCode && !spinCouponCode) {
          return json(400, { error: "coupon_invalid" });
        }
        // Amount server par dobara gino: items + paymentType aaye to
        // inventory se, warna client ke amount par sirf eligibility.
        let amount = cleanMoney(body.amount);
        const paymentType = body.paymentType === "cod" ? "cod" : "prepaid";
        if (Array.isArray(body.items) && body.items.length) {
          const invData = await getStoreFn().get(PRODUCTS_KEY, { type: "json" });
          const inventory = invData && Array.isArray(invData.products)
            ? invData.products : null;
          if (inventory) {
            const byId = new Map(inventory.map((x) => [String(x.id), x]));
            let subtotal = 0;
            const byPct = {};
            for (const raw of body.items) {
              const prod = raw && byId.get(String(raw.id));
              const qty = Math.round(Number(raw && raw.qty));
              if (!prod || !Number.isFinite(qty) || qty < 1 || qty > 999) {
                return json(400, { error: "invalid_order" });
              }
              const price = cleanMoney(prod.price);
              subtotal += price * qty;
              // Orders wala hi hisaab: Prepaid par sab par 30% OFF.
              const offer = 30;
              if (paymentType === "prepaid" && offer) {
                byPct[offer] = (byPct[offer] || 0) + price * qty;
              }
            }
            const discount = Object.keys(byPct).reduce((sum, pct) =>
              sum + Math.round(byPct[pct] * Number(pct) / 100), 0);
            amount = subtotal - discount;
            // Visitor referral 2% bhi lagega to coupon uske baad wale
            // amount par gina jayega.
            const refCode = cleanRefCode(body.referralCode);
            if (refCode) {
              const refData0 = await readReferrals();
              const referrer = referrerByCode(refData0, refCode);
              if (referrer && referrer.mobile !== found.customer.mobile &&
                  !refData0.usedVisitors[found.customer.mobile]) {
                amount -= Math.round(amount * REFERRAL_VISITOR_PCT / 100);
              }
            }
          }
        }
        if (spinCouponCode) {
          const spinData = await readSpin();
          const chk = checkSpinCoupon(spinData, spinCouponCode,
            found.customer.mobile, amount, paymentType, nowFn());
          if (chk.error) return json(400, { error: chk.error,
            minOrder: chk.minOrder || 0, amount });
          return json(200, { ok: true, code: spinCouponCode, kind: "spin",
            label: chk.coupon.label || "", type: chk.coupon.type || "",
            percent: cleanMoney(chk.coupon.percent),
            couponAmount: cleanMoney(chk.coupon.amount),
            minOrder: cleanMoney(chk.coupon.minOrder),
            cap: cleanMoney(chk.coupon.cap),
            discount: chk.discount, freeDelivery: !!chk.freeDelivery,
            amount, expiresAt: chk.coupon.expiresAt });
        }
        const refData = await readReferrals();
        const chk = checkCoupon(refData, couponCode, found.customer.mobile,
          amount, nowFn());
        if (chk.error) return json(400, { error: chk.error,
          minOrder: REFERRAL_COUPON_MIN, amount });
        return json(200, { ok: true, code: couponCode, kind: "referral",
          label: "Referral 5% OFF", type: "percent",
          percent: REFERRAL_COUPON_PCT, discount: chk.discount,
          freeDelivery: false, amount,
          expiresAt: chk.coupon.expiresAt });
      }

      if (route === "admin" && subRoute === "referrals" && req.method === "GET") {
        // Sirf Owner. Staff ko saaf 403 (koi data nahi).
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const refData = await readReferrals();
        const nowMs = nowFn();
        const couponByCode = new Map(refData.coupons.map((c) => [c.code, c]));
        const rows = refData.clicks.slice()
          .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
          .map((c) => {
            const coupon = c.couponCode ? couponByCode.get(c.couponCode) : null;
            return {
              id: c.id, code: c.code,
              referrerName: c.referrerName || "",
              referrerMobile: c.referrerMobile,
              visitorName: c.visitorName || "",
              visitorMobile: c.visitorMobile || "",
              productId: c.productId || "",
              productName: c.productName || "",
              clickAt: c.at || null,
              convertedOrderId: c.convertedOrderId || null,
              orderAmount: c.orderAmount,
              orderAt: c.orderAt || null,
              couponCode: c.couponCode || "",
              couponStatus: coupon ? couponStatus(coupon, nowMs) : "",
              couponExpiresAt: coupon ? coupon.expiresAt : null,
            };
          });
        const coupons = refData.coupons.map((c) => ({
          ...publicCoupon(c, nowMs),
          referrerName: c.referrerName || "",
          referrerMobile: c.referrerMobile,
          fromVisitorMobile: c.fromVisitorMobile || "",
          fromOrderId: c.fromOrderId || "",
          usedOrderId: c.usedOrderId || null,
        }));
        return json(200, {
          summary: {
            clicks: refData.clicks.length,
            visitors: new Set(refData.clicks.map((c) => c.deviceId)).size,
            convertedOrders: refData.clicks.filter((c) => c.convertedOrderId).length,
            couponsIssued: refData.coupons.length,
            couponsUsed: coupons.filter((c) => c.status === "used").length,
            couponsPending: coupons.filter((c) => c.status === "pending").length,
            couponsExpired: coupons.filter((c) => c.status === "expired").length,
          },
          rows, coupons,
        });
      }

      if (route === "admin" && subRoute === "spin" && req.method === "GET") {
        // Sirf Owner. Staff ko saaf 403 (koi data nahi).
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        const spinData = await readSpin();
        const nowMs = nowFn();
        const today = kolkataDateKey(nowMs);
        const couponByCode = new Map(spinData.coupons.map((c) => [c.code, c]));
        const rows = spinData.spins.slice()
          .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
          .slice(0, 500)
          .map((x) => {
            const coupon = x.couponCode
              ? couponByCode.get(x.couponCode) : null;
            return {
              id: x.id || "", name: x.name || "", mobile: x.mobile,
              date: x.date, at: x.at || null,
              prizeIndex: x.prizeIndex, label: x.label || "",
              kind: x.kind || "daily",
              couponCode: x.couponCode || "",
              couponStatus: coupon ? couponStatus(coupon, nowMs) : "",
              couponExpiresAt: coupon ? coupon.expiresAt : null,
              couponUsedAt: coupon ? (coupon.usedAt || null) : null,
              couponUsedOrderId: coupon ? (coupon.usedOrderId || null) : null,
            };
          });
        const coupons = spinData.coupons.map((c) => ({
          ...publicSpinCoupon(c, nowMs),
          name: c.name || "", mobile: c.mobile,
          usedOrderId: c.usedOrderId || null,
        }));
        const extraByMobile = {};
        for (const x of spinData.extraEarned) {
          if (!extraByMobile[x.referrerMobile]) {
            extraByMobile[x.referrerMobile] = { mobile: x.referrerMobile,
              earnedTotal: 0, earnedToday: 0, balance: 0 };
          }
          extraByMobile[x.referrerMobile].earnedTotal++;
          if (x.date === today) extraByMobile[x.referrerMobile].earnedToday++;
        }
        for (const [mobile, n] of Object.entries(spinData.extraBalances)) {
          if (!extraByMobile[mobile]) {
            extraByMobile[mobile] = { mobile, earnedTotal: 0,
              earnedToday: 0, balance: 0 };
          }
          extraByMobile[mobile].balance = n;
        }
        const nameByMobile = {};
        for (const x of spinData.spins) {
          if (x.name) nameByMobile[x.mobile] = x.name;
        }
        const extraBalances = Object.values(extraByMobile)
          .map((x) => ({ ...x, name: nameByMobile[x.mobile] || "" }))
          .sort((a, b) => b.balance - a.balance ||
            b.earnedTotal - a.earnedTotal);
        const extraEarned = spinData.extraEarned.slice()
          .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
          .slice(0, 500)
          .map((x) => ({ id: x.id || "",
            referrerMobile: x.referrerMobile,
            referrerName: nameByMobile[x.referrerMobile] || "",
            friendMobile: x.friendMobile,
            friendName: x.friendName || "",
            date: x.date, at: x.at || null }));
        return json(200, {
          summary: {
            totalSpins: spinData.spins.length,
            todaySpins: spinData.spins.filter((x) => x.date === today).length,
            couponsIssued: spinData.coupons.length,
            couponsUsed: coupons.filter((c) => c.status === "used").length,
            couponsPending: coupons.filter((c) => c.status === "pending").length,
            couponsExpired: coupons.filter((c) => c.status === "expired").length,
            extraEarnedTotal: spinData.extraEarned.length,
            extraEarnedToday: spinData.extraEarned.filter(
              (x) => x.date === today).length,
            extraBalanceTotal: Object.values(spinData.extraBalances)
              .reduce((sum, n) => sum + n, 0),
          },
          rows, coupons, extraBalances, extraEarned,
        });
      }

      /* ---------- Admin: customers & orders ---------- */
      if (route === "admin" && subRoute === "customers" && req.method === "GET") {
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const customers = await readList(CUSTOMERS_KEY, "customers");
        const allOrders = await readList(ORDERS_KEY, "orders");
        const withPrime = customers.map((c) => {
          const info = primeInfo(primeOrderCount(allOrders, c.mobile));
          return { ...publicProfile(c), orderCount: info.orderCount,
            prime: info.prime, ordersLeft: info.ordersLeft };
        });
        return json(200, { customers: withPrime,
          summary: { totalCustomers: withPrime.length,
            primeCustomers: withPrime.filter((c) => c.prime).length,
            primeTarget: PRIME_ORDER_TARGET, primePct: PRIME_PCT } });
      }

      if (route === "admin" && subRoute === "orders" && req.method === "GET") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const orders = await readList(ORDERS_KEY, "orders");
        const sorted = orders.slice().sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        return json(200, { orders: sorted });
      }

      /* ---------- Shiprocket (sirf Owner; staff 403) ---------- */
      if (route === "admin" && subRoute === "shiprocket" &&
          subRoute2 === "settings" && req.method === "GET") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        const st = await readShiprocketSettings();
        return json(200, { ok: true, settings: publicShiprocketSettings(st) });
      }
      if (route === "admin" && subRoute === "shiprocket" &&
          subRoute2 === "settings" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const existing = await readShiprocketSettings();
        const result = validateShiprocketSettings(body, existing);
        if (result.error) return json(400, result);
        const settings = { ...result.settings,
          updatedAt: new Date(nowFn()).toISOString() };
        await getStoreFn().setJSON(SHIPROCKET_SETTINGS_KEY, settings);
        if (!existing || existing.email !== settings.email ||
            existing.password !== settings.password) {
          try { await getStoreFn().setJSON(SHIPROCKET_TOKEN_KEY, {}); } catch (e) {}
        }
        await addActivity(auth, "shiprocket_settings", "",
          "🚀 Shiprocket settings save ki gayi (password nahi dikhaya gaya)");
        return json(200, { ok: true, settings: publicShiprocketSettings(settings) });
      }
      if (route === "admin" && subRoute === "shiprocket" &&
          subRoute2 === "test" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) { body = {}; }
        const existing = await readShiprocketSettings();
        // Form me bhari jaankari ho to usi se test; password khaali ho
        // to saved password se. Test me koi order nahi banta.
        const hasForm = body && (body.email || body.pickupLocation);
        const result = hasForm
          ? validateShiprocketSettings(body, existing)
          : (existing && existing.email && existing.password
              ? { settings: existing }
              : { error: "shiprocket_not_configured",
                  message: "Pehle Shiprocket settings bharkar save kijiye।" });
        if (result.error) return json(400, result);
        try {
          await shiprocketLogin(result.settings, true);
        } catch (e) {
          return json(e.status || 502, { ok: false,
            error: e.code || "shiprocket_login", message: e.message });
        }
        return json(200, { ok: true,
          message: "✅ Shiprocket connection sahi hai। API email/password chal raha hai।" });
      }
      if (route === "admin" && subRoute === "shiprocket" &&
          subRoute2 === "send" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const settings = await readShiprocketSettings();
        if (!settings || !settings.email || !settings.password ||
            !settings.pickupLocation || !settings.pickupPincode) {
          return json(400, { error: "shiprocket_not_configured",
            message: "Pehle 🚀 Shiprocket tab me API email, API password, pickup location nickname aur pickup PIN code bharkar save kijiye।" });
        }
        const orders = await readList(ORDERS_KEY, "orders");
        const order = orders.find((o) => String(o.id) === String(body.orderId || ""));
        if (!order) return json(404, { error: "not_found",
          message: "Ye order nahi mila। Orders refresh karke phir try kijiye।" });
        const missing = shiprocketMissing(order);
        if (missing.length) {
          return json(400, { error: "address_incomplete", missing,
            message: "Is order me ye jaankari baki hai: " + missing.join(", ") +
              "। Customer se ye lekar order ka address pura kijiye, tab Shiprocket bheja jayega।" });
        }
        try {
          const out = await shiprocketSendOrder(order, settings, body);
          await addActivity(auth, "shiprocket_send", order.id,
            "🚀 Order " + order.id + " Shiprocket bheja gaya" +
            (out.shiprocket.awb ? " — AWB " + out.shiprocket.awb : ""));
          return json(200, { ok: true, alreadySent: !!out.alreadySent,
            shiprocket: out.shiprocket,
            message: out.alreadySent
              ? "Ye order pehle hi Shiprocket bheja ja chuka hai।"
              : "✅ Order Shiprocket bhej diya gaya — courier book, pickup schedule ho gaya।" });
        } catch (e) {
          return json(e.status || 502, { ok: false,
            error: e.code || "shiprocket_error", message: e.message,
            shiprocket: order.shiprocket || null });
        }
      }
      if (route === "admin" && subRoute === "shiprocket" &&
          subRoute2 === "track" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const settings = await readShiprocketSettings();
        if (!settings || !settings.email || !settings.password) {
          return json(400, { error: "shiprocket_not_configured",
            message: "Pehle 🚀 Shiprocket tab me settings save kijiye।" });
        }
        const orders = await readList(ORDERS_KEY, "orders");
        const order = orders.find((o) => String(o.id) === String(body.orderId || ""));
        if (!order) return json(404, { error: "not_found",
          message: "Ye order nahi mila।" });
        try {
          const sr = await shiprocketTrackOrder(order, settings);
          return json(200, { ok: true, shiprocket: sr,
            message: "Tracking update ho gaya: " + (sr.trackingStatus || "sthiti mili") });
        } catch (e) {
          return json(e.status || 502, { ok: false,
            error: e.code || "shiprocket_error", message: e.message,
            shiprocket: order.shiprocket || null });
        }
      }



      /* ---------- Repair Job Cards ---------- */
      if (route === "repair" && subRoute === "track" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* generic not-found below */ }
        const jobId = cleanRepairStr(body.jobId, 40).toUpperCase();
        const mobile = normalizeMobile(body.mobile);
        const repairs = await readList(REPAIRS_KEY, "repairs");
        const job = (jobId && mobile)
          ? repairs.find((r) => String(r.id || "").toUpperCase() === jobId &&
              normalizeMobile(r.mobile) === mobile)
          : null;
        if (!job) {
          await sleep(300); // slow down guessing Job ID + mobile pairs
          return json(404, { error: "not_found" });
        }
        return json(200, { ok: true, job: publicRepair(job) });
      }


      /* ---------- Repair Request (customer website form) ---------- */
      if (route === "repair" && subRoute === "request" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const result = validateRepairRequestInput(body);
        if (result.error) {
          if (result.error === "invalid_mobile") await sleep(300);
          return json(400, { error: result.error });
        }
        let requests = await readList(REPAIR_REQUESTS_KEY, "requests");
        const nowMs = nowFn();
        const recent = requests.filter((r) =>
          normalizeMobile(r.mobile) === result.fields.mobile &&
          nowMs - (Date.parse(r.createdAt || "") || 0) < 24 * 60 * 60 * 1000).length;
        if (recent >= MAX_REPAIR_REQUESTS_PER_MOBILE_DAY) {
          return json(429, { error: "too_many_requests" });
        }
        if (requests.length >= MAX_REPAIR_REQUESTS) {
          // Purani complete/closed/converted requests hata kar jagah banao.
          requests = requests.filter((r) =>
            !["completed", "closed", "converted"].includes(r.status || "new"));
        }
        if (requests.length >= MAX_REPAIR_REQUESTS) {
          return json(400, { error: "too_many_repair_requests" });
        }
        const nowIso = new Date(nowMs).toISOString();
        const request = {
          id: makeRepairRequestId(requests, nowMs),
          ...result.fields,
          status: "new",
          source: "website",
          convertedJobId: "",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        requests.unshift(request);
        await writeList(REPAIR_REQUESTS_KEY, "requests",
          requests.slice(0, MAX_REPAIR_REQUESTS));
        await addActivity({ actor: "Customer", role: "customer" },
          "repair_request", request.id,
          "🔔 नयी Repair Request — " + request.id + " (" + request.device +
          ", " + request.problemLabel + ")");
        await sendOwnerPush("🔔 नयी Repair Request",
          request.customerName + " — " + request.device + " · " +
          request.problemLabel,
          "/admin/?tab=repairrequests", "repair-request-" + request.id);
        return json(201, { ok: true, request: publicRepairRequest(request) });
      }

      if (route === "admin" && subRoute === "repair-requests" && !subRoute2 && req.method === "GET") {
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const requests = await readList(REPAIR_REQUESTS_KEY, "requests");
        const sorted = requests.slice().sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        const summary = repairRequestSummary(sorted);
        if (url.searchParams.get("summary") === "1") {
          return json(200, { ok: true, summary });
        }
        return json(200, { ok: true, summary,
          requests: sorted.map(publicRepairRequest) });
      }

      if (route === "admin" && subRoute === "repair-requests" && subRoute2 === "detail" && req.method === "POST") {
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const requests = await readList(REPAIR_REQUESTS_KEY, "requests");
        const request = requests.find((r) => String(r.id || "").toUpperCase() === id);
        if (!request) return json(404, { error: "not_found" });
        return json(200, { ok: true, request: {
          ...publicRepairRequest(request),
          photos: Array.isArray(request.photos) ? request.photos : [],
        } });
      }

      if (route === "admin" && subRoute === "repair-requests" && subRoute2 === "update" && req.method === "POST") {
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const status = cleanRepairStr(body.status, 20);
        if (!REPAIR_REQUEST_STATUSES.includes(status)) {
          return json(400, { error: "invalid_status" });
        }
        const requests = await readList(REPAIR_REQUESTS_KEY, "requests");
        const idx = requests.findIndex((r) => String(r.id || "").toUpperCase() === id);
        if (idx === -1) return json(404, { error: "not_found" });
        requests[idx] = { ...requests[idx], status,
          convertedJobId: cleanRepairStr(body.convertedJobId ||
            requests[idx].convertedJobId || "", 40).toUpperCase(),
          updatedAt: new Date(nowFn()).toISOString() };
        await writeList(REPAIR_REQUESTS_KEY, "requests", requests);
        await addActivity(auth, "repair_request_update", id,
          "Repair Request " + id + " ka status बदला — " + status);
        return json(200, { ok: true,
          request: publicRepairRequest(requests[idx]),
          summary: repairRequestSummary(requests) });
      }

      if (route === "admin" && subRoute === "repair-requests" && subRoute2 === "delete" && req.method === "POST") {
        if (await isStaffRequest(req)) return json(403, { error: "forbidden" });
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const requests = await readList(REPAIR_REQUESTS_KEY, "requests");
        const kept = requests.filter((r) => String(r.id || "").toUpperCase() !== id);
        if (kept.length === requests.length) return json(404, { error: "not_found" });
        await writeList(REPAIR_REQUESTS_KEY, "requests", kept);
        await addActivity(auth, "repair_request_delete", id,
          "Repair Request delete किया — " + id);
        return json(200, { ok: true, summary: repairRequestSummary(kept) });
      }

      if (route === "admin" && subRoute === "repairs" && !subRoute2 && req.method === "GET") {
        const auth = await requireAdmin(req); // list sirf owner
        if (auth.error) return auth.error;
        const repairs = await readList(REPAIRS_KEY, "repairs");
        const sorted = repairs.slice().sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        return json(200, { repairs: sorted.map(adminRepair) });
      }

      // Naya job card banana — owner (admin route) aur staff (entry route)
      // dono yahi logic use karte hain. Sensitive bundle encrypted aana
      // zaroori hai, warna entry nahi hogi (plaintext kabhi nahi).
      async function createRepair(auth, body) {
        const result = validateRepairInput(body);
        if (result.error) return json(400, { error: result.error });
        const sensitive = cleanSensitive(body.sensitive);
        if (sensitive.error) return json(400, { error: sensitive.error });
        if (!sensitive.value) return json(400, { error: "sensitive_required" });
        const repairs = await readList(REPAIRS_KEY, "repairs");
        if (repairs.length >= MAX_REPAIRS) {
          return json(400, { error: "too_many_repairs" });
        }
        const nowIso = new Date(nowFn()).toISOString();
        const job = {
          id: makeRepairId(repairs, nowFn()),
          ...result.fields,
          sensitive: sensitive.value,
          entryBy: auth.actor || "",
          entryRole: auth.role || "owner",
          createdAt: nowIso,
          updatedAt: nowIso,
          deliveredAt: result.fields.status === "delivered" ? nowIso : null,
        };
        repairs.unshift(job);
        await writeList(REPAIRS_KEY, "repairs", repairs.slice(0, MAX_REPAIRS));
        await addActivity(auth, "repair_create", job.id,
          "नया repair job card बनाया — " + job.id + " (" + job.device + ")");
        if (auth.role === "staff") {
          await sendOwnerPush("🔧 Staff ने repair entry की",
            (auth.actor || "Staff") + " — " + job.device + " · Job " + job.id,
            "/admin/?tab=repairs", "staff-repair-" + job.id);
        }
        return job;
      }

      if (route === "admin" && subRoute === "repairs" && !subRoute2 && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const job = await createRepair(auth, body);
        if (job instanceof Response) return job;
        return json(201, { ok: true, job: adminRepair(job) });
      }

      // Staff entry: sirf submit. Jawab me sirf receipt wali jaankari —
      // staff apni entry bhi wapas nahi padh sakta.
      if (route === "staff" && subRoute === "repairs" && req.method === "POST") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const job = await createRepair(auth, body);
        if (job instanceof Response) return job;
        return json(201, { ok: true, job: receiptRepair(job) });
      }

      // Owner detail: encrypted sensitive bundle ke saath ek job card.
      // Decrypt sirf owner ke browser me hota hai.
      if (route === "admin" && subRoute === "repairs" && subRoute2 === "detail" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const repairs = await readList(REPAIRS_KEY, "repairs");
        const job = repairs.find((r) => String(r.id || "").toUpperCase() === id);
        if (!job) return json(404, { error: "not_found" });
        return json(200, { ok: true, job: {
          ...adminRepair(job),
          sensitive: job.sensitive || null,
        } });
      }

      if (route === "admin" && subRoute === "repairs" && subRoute2 === "update" && req.method === "POST") {
        const auth = await requireAdmin(req); // edit/status sirf owner
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const repairs = await readList(REPAIRS_KEY, "repairs");
        const idx = repairs.findIndex((r) => String(r.id || "").toUpperCase() === id);
        if (idx === -1) return json(404, { error: "not_found" });
        const existing = repairs[idx];
        const result = validateRepairInput({ ...existing, ...body });
        if (result.error) return json(400, { error: result.error });
        // Sensitive bundle: owner browser decrypt -> badal -> dobara encrypt
        // karke bheje to replace hota hai (delivered par lock hata kar).
        // Na bheje to purana ciphertext waisa hi rehta hai.
        let sensitive = existing.sensitive || null;
        if (body.sensitive !== undefined) {
          const cleaned = cleanSensitive(body.sensitive);
          if (cleaned.error) return json(400, { error: cleaned.error });
          if (!cleaned.value) return json(400, { error: "sensitive_required" });
          sensitive = cleaned.value;
        }
        const nowIso = new Date(nowFn()).toISOString();
        const job = {
          ...stripSensitive(existing),
          ...result.fields,
          id: existing.id,
          sensitive,
          entryBy: existing.entryBy || "",
          entryRole: existing.entryRole || "",
          createdAt: existing.createdAt || nowIso,
          updatedAt: nowIso,
          deliveredAt: result.fields.status === "delivered"
            ? (existing.deliveredAt || nowIso) : null,
        };
        repairs[idx] = job;
        await writeList(REPAIRS_KEY, "repairs", repairs.slice(0, MAX_REPAIRS));
        await addActivity(auth,
          existing.status !== job.status ? "repair_status" : "repair_update",
          job.id,
          existing.status !== job.status
            ? "Repair status बदला — " + job.id + " (" + job.device + "): " +
              existing.status + " → " + job.status
            : "Repair job card update किया — " + job.id + " (" + job.device + ")");
        return json(200, { ok: true, job: adminRepair(job) });
      }

      if (route === "admin" && subRoute === "repairs" && subRoute2 === "delete" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const repairs = await readList(REPAIRS_KEY, "repairs");
        const kept = repairs.filter((r) => String(r.id || "").toUpperCase() !== id);
        if (kept.length === repairs.length) return json(404, { error: "not_found" });
        await writeList(REPAIRS_KEY, "repairs", kept);
        await addActivity(auth,
          "repair_delete", id, "Repair job card delete किया — " + id);
        return json(200, { ok: true });
      }

      /* ---------- Owner Data Lock keys ---------- */
      // Staff/owner entry ke samay sensitive bundle encrypt karne ke liye
      // sirf public key milti hai. Private key staff ko kabhi nahi milti.
      if (route === "owner-public-key" && req.method === "GET") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        const keys = await readOwnerKeys();
        if (!keys) return json(200, { exists: false, publicKeyJwk: null });
        return json(200, { exists: true, publicKeyJwk: keys.publicKeyJwk });
      }

      if (route === "admin" && subRoute === "owner-keys" && !subRoute2 && req.method === "GET") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const keys = await readOwnerKeys();
        if (!keys) return json(200, { exists: false });
        return json(200, { exists: true, keys });
      }

      // Data Lock setup sirf ek baar. Dobara setup karne se purana encrypted
      // data khulna band ho jayega, isliye server overwrite nahi karne deta.
      if (route === "admin" && subRoute === "owner-keys" && !subRoute2 && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const existing = await readOwnerKeys();
        if (existing) return json(409, { error: "owner_keys_exists" });
        const jwk = body.publicKeyJwk;
        const b64Field = (v, max) => typeof v === "string" && v.length > 0 &&
          v.length <= max && B64_RE.test(v);
        if (!jwk || typeof jwk !== "object" || jwk.kty !== "RSA" ||
            typeof jwk.n !== "string" || jwk.n.length < 100 || jwk.n.length > 2000 ||
            typeof jwk.e !== "string" || jwk.e.length > 20 ||
            !b64Field(body.wrappedPrivateKey, 20000) ||
            !b64Field(body.salt, 200) || !b64Field(body.iv, 200) ||
            !b64Field(body.recoveryWrappedPrivateKey, 20000) ||
            !b64Field(body.recoverySalt, 200) || !b64Field(body.recoveryIv, 200)) {
          return json(400, { error: "invalid_owner_keys" });
        }
        const keys = {
          publicKeyJwk: { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RSA-OAEP-256", ext: true },
          wrappedPrivateKey: body.wrappedPrivateKey,
          salt: body.salt, iv: body.iv,
          recoveryWrappedPrivateKey: body.recoveryWrappedPrivateKey,
          recoverySalt: body.recoverySalt, recoveryIv: body.recoveryIv,
          iterations: Math.min(1000000, Math.max(10000,
            Math.round(Number(body.iterations) || 150000))),
          createdAt: new Date(nowFn()).toISOString(),
        };
        const store = getStoreFn();
        await store.setJSON(OWNER_KEYS_KEY, keys);
        await addActivity(auth, "owner_keys_setup", "",
          "Owner Data Lock setup किया — ID/lock data अब सिर्फ़ owner password से खुलेगा");
        return json(201, { ok: true, exists: true });
      }

      // Private key ko naye admin password se dobara band karke rakho
      // (public key wahi rehti hai, purana encrypted data khulta rehta
      // hai). Recovery Key badalni ho (rotate) to recovery wale teen
      // field bhi bheje ja sakte hain — purani recovery key usi pal
      // bekaar ho jati hai. Dono me se kam se kam ek set zaroori hai.
      if (route === "admin" && subRoute === "owner-keys" && subRoute2 === "update" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const existing = await readOwnerKeys();
        if (!existing) return json(409, { error: "owner_keys_not_setup" });
        const b64Field = (v, max) => typeof v === "string" && v.length > 0 &&
          v.length <= max && B64_RE.test(v);
        const hasPasswordWrap = body.wrappedPrivateKey !== undefined ||
          body.salt !== undefined || body.iv !== undefined;
        const hasRecoveryWrap = body.recoveryWrappedPrivateKey !== undefined ||
          body.recoverySalt !== undefined || body.recoveryIv !== undefined;
        if ((!hasPasswordWrap && !hasRecoveryWrap) ||
            (hasPasswordWrap && (!b64Field(body.wrappedPrivateKey, 20000) ||
              !b64Field(body.salt, 200) || !b64Field(body.iv, 200))) ||
            (hasRecoveryWrap && (!b64Field(body.recoveryWrappedPrivateKey, 20000) ||
              !b64Field(body.recoverySalt, 200) ||
              !b64Field(body.recoveryIv, 200)))) {
          return json(400, { error: "invalid_owner_keys" });
        }
        const keys = {
          ...existing,
          iterations: Math.min(1000000, Math.max(10000,
            Math.round(Number(body.iterations) || existing.iterations || 150000))),
          updatedAt: new Date(nowFn()).toISOString(),
        };
        if (hasPasswordWrap) {
          keys.wrappedPrivateKey = body.wrappedPrivateKey;
          keys.salt = body.salt;
          keys.iv = body.iv;
        }
        if (hasRecoveryWrap) {
          keys.recoveryWrappedPrivateKey = body.recoveryWrappedPrivateKey;
          keys.recoverySalt = body.recoverySalt;
          keys.recoveryIv = body.recoveryIv;
        }
        const store = getStoreFn();
        await store.setJSON(OWNER_KEYS_KEY, keys);
        if (hasRecoveryWrap) {
          await addActivity(auth, "recovery_key_rotated", "",
            "Owner ne Recovery Key badli — purani Recovery Key ab kaam nahi karegi");
        }
        return json(200, { ok: true, exists: true });
      }

      /* ---------- Owner password bhool gaye (Recovery Key se reset) ----------
         Sirf Owner/Admin ke liye hai, staff login ke liye nahi. Recovery
         key server par kabhi plaintext nahi aati: server ek random nonce
         ko owner ki public key se encrypt karke bhejta hai, browser
         recovery key se private key kholkar nonce decrypt karke wapas
         bhejta hai. Nonce sahi mile tabhi naya password banta hai.
         Challenge 10 minute ka, ek baar ka, zyada se zyada 5 koshish. */
      if (route === "admin" && subRoute === "forgot" && subRoute2 === "challenge" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const email = String(body.email || "").trim().toLowerCase();
        const config = await getAdminConfig();
        const keys = await readOwnerKeys();
        const usable = config.mode === "stored" &&
          (await safeEqual(email, config.email)) && !!keys &&
          keys.publicKeyJwk && typeof keys.publicKeyJwk.n === "string" &&
          typeof keys.recoveryWrappedPrivateKey === "string" &&
          typeof keys.recoverySalt === "string" &&
          typeof keys.recoveryIv === "string";
        await sleep(300); // guessing slow karo
        if (!usable) {
          // Generic dummy response — email galat hai ya Data Lock setup
          // nahi hai, bahar se pata na chale. Ye challenge kabhi reset
          // nahi hoga (server par store hi nahi hota).
          return json(200, {
            ok: true,
            challengeId: randomHex(16),
            encryptedNonce: bytesToB64(crypto.getRandomValues(new Uint8Array(256))),
            recoveryWrappedPrivateKey:
              bytesToB64(crypto.getRandomValues(new Uint8Array(1216))),
            recoverySalt: bytesToB64(crypto.getRandomValues(new Uint8Array(16))),
            recoveryIv: bytesToB64(crypto.getRandomValues(new Uint8Array(12))),
            iterations: 150000,
          });
        }
        const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
        const nonceB64 = bytesToB64(nonceBytes);
        let encryptedNonce;
        try {
          const publicKey = await crypto.subtle.importKey("jwk",
            { kty: "RSA", n: keys.publicKeyJwk.n, e: keys.publicKeyJwk.e },
            { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
          encryptedNonce = bytesToB64(await crypto.subtle.encrypt(
            { name: "RSA-OAEP" }, publicKey, nonceBytes));
        } catch (e) {
          return json(500, { error: "server_error" });
        }
        const challengeId = randomHex(16);
        const store = getStoreFn();
        await store.setJSON(FORGOT_CHALLENGE_KEY, {
          id: challengeId,
          nonceHash: await sha256Hex(nonceB64),
          email: config.email,
          attempts: 0,
          expiresAt: nowFn() + FORGOT_CHALLENGE_TTL_MS,
          createdAt: new Date(nowFn()).toISOString(),
        });
        return json(200, {
          ok: true,
          challengeId,
          encryptedNonce,
          recoveryWrappedPrivateKey: keys.recoveryWrappedPrivateKey,
          recoverySalt: keys.recoverySalt,
          recoveryIv: keys.recoveryIv,
          iterations: keys.iterations || 150000,
        });
      }

      if (route === "admin" && subRoute === "forgot" && subRoute2 === "reset" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const challengeId = String(body.challengeId || "");
        const nonce = String(body.nonce || "");
        const newPassword = String(body.newPassword || "");
        if (newPassword.length < MIN_PASSWORD_LENGTH ||
            newPassword.length > MAX_PASSWORD_LENGTH) {
          return json(400, { error: "invalid_password" });
        }
        const store = getStoreFn();
        const clearChallenge = async () => {
          try {
            await store.setJSON(FORGOT_CHALLENGE_KEY,
              { cleared: true, at: new Date(nowFn()).toISOString() });
          } catch (e) { /* ignore */ }
        };
        const challenge = await store.get(FORGOT_CHALLENGE_KEY, { type: "json" });
        const config = await getAdminConfig();
        const validShape = !!challenge && typeof challenge === "object" &&
          typeof challenge.id === "string" && challenge.id &&
          typeof challenge.nonceHash === "string" &&
          typeof challenge.expiresAt === "number";
        if (!validShape || config.mode !== "stored" ||
            !(await safeEqual(challengeId, challenge.id)) ||
            challenge.expiresAt <= nowFn() ||
            (Number(challenge.attempts) || 0) >= FORGOT_MAX_ATTEMPTS) {
          if (validShape && (challenge.expiresAt <= nowFn() ||
              (Number(challenge.attempts) || 0) >= FORGOT_MAX_ATTEMPTS)) {
            await clearChallenge();
          }
          await sleep(500);
          return json(401, { error: "invalid_challenge" });
        }
        const attempts = (Number(challenge.attempts) || 0) + 1;
        const nonceOk = nonce.length > 0 && nonce.length <= 200 &&
          (await safeEqual(await sha256Hex(nonce), challenge.nonceHash));
        if (!nonceOk) {
          if (attempts >= FORGOT_MAX_ATTEMPTS) {
            await clearChallenge();
          } else {
            await store.setJSON(FORGOT_CHALLENGE_KEY,
              { ...challenge, attempts });
          }
          await sleep(500);
          return json(401, { error: "invalid_challenge" });
        }
        // Nonce sahi — challenge ek hi baar chalega, turant band karo.
        await clearChallenge();
        const salt = randomHex(16);
        const hash = await hashPassword(newPassword, salt);
        await store.setJSON(ADMIN_KEY, {
          email: config.email, salt, hash, iterations: PBKDF2_ITERATIONS,
        });
        await addActivity({ role: "owner", actor: "Owner (RJ)" },
          "owner_password_reset", "",
          "Owner password Recovery Key se reset hua");
        return json(200, {
          ok: true,
          token: await makeToken(config.email, storedTokenSecret(hash)),
          role: "owner", name: "Owner (RJ)",
        });
      }


      /* ---------- Staff login (owner password staff ko nahi dena) ---------- */
      if (route === "staff" && subRoute === "login" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) { /* invalid json */ }
        const username = String(body.username || "").trim().toLowerCase();
        const password = String(body.password || "");
        const staff = await readList(STAFF_KEY, "staff");
        const found = staff.find((x) => x.username === username && x.active !== false);
        const ok = !!found && password.length <= MAX_PASSWORD_LENGTH &&
          (await verifyPasswordHash(password, found.salt, found.hash, found.iterations));
        if (!ok) {
          await sleep(500);
          return json(401, { error: "invalid_credentials" });
        }
        const secret = await staffSecret();
        return json(200, {
          token: await makeStaffToken(found, secret),
          role: "staff", name: found.name, username: found.username,
        });
      }

      if (route === "admin" && subRoute === "staff" && !subRoute2 && req.method === "GET") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const staff = await readList(STAFF_KEY, "staff");
        return json(200, { staff: staff.map(publicStaff) });
      }

      if (route === "admin" && subRoute === "staff" && !subRoute2 && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const name = cleanRepairStr(body.name, 80);
        const username = String(body.username || "").trim().toLowerCase();
        const password = String(body.password || "");
        if (name.length < 2) return json(400, { error: "invalid_staff_name" });
        if (!/^[a-z0-9_.\-]{3,30}$/.test(username)) {
          return json(400, { error: "invalid_username" });
        }
        if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
          return json(400, { error: "invalid_password" });
        }
        const staff = await readList(STAFF_KEY, "staff");
        if (staff.length >= MAX_STAFF) return json(400, { error: "too_many_staff" });
        if (staff.some((x) => x.username === username)) {
          return json(409, { error: "username_exists" });
        }
        const salt = randomHex(16);
        const member = {
          id: "STF-" + randomHex(4).toUpperCase(),
          name, username, salt,
          hash: await hashPassword(password, salt),
          iterations: PBKDF2_ITERATIONS,
          active: true,
          createdAt: new Date(nowFn()).toISOString(),
        };
        staff.push(member);
        await writeList(STAFF_KEY, "staff", staff);
        await addActivity({ role: "owner", actor: "Owner (RJ)" },
          "staff_create", member.id,
          "नया staff login बनाया — " + name + " (" + username + ")");
        return json(201, { ok: true, staff: publicStaff(member) });
      }

      if (route === "admin" && subRoute === "staff" && subRoute2 === "update" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const staff = await readList(STAFF_KEY, "staff");
        const idx = staff.findIndex((x) => x.id === String(body.id || ""));
        if (idx === -1) return json(404, { error: "not_found" });
        const member = { ...staff[idx] };
        if (body.name !== undefined) {
          const name = cleanRepairStr(body.name, 80);
          if (name.length < 2) return json(400, { error: "invalid_staff_name" });
          member.name = name;
        }
        let disabledNow = false;
        if (body.active !== undefined) {
          const next = body.active !== false;
          disabledNow = member.active !== false && !next;
          member.active = next;
        }
        if (body.password !== undefined && String(body.password || "") !== "") {
          const password = String(body.password);
          if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
            return json(400, { error: "invalid_password" });
          }
          member.salt = randomHex(16);
          member.hash = await hashPassword(password, member.salt);
          member.iterations = PBKDF2_ITERATIONS;
        }
        staff[idx] = member;
        await writeList(STAFF_KEY, "staff", staff);
        if (disabledNow) {
          await addActivity({ role: "owner", actor: "Owner (RJ)" },
            "staff_disable", member.id,
            "Staff login बंद किया — " + member.name + " (" + member.username + ")");
        }
        return json(200, { ok: true, staff: publicStaff(member) });
      }

      if (route === "admin" && subRoute === "staff" && subRoute2 === "delete" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const staff = await readList(STAFF_KEY, "staff");
        const kept = staff.filter((x) => x.id !== String(body.id || ""));
        if (kept.length === staff.length) return json(404, { error: "not_found" });
        await writeList(STAFF_KEY, "staff", kept);
        return json(200, { ok: true });
      }

      /* ---------- Second-hand phones ---------- */
      // Kharid entry — owner (admin route, duplicate par confirm/force) aur
      // staff (entry route, duplicate par sirf generic error, koi detail nahi).
      async function createSecondHandBuy(auth, body, isOwner) {
        const result = validateSecondHandBuyInput(body);
        if (result.error) return json(400, { error: result.error });
        const sensitive = cleanSensitive(body.sensitive);
        if (sensitive.error) return json(400, { error: sensitive.error });
        if (!sensitive.value) return json(400, { error: "sensitive_required" });
        const list = await readList(SECONDHAND_KEY, "secondhand");
        if (list.length >= MAX_SECOND_HAND) {
          return json(400, { error: "too_many_secondhand" });
        }
        const dup = list.find((x) => x.imei && x.imei === result.fields.imei);
        if (dup && !(isOwner && body.force === true)) {
          return isOwner
            ? json(409, { error: "duplicate_imei", existingId: dup.id })
            : json(409, { error: "duplicate_imei" });
        }
        const nowIso = new Date(nowFn()).toISOString();
        const rec = {
          id: makeSecondHandId(list, nowFn()),
          ...result.fields,
          purchaseDate: result.fields.purchaseDate || kolkataDateKey(nowFn()),
          status: "in_stock",
          saleDate: "", salePrice: 0, buyerName: "", buyerMobile: "",
          warrantyDays: 0,
          sensitive: sensitive.value,
          saleSensitive: null,
          entryBy: auth.actor || "",
          entryRole: auth.role || "owner",
          createdAt: nowIso, updatedAt: nowIso,
        };
        list.unshift(rec);
        await writeList(SECONDHAND_KEY, "secondhand", list.slice(0, MAX_SECOND_HAND));
        await addActivity(auth, "secondhand_buy", rec.id,
          "Second-hand phone खरीदा — " + rec.id + " (" + rec.device + ")");
        if (auth.role === "staff") {
          await sendOwnerPush("📱 Staff ने second-hand ख़रीद entry की",
            (auth.actor || "Staff") + " — " + rec.device + " · " + rec.id,
            "/admin/?tab=secondhand", "staff-buy-" + rec.id);
        }
        return rec;
      }

      if (route === "admin" && subRoute === "secondhand" && !subRoute2 && req.method === "GET") {
        const auth = await requireAdmin(req); // stock list sirf owner
        if (auth.error) return auth.error;
        const list = await readList(SECONDHAND_KEY, "secondhand");
        const sorted = list.slice().sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
        return json(200, { secondhand: sorted.map(adminSecondHand) });
      }

      if (route === "admin" && subRoute === "secondhand" && !subRoute2 && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const rec = await createSecondHandBuy(auth, body, true);
        if (rec instanceof Response) return rec;
        return json(201, { ok: true, record: adminSecondHand(rec) });
      }

      if (route === "staff" && subRoute === "secondhand-buy" && req.method === "POST") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const rec = await createSecondHandBuy(auth, body, auth.role === "owner");
        if (rec instanceof Response) return rec;
        return json(201, { ok: true, record: receiptSecondHand(rec) });
      }

      // Bikri entry IMEI se: stock list dikhaye bina server match karke
      // sold mark karta hai. IMEI stock me na ho to generic error.
      if (route === "staff" && subRoute === "secondhand-sell" && req.method === "POST") {
        const auth = await requireOwnerOrStaff(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const result = validateSecondHandSellInput(body);
        if (result.error) return json(400, { error: result.error });
        const saleSensitive = cleanSensitive(body.sensitive);
        if (saleSensitive.error) return json(400, { error: saleSensitive.error });
        if (!saleSensitive.value) return json(400, { error: "sensitive_required" });
        const list = await readList(SECONDHAND_KEY, "secondhand");
        const idx = list.findIndex((x) => x.imei === result.fields.imei &&
          x.status === "in_stock");
        if (idx === -1) {
          await sleep(300);
          return json(404, { error: "imei_not_in_stock" });
        }
        const existing = list[idx];
        const nowIso = new Date(nowFn()).toISOString();
        const { imei, ...saleFields } = result.fields;
        const rec = {
          ...stripSensitive(existing),
          ...saleFields,
          id: existing.id,
          imei: existing.imei,
          status: "sold",
          saleDate: saleFields.saleDate || kolkataDateKey(nowFn()),
          sensitive: existing.sensitive || null,
          saleSensitive: saleSensitive.value,
          saleEntryBy: auth.actor || "",
          saleEntryRole: auth.role || "owner",
          createdAt: existing.createdAt || nowIso,
          updatedAt: nowIso,
        };
        list[idx] = rec;
        await writeList(SECONDHAND_KEY, "secondhand", list.slice(0, MAX_SECOND_HAND));
        await addActivity(auth, "secondhand_sale", rec.id,
          "Second-hand phone बेचा — " + rec.id + " (" + rec.device + ")");
        if (auth.role === "staff") {
          await sendOwnerPush("💰 Staff ने second-hand बिक्री entry की",
            (auth.actor || "Staff") + " — " + rec.device + " · " + rec.id,
            "/admin/?tab=secondhand", "staff-sell-" + rec.id);
        }
        return json(200, { ok: true, record: receiptSecondHand(rec) });
      }

      if (route === "admin" && subRoute === "secondhand" && subRoute2 === "detail" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const list = await readList(SECONDHAND_KEY, "secondhand");
        const rec = list.find((x) => String(x.id || "").toUpperCase() === id);
        if (!rec) return json(404, { error: "not_found" });
        return json(200, { ok: true, record: {
          ...adminSecondHand(rec),
          sensitive: rec.sensitive || null,
          saleSensitive: rec.saleSensitive || null,
        } });
      }

      if (route === "admin" && subRoute === "secondhand" && subRoute2 === "update" && req.method === "POST") {
        const auth = await requireAdmin(req); // edit sirf owner
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const list = await readList(SECONDHAND_KEY, "secondhand");
        const idx = list.findIndex((x) => String(x.id || "").toUpperCase() === id);
        if (idx === -1) return json(404, { error: "not_found" });
        const existing = list[idx];
        const result = validateSecondHandInput({ ...existing, ...body });
        if (result.error) return json(400, { error: result.error });
        if (body.force !== true) {
          const dup = list.find((x, i) => i !== idx && x.imei &&
            x.imei === result.fields.imei);
          if (dup) return json(409, { error: "duplicate_imei", existingId: dup.id });
        }
        let sensitive = existing.sensitive || null;
        let saleSensitive = existing.saleSensitive || null;
        if (body.sensitive !== undefined) {
          const cleaned = cleanSensitive(body.sensitive);
          if (cleaned.error) return json(400, { error: cleaned.error });
          if (!cleaned.value) return json(400, { error: "sensitive_required" });
          sensitive = cleaned.value;
        }
        if (body.saleSensitive !== undefined) {
          const cleaned = cleanSensitive(body.saleSensitive);
          if (cleaned.error) return json(400, { error: cleaned.error });
          saleSensitive = cleaned.value;
        }
        if (result.fields.status === "in_stock") saleSensitive = null;
        const nowIso = new Date(nowFn()).toISOString();
        const rec = {
          ...stripSensitive(existing),
          ...result.fields,
          id: existing.id,
          purchaseDate: result.fields.purchaseDate || existing.purchaseDate ||
            kolkataDateKey(nowFn()),
          saleDate: result.fields.status === "sold"
            ? (result.fields.saleDate || existing.saleDate || kolkataDateKey(nowFn())) : "",
          sensitive, saleSensitive,
          entryBy: existing.entryBy || "",
          entryRole: existing.entryRole || "",
          saleEntryBy: existing.saleEntryBy || "",
          saleEntryRole: existing.saleEntryRole || "",
          createdAt: existing.createdAt || nowIso,
          updatedAt: nowIso,
        };
        list[idx] = rec;
        await writeList(SECONDHAND_KEY, "secondhand", list.slice(0, MAX_SECOND_HAND));
        const soldNow = existing.status !== "sold" && rec.status === "sold";
        await addActivity(auth,
          soldNow ? "secondhand_sale" : "secondhand_update", rec.id,
          (soldNow ? "Second-hand phone बेचा — " : "Second-hand record update किया — ") +
            rec.id + " (" + rec.device + ")");
        return json(200, { ok: true, record: adminSecondHand(rec) });
      }

      if (route === "admin" && subRoute === "secondhand" && subRoute2 === "delete" && req.method === "POST") {
        const auth = await requireAdmin(req); // delete sirf owner
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const id = cleanRepairStr(body.id, 40).toUpperCase();
        const list = await readList(SECONDHAND_KEY, "secondhand");
        const kept = list.filter((x) => String(x.id || "").toUpperCase() !== id);
        if (kept.length === list.length) return json(404, { error: "not_found" });
        await writeList(SECONDHAND_KEY, "secondhand", kept);
        await addActivity(auth,
          "secondhand_delete", id, "Second-hand record delete किया — " + id);
        return json(200, { ok: true });
      }

      /* ---------- Activity / Updates (sirf owner) ---------- */

      /* ---------- Owner notification (Web Push, sirf Owner) ---------- */
      if (route === "admin" && subRoute === "push" && !subRoute2 &&
          req.method === "GET") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        const keys = await pushVapidKeys();
        const subs = await readPushSubs();
        return json(200, { ok: true, publicKey: keys.publicKey,
          devices: subs.length });
      }
      if (route === "admin" && subRoute === "push" &&
          subRoute2 === "subscribe" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const sub = body.subscription || {};
        const endpoint = cleanStr(sub.endpoint, 1200);
        const p256dh = cleanStr(sub.keys && sub.keys.p256dh, 300);
        const authKey = cleanStr(sub.keys && sub.keys.auth, 200);
        let endpointOk = false;
        try {
          const u = new URL(endpoint);
          endpointOk = u.protocol === "https:";
        } catch (e) { endpointOk = false; }
        if (!endpointOk || !p256dh || !authKey) {
          return json(400, { error: "invalid_subscription",
            message: "Notification चालू नहीं हुआ। फिर try कीजिए।" });
        }
        const subs = await readPushSubs();
        const kept = subs.filter((x) => x.endpoint !== endpoint);
        kept.push({ endpoint, keys: { p256dh, auth: authKey },
          device: cleanStr(body.device, 120),
          createdAt: new Date(nowFn()).toISOString() });
        await writeList(PUSH_SUBS_KEY, "subscriptions", kept.slice(-10));
        return json(200, { ok: true, devices: kept.slice(-10).length });
      }
      if (route === "admin" && subRoute === "push" &&
          subRoute2 === "unsubscribe" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) { /* khaali */ }
        const endpoint = cleanStr(body.endpoint, 1200);
        const subs = await readPushSubs();
        const kept = endpoint
          ? subs.filter((x) => x.endpoint !== endpoint) : [];
        await writeList(PUSH_SUBS_KEY, "subscriptions", kept);
        return json(200, { ok: true, devices: kept.length });
      }
      if (route === "admin" && subRoute === "push" &&
          subRoute2 === "test" && req.method === "POST") {
        const auth = await requireOwnerOnly(req);
        if (auth.error) return auth.error;
        const result = await sendOwnerPush("🔔 RJ Mobile Store",
          "Notification चालू है भाई! नया order आते ही यहाँ ख़बर मिलेगी।",
          "/admin/?tab=orders", "test-" + nowFn());
        return json(200, { ok: true, ...result });
      }

      if (route === "admin" && subRoute === "activity" && req.method === "GET") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const list = await readList(ACTIVITY_KEY, "activity");
        return json(200, { activity: list.slice(0, MAX_ACTIVITY) });
      }

      /* ---------- Visitor analytics ---------- */
      if (route === "visit" && req.method === "POST") {
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const visitorId = String(body.visitorId || "");
        const path = cleanVisitPath(body.path || "/");
        if (!/^[A-Za-z0-9_\-]{8,128}$/.test(visitorId) || !path ||
            path.startsWith("/admin")) {
          return json(400, { error: "invalid_visit" });
        }
        const visitorHash = await sha256Hex("rj-visitor:" + visitorId);
        const store = getStoreFn();
        const stats = normalizeStats(await store.get(STATS_KEY, { type: "json" }));
        recordVisit(stats, visitorHash, path, kolkataDateKey(nowFn()));
        await store.setJSON(STATS_KEY, stats);
        return json(200, { ok: true });
      }

      if (route === "admin" && subRoute === "stats" && req.method === "GET") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        const store = getStoreFn();
        const stats = await store.get(STATS_KEY, { type: "json" });
        return json(200, summarizeStats(stats, kolkataDateKey(nowFn())));
      }


      /* ---------- Theme settings ---------- */
      if (route === "settings" && req.method === "GET") {
        const store = getStoreFn();
        const data = await store.get(SETTINGS_KEY, { type: "json" });
        return json(200, { theme: normalizeTheme(data) });
      }

      if (route === "settings" && req.method === "POST") {
        const auth = await requireAdmin(req);
        if (auth.error) return auth.error;
        let body = {};
        try { body = await req.json(); } catch (e) {
          return json(400, { error: "invalid_json" });
        }
        const input = (body.theme && typeof body.theme === "object") ? body.theme : body;
        const result = validateTheme(input);
        if (result.error) return json(400, { error: result.error });
        const store = getStoreFn();
        await store.setJSON(SETTINGS_KEY, {
          theme: result.theme,
          updatedAt: new Date().toISOString(),
        });
        return json(200, { ok: true, theme: result.theme });
      }

      return json(404, { error: "not_found" });
    } catch (e) {
      return json(500, { error: "server_error" });
    }
  };
}

// Cloudflare Pages advanced-mode entry point.
// /api/* requests API handler ko, baaki sab static assets ko.
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const handler = createHandler({ kv: env.RJ_STORE, env });
      return handler(request);
    }
    return env.ASSETS.fetch(request);
  },
};
