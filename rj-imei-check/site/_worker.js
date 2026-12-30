/* RJ IMEI Check — standalone owner-only backend (Cloudflare Pages advanced mode)
   Project: rj-imei-check | KV binding: RJ_IMEI_STORE (alag namespace)
   - Sirf Owner login hai, staff route bilkul nahi hai.
   - Sensitive bundle (Aadhaar number, address, photos, note) browser me
     encrypt hokar aata hai; KV me sirf ciphertext save hota hai.
   - Official check sirf SMS KYM 14422 / Sanchar Saathi website se hota hai,
     yahan koi fake API ya bypass nahi hai. */

const OWNER_KEY = "owner.json";
const SECRET_KEY = "auth-secret";
const GUARD_KEY = "login-guard.json";
const CHALLENGE_KEY = "recovery-challenge.json";
const INDEX_KEY = "imei-index.json";
const IMPORT_CODE_KEY = "import-code.json"; // normal code: 10-min, one-time
const UPDATE_CODE_KEY = "update-code.json"; // bada code: 60-min, 30 use, sirf update
const IMPORT_GUARD_KEY = "import-guard.json";
const IMPORT_CODE_TTL_MS = 10 * 60 * 1000;
const UPDATE_CODE_TTL_MS = 60 * 60 * 1000;
const UPDATE_CODE_MAX_USES = 30;
const MAX_IMPORT_RECORDS = 20;
const MAX_IMPORT_BODY_CHARS = 80000000; // high-quality photos: 20 records tak
const IMPORT_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RECORD_PREFIX = "imei-record:";
const MAX_RECORDS = 5000;
const PBKDF2_ITERATIONS = 100000;
const SESSION_DAYS = 7;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const MAX_BODY_CHARS = 12000000; // 3 high-quality photos wala record
const MAX_CIPHERTEXT_CHARS = 10500000; // 3 photos x ~2.5M chars dataURL + overhead
const RESULTS = ["genuine", "blacklist", "duplicate", "pending"];
const METHODS = ["sms", "website", "manual"];

const enc = new TextEncoder();
const dec = new TextDecoder();

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function b64urlEncode(bytes) {
  let s = "";
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function randomHex(n) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(n)));
}
function timingSafeEqual(a, b) {
  const x = String(a), y = String(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x.charCodeAt(i % x.length) || 0) ^ (y.charCodeAt(i % y.length) || 0);
  return diff === 0;
}
async function sha256Hex(text) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", enc.encode(String(text))));
}
async function hashPassword(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations },
    key, 256);
  return bytesToHex(bits);
}
async function signToken(secretHex, ownerId) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: ownerId, iat: now, exp: now + SESSION_DAYS * 24 * 3600, v: 1 };
  const payloadB64 = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", hexToBytes(secretHex),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64));
  return payloadB64 + "." + b64urlEncode(sig);
}
async function verifyToken(secretHex, token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 2) return null;
    const key = await crypto.subtle.importKey("raw", hexToBytes(secretHex),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, b64urlDecode(parts[1]), enc.encode(parts[0]));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(b64urlDecode(parts[0])));
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

function cleanId(v) { return String(v == null ? "" : v).trim().toLowerCase(); }
function cleanDigits(v) { return String(v == null ? "" : v).replace(/[\s-]/g, ""); }
function cleanText(v, max) { return String(v == null ? "" : v).trim().slice(0, max); }
function istDateStr(ms) {
  return new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}
function imeiLuhnValid(imei) {
  if (!/^\d{15}$/.test(imei)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(imei[i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}
function validWrapped(w) {
  return !!w && typeof w === "object" &&
    typeof w.data === "string" && w.data.length >= 100 && w.data.length <= 6000 &&
    typeof w.salt === "string" && w.salt.length >= 8 && w.salt.length <= 100 &&
    typeof w.iv === "string" && w.iv.length >= 8 && w.iv.length <= 100;
}
function validPublicKey(jwk) {
  return !!jwk && typeof jwk === "object" && jwk.kty === "RSA" &&
    typeof jwk.n === "string" && jwk.n.length >= 100 && jwk.n.length <= 1000 &&
    typeof jwk.e === "string" && jwk.e.length >= 2 && jwk.e.length <= 20;
}
function ownerKeysView(owner) {
  return {
    id: owner.id,
    publicKeyJwk: owner.publicKeyJwk,
    passwordWrapped: owner.passwordWrapped,
    recoveryWrapped: owner.recoveryWrapped,
    wrapIterations: owner.wrapIterations || PBKDF2_ITERATIONS,
  };
}
function validateRecordInput(input) {
  if (!input || typeof input !== "object") return { error: "invalid_record" };
  const customerName = cleanText(input.customerName, 80);
  const mobile = cleanDigits(input.mobile);
  const brand = cleanText(input.brand, 40);
  const model = cleanText(input.model, 60);
  const imei1 = cleanDigits(input.imei1);
  const imei2 = cleanDigits(input.imei2);
  const result = String(input.result || "").toLowerCase();
  const checkMethod = String(input.checkMethod || "").toLowerCase();
  const aadhaarLast4 = cleanDigits(input.aadhaarLast4);
  const e = input.encrypted;
  if (!customerName) return { error: "invalid_name" };
  if (mobile && !/^\d{10}$/.test(mobile)) return { error: "invalid_mobile" };
  // Adhura record chalega: brand/model/IMEI photo me na dikhe to khali
  // chhod sakte hain, baad me detail edit se poora hoga. Bhara ho to sahi ho.
  if (imei1 && !/^\d{15}$/.test(imei1)) return { error: "invalid_imei" };
  if (imei2 && !imei1) return { error: "invalid_imei2" };
  if (imei2 && !/^\d{15}$/.test(imei2)) return { error: "invalid_imei2" };
  if (imei2 && imei2 === imei1) return { error: "invalid_imei2" };
  if (!RESULTS.includes(result)) return { error: "invalid_result" };
  if (!METHODS.includes(checkMethod)) return { error: "invalid_method" };
  if (aadhaarLast4 && !/^\d{4}$/.test(aadhaarLast4)) return { error: "invalid_aadhaar_last4" };
  if (input.consent !== true) return { error: "consent_required" };
  if (!e || typeof e !== "object" ||
      typeof e.wrappedKey !== "string" || e.wrappedKey.length < 100 || e.wrappedKey.length > 2000 ||
      typeof e.iv !== "string" || e.iv.length < 8 || e.iv.length > 100 ||
      typeof e.ciphertext !== "string" || e.ciphertext.length < 20 ||
      e.ciphertext.length > MAX_CIPHERTEXT_CHARS) return { error: "invalid_encrypted" };
  return {
    fields: {
      customerName, mobile, brand, model,
      device: (brand + " " + model).trim(),
      imei1, imei2,
      imei1LuhnValid: imei1 ? imeiLuhnValid(imei1) : null,
      imei2LuhnValid: imei2 ? imeiLuhnValid(imei2) : null,
      result: imei1 ? result : "pending", checkMethod, aadhaarLast4,
      consent: true,
      encrypted: { wrappedKey: e.wrappedKey, iv: e.iv, ciphertext: e.ciphertext },
    },
  };
}
function normalizeImportCode(v) {
  return String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function makeImportCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let raw = "";
  for (const b of bytes) raw += IMPORT_CODE_ALPHABET[b % IMPORT_CODE_ALPHABET.length];
  return raw.slice(0, 4) + "-" + raw.slice(4);
}
const PLAINTEXT_SENSITIVE_KEYS = ["aadhaar", "address", "note", "aadhaarFront",
  "aadhaarBack", "resultScreenshot", "secret", "sensitive", "password", "recoveryKey"];
function hasPlaintextSensitive(input) {
  if (!input || typeof input !== "object") return false;
  return PLAINTEXT_SENSITIVE_KEYS.some((k) =>
    input[k] !== undefined && input[k] !== null && String(input[k]).trim() !== "");
}
function validEncrypted(e) {
  return !!e && typeof e === "object" &&
    typeof e.wrappedKey === "string" && e.wrappedKey.length >= 100 && e.wrappedKey.length <= 2000 &&
    typeof e.iv === "string" && e.iv.length >= 8 && e.iv.length <= 100 &&
    typeof e.ciphertext === "string" && e.ciphertext.length >= 20 &&
    e.ciphertext.length <= MAX_CIPHERTEXT_CHARS;
}
function normalizeName(v) {
  return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " ");
}

/* Import-code field update: payload ke "updates" me jo field aaye wahi
   badlega, baaki record waisa hi. Match key (upar wale imei1/customerName)
   aur nayi value (updates.*) alag hain, isliye "Naam nahi diya" -> asli
   naam aur galat IMEI -> sahi IMEI dono ho sakte hain. */
const UPDATE_FIELDS = ["customerName", "brand", "model", "imei1", "imei2",
  "mobile", "result", "aadhaarLast4"];
function validateFieldUpdates(updates, record) {
  if (updates === undefined || updates === null) return { fields: {}, names: [] };
  if (typeof updates !== "object" || Array.isArray(updates)) return { error: "invalid_updates" };
  if (hasPlaintextSensitive(updates)) return { error: "plaintext_sensitive" };
  const fields = {};
  const names = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(updates, k) &&
    updates[k] !== undefined && updates[k] !== null;
  if (has("customerName")) {
    const v = cleanText(updates.customerName, 80);
    if (!v) return { error: "invalid_name" };
    fields.customerName = v; names.push("customerName");
  }
  if (has("brand")) { fields.brand = cleanText(updates.brand, 40); names.push("brand"); }
  if (has("model")) { fields.model = cleanText(updates.model, 60); names.push("model"); }
  if (has("mobile")) {
    const v = cleanDigits(updates.mobile);
    if (v && !/^\d{10}$/.test(v)) return { error: "invalid_mobile" };
    fields.mobile = v; names.push("mobile");
  }
  if (has("imei1")) {
    const v = cleanDigits(updates.imei1);
    if (v && !/^\d{15}$/.test(v)) return { error: "invalid_imei" };
    fields.imei1 = v; names.push("imei1");
  }
  if (has("imei2")) {
    const v = cleanDigits(updates.imei2);
    if (v && !/^\d{15}$/.test(v)) return { error: "invalid_imei2" };
    fields.imei2 = v; names.push("imei2");
  }
  if (has("result")) {
    const v = String(updates.result || "").toLowerCase();
    if (!RESULTS.includes(v)) return { error: "invalid_result" };
    fields.result = v; names.push("result");
  }
  if (has("aadhaarLast4")) {
    const v = cleanDigits(updates.aadhaarLast4);
    if (v && !/^\d{4}$/.test(v)) return { error: "invalid_aadhaar_last4" };
    fields.aadhaarLast4 = v; names.push("aadhaarLast4");
  }
  // Final haalat sahi ho: imei2 tabhi jab imei1 ho, dono alag.
  const finalImei1 = fields.imei1 !== undefined ? fields.imei1 : (record.imei1 || "");
  const finalImei2 = fields.imei2 !== undefined ? fields.imei2 : (record.imei2 || "");
  if (finalImei2 && !finalImei1) return { error: "invalid_imei2" };
  if (finalImei2 && finalImei2 === finalImei1) return { error: "invalid_imei2" };
  return { fields, names, finalImei1, finalImei2 };
}
function metaOf(r) {
  return {
    id: r.id, date: r.date, createdAt: r.createdAt, updatedAt: r.updatedAt,
    customerName: r.customerName, mobile: r.mobile,
    brand: r.brand || "", model: r.model || "",
    device: r.device || ((r.brand || "") + " " + (r.model || "")).trim(),
    imei1: r.imei1 || "", imei2: r.imei2 || "",
    imei1LuhnValid: r.imei1 ? r.imei1LuhnValid !== false : null,
    imei2LuhnValid: r.imei2LuhnValid === undefined ? null : r.imei2LuhnValid,
    result: r.result, checkMethod: r.checkMethod,
    aadhaarLast4: r.aadhaarLast4 || "",
    source: r.source || "manual",
    photoUpdatedAt: r.photoUpdatedAt || null,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith("/api/")) return serveStatic(request, env, url);
    return handleApi(request, env, url, path);
  },
};

async function serveStatic(request, env, url) {
  const security = {
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "strict-origin-when-cross-origin",
    "content-security-policy":
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  };
  if (!env.ASSETS) return new Response("RJ IMEI Check", { headers: security });
  let res = await env.ASSETS.fetch(request);
  if (res.status === 404 && (request.headers.get("accept") || "").includes("text/html")) {
    res = await env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
  }
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(security)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

async function handleApi(request, env, url, path) {
  const kv = env.RJ_IMEI_STORE;
  if (!kv) return json(503, { error: "binding_missing", binding: "RJ_IMEI_STORE" });

  const getJSON = async (key) => {
    const raw = await kv.get(key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const putJSON = (key, obj) => kv.put(key, JSON.stringify(obj));

  async function readBody(limit = MAX_BODY_CHARS) {
    const text = await request.text();
    if (text.length > limit) return { tooLarge: true };
    if (!text) return { body: {} };
    try { return { body: JSON.parse(text) }; } catch { return { bad: true }; }
  }
  async function getOwner() { return getJSON(OWNER_KEY); }
  async function getSecret() { return kv.get(SECRET_KEY); }
  async function authOwner() {
    const owner = await getOwner();
    if (!owner) return null;
    const secret = await getSecret();
    if (!secret) return null;
    const header = request.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const payload = await verifyToken(secret, token);
    if (!payload || payload.sub !== owner.id) return null;
    return owner;
  }
  async function readGuard() {
    return (await getJSON(GUARD_KEY)) || { failCount: 0, lockedUntil: 0 };
  }
  async function noteFailure() {
    const g = await readGuard();
    g.failCount = (g.failCount || 0) + 1;
    if (g.failCount >= MAX_FAILS) {
      g.lockedUntil = Date.now() + LOCK_MS;
      g.failCount = 0;
    }
    await putJSON(GUARD_KEY, g);
    return g;
  }
  async function clearGuard() { await putJSON(GUARD_KEY, { failCount: 0, lockedUntil: 0 }); }
  async function lockState() {
    const g = await readGuard();
    const remain = (g.lockedUntil || 0) - Date.now();
    return remain > 0 ? Math.ceil(remain / 1000) : 0;
  }
  async function readIndex() {
    const idx = await getJSON(INDEX_KEY);
    return idx && Array.isArray(idx.records) ? idx.records : [];
  }
  async function readImportGuard() {
    return (await getJSON(IMPORT_GUARD_KEY)) || { failCount: 0, lockedUntil: 0 };
  }
  async function noteImportFailure() {
    const g = await readImportGuard();
    g.failCount = (g.failCount || 0) + 1;
    if (g.failCount >= MAX_FAILS) {
      g.lockedUntil = Date.now() + LOCK_MS;
      g.failCount = 0;
    }
    await putJSON(IMPORT_GUARD_KEY, g);
    return g;
  }
  // Code sahi ho to {ok:true}; galat/expired/used par generic fail.
  // allowedPurposes: ["import"] = sirf normal code (nayi entry),
  // ["import","update"] = normal ya bada update code (update-photos),
  // prepare me purpose ke hisaab se. Sahi code par failure count saaf
  // hota hai, code yahan consume nahi hota.
  async function validateImportCode(rawCode, allowedPurposes) {
    const guard = await readImportGuard();
    const lockedRemain = (guard.lockedUntil || 0) - Date.now();
    if (lockedRemain > 0) return { ok: false, locked: true, retryAfterSec: Math.ceil(lockedRemain / 1000) };
    const normalized = normalizeImportCode(rawCode);
    const owner = await getOwner();
    let match = null;
    if (owner && normalized.length === 8) {
      const hash = await sha256Hex(normalized);
      const candidates = [
        { purpose: "import", key: IMPORT_CODE_KEY },
        { purpose: "update", key: UPDATE_CODE_KEY },
      ].filter((c) => !allowedPurposes || allowedPurposes.includes(c.purpose));
      for (const c of candidates) {
        const stored = await getJSON(c.key);
        if (!stored || stored.expiresAt <= Date.now()) continue;
        const usesLeft = stored.purpose === "update"
          ? (typeof stored.usesLeft === "number" ? stored.usesLeft : 0)
          : (stored.usedAt ? 0 : 1);
        if (usesLeft <= 0) continue;
        if (timingSafeEqual(hash, stored.hash || "")) {
          match = { stored, key: c.key, purpose: c.purpose, usesLeft };
          break;
        }
      }
    }
    if (!match) {
      const g = await noteImportFailure();
      const remain = (g.lockedUntil || 0) - Date.now();
      if (remain > 0) return { ok: false, locked: true, retryAfterSec: Math.ceil(remain / 1000) };
      return { ok: false };
    }
    await putJSON(IMPORT_GUARD_KEY, { failCount: 0, lockedUntil: 0 });
    return { ok: true, owner, ...match };
  }
  // Ek use kharch karo. Normal code one-time (usedAt), bada code usesLeft
  // ghat-ta hai. Return: {codeUsed, usesLeft} — usesLeft bada code ke liye
  // bache hue use, normal ke liye 0.
  async function consumeImportCode(check) {
    if (check.purpose === "update") {
      check.stored.usesLeft = Math.max(0, (check.stored.usesLeft || 0) - 1);
      if (check.stored.usesLeft <= 0) check.stored.usedAt = new Date().toISOString();
      await putJSON(check.key, check.stored);
      return { codeUsed: true, usesLeft: check.stored.usesLeft };
    }
    check.stored.usedAt = new Date().toISOString();
    await putJSON(check.key, check.stored);
    return { codeUsed: true, usesLeft: 0 };
  }
  function newRecordId(index, now) {
    let id = "";
    do {
      id = "IMEI-" + istDateStr(now).slice(2).replace(/-/g, "") + "-" +
        randomHex(2).toUpperCase();
    } while (index.some((x) => x.id === id));
    return id;
  }

  /* ---------- Public: status / setup / login / recovery ---------- */
  if (path === "/api/status" && request.method === "GET") {
    const owner = await getOwner();
    return json(200, { ok: true, setupDone: !!owner, app: "RJ IMEI Check", version: "v1" });
  }

  if (path === "/api/setup" && request.method === "POST") {
    const existing = await getOwner();
    if (existing) return json(409, { error: "setup_closed" });
    const { body, bad, tooLarge } = await readBody();
    if (tooLarge) return json(413, { error: "too_large" });
    if (bad || !body) return json(400, { error: "invalid_body" });
    const id = cleanId(body.id);
    const password = String(body.password || "");
    if (!id || id.length < 3 || id.length > 80 || /\s/.test(id)) return json(400, { error: "invalid_id" });
    if (password.length < 8 || password.length > 200) return json(400, { error: "weak_password" });
    if (!validPublicKey(body.publicKeyJwk)) return json(400, { error: "invalid_public_key" });
    if (!validWrapped(body.passwordWrapped) || !validWrapped(body.recoveryWrapped)) {
      return json(400, { error: "invalid_wrapped_key" });
    }
    const wrapIterations = Number(body.wrapIterations) || PBKDF2_ITERATIONS;
    if (wrapIterations < 100000 || wrapIterations > 600000) return json(400, { error: "invalid_iterations" });
    const salt = randomHex(16);
    const owner = {
      id, salt,
      hash: await hashPassword(password, salt, PBKDF2_ITERATIONS),
      iterations: PBKDF2_ITERATIONS,
      publicKeyJwk: { kty: "RSA", n: body.publicKeyJwk.n, e: body.publicKeyJwk.e, alg: "RSA-OAEP-256", ext: true },
      passwordWrapped: body.passwordWrapped,
      recoveryWrapped: body.recoveryWrapped,
      wrapIterations,
      createdAt: new Date().toISOString(),
    };
    const secret = randomHex(32);
    await putJSON(OWNER_KEY, owner);
    await kv.put(SECRET_KEY, secret);
    await clearGuard();
    const token = await signToken(secret, id);
    return json(201, { ok: true, token, owner: ownerKeysView(owner) });
  }

  if (path === "/api/login" && request.method === "POST") {
    const lockedFor = await lockState();
    if (lockedFor > 0) return json(429, { error: "locked", retryAfterSec: lockedFor });
    const { body, bad } = await readBody();
    if (bad || !body) return json(400, { error: "invalid_body" });
    const owner = await getOwner();
    const id = cleanId(body.id);
    const password = String(body.password || "");
    let ok = false;
    if (owner && id === owner.id && password) {
      const hash = await hashPassword(password, owner.salt, owner.iterations || PBKDF2_ITERATIONS);
      ok = timingSafeEqual(hash, owner.hash);
    } else if (owner) {
      // Galat ID par bhi utna hi time lage, taaki ID guess na ho.
      await hashPassword(password || "x", owner.salt, owner.iterations || PBKDF2_ITERATIONS);
    }
    if (!ok) {
      const g = await noteFailure();
      const remain = (g.lockedUntil || 0) - Date.now();
      if (remain > 0) return json(429, { error: "locked", retryAfterSec: Math.ceil(remain / 1000) });
      return json(401, { error: "invalid_credentials" });
    }
    await clearGuard();
    const secret = await getSecret();
    const token = await signToken(secret, owner.id);
    return json(200, { ok: true, token, owner: ownerKeysView(owner) });
  }

  if (path === "/api/recovery/start" && request.method === "POST") {
    const { body, bad } = await readBody();
    if (bad || !body) return json(400, { error: "invalid_body" });
    const owner = await getOwner();
    if (!owner || cleanId(body.id) !== owner.id) return json(401, { error: "invalid_credentials" });
    const tokenPlain = randomHex(16);
    const challengeId = randomHex(8);
    const publicKey = await crypto.subtle.importKey("jwk", owner.publicKeyJwk,
      { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const cipher = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, enc.encode(tokenPlain));
    await putJSON(CHALLENGE_KEY, {
      challengeId, tokenHash: await sha256Hex(tokenPlain),
      exp: Date.now() + 10 * 60 * 1000,
    });
    return json(200, {
      ok: true, challengeId,
      challenge: b64urlEncode(cipher),
      recoveryWrapped: owner.recoveryWrapped,
      wrapIterations: owner.wrapIterations || PBKDF2_ITERATIONS,
    });
  }

  if (path === "/api/recovery/reset" && request.method === "POST") {
    const { body, bad } = await readBody();
    if (bad || !body) return json(400, { error: "invalid_body" });
    const owner = await getOwner();
    const challenge = await getJSON(CHALLENGE_KEY);
    const newPassword = String(body.newPassword || "");
    const tokenOk = !!owner && !!challenge &&
      cleanId(body.id) === owner.id &&
      body.challengeId === challenge.challengeId &&
      challenge.exp > Date.now() &&
      timingSafeEqual(await sha256Hex(String(body.token || "")), challenge.tokenHash);
    if (!tokenOk) {
      await noteFailure();
      return json(401, { error: "invalid_credentials" });
    }
    if (newPassword.length < 8 || newPassword.length > 200) return json(400, { error: "weak_password" });
    if (!validWrapped(body.passwordWrapped) || !validWrapped(body.recoveryWrapped)) {
      return json(400, { error: "invalid_wrapped_key" });
    }
    owner.salt = randomHex(16);
    owner.hash = await hashPassword(newPassword, owner.salt, PBKDF2_ITERATIONS);
    owner.iterations = PBKDF2_ITERATIONS;
    owner.passwordWrapped = body.passwordWrapped;
    owner.recoveryWrapped = body.recoveryWrapped;
    if (Number(body.wrapIterations) >= 100000) owner.wrapIterations = Number(body.wrapIterations);
    const secret = randomHex(32); // purane saare session band
    await putJSON(OWNER_KEY, owner);
    await kv.put(SECRET_KEY, secret);
    await kv.delete(CHALLENGE_KEY);
    await clearGuard();
    const token = await signToken(secret, owner.id);
    return json(200, { ok: true, token, owner: ownerKeysView(owner) });
  }

  /* ---------- Photo Import Code (sirf nayi entry add, data read kabhi nahi) ---------- */
  if (path === "/api/import/prepare" && request.method === "POST") {
    const { body, bad } = await readBody();
    if (bad || !body) return json(401, { error: "invalid_import_code" });
    const allowed = body.purpose === "update" ? ["import", "update"]
      : body.purpose === "import" ? ["import"] : ["import", "update"];
    const check = await validateImportCode(body.code, allowed);
    if (!check.ok) {
      if (check.locked) return json(429, { error: "locked", retryAfterSec: check.retryAfterSec });
      return json(401, { error: "invalid_import_code" });
    }
    return json(200, {
      ok: true,
      publicKeyJwk: check.owner.publicKeyJwk,
      purpose: check.purpose,
      usesLeft: check.usesLeft,
      expiresAt: new Date(check.stored.expiresAt).toISOString(),
      maxRecords: MAX_IMPORT_RECORDS,
    });
  }

  if (path === "/api/import/records" && request.method === "POST") {
    const { body, bad, tooLarge } = await readBody(MAX_IMPORT_BODY_CHARS);
    if (tooLarge) return json(413, { error: "too_large" });
    if (bad || !body) return json(401, { error: "invalid_import_code" });
    // Bada update code nayi entry ke liye bilkul nahi chalega.
    const check = await validateImportCode(body.code, ["import"]);
    if (!check.ok) {
      if (check.locked) return json(429, { error: "locked", retryAfterSec: check.retryAfterSec });
      return json(401, { error: "invalid_import_code" });
    }
    if (!Array.isArray(body.records) || body.records.length === 0) {
      return json(400, { error: "invalid_records" });
    }
    if (body.records.length > MAX_IMPORT_RECORDS) {
      return json(400, { error: "too_many_import_records", maxRecords: MAX_IMPORT_RECORDS });
    }
    const index = await readIndex();
    const created = [];
    const skipped = [];
    for (let i = 0; i < body.records.length; i++) {
      const input = body.records[i];
      if (hasPlaintextSensitive(input)) {
        skipped.push({ index: i, reason: "plaintext_sensitive" });
        continue;
      }
      const validated = validateRecordInput(input);
      if (validated.error) {
        skipped.push({ index: i, reason: validated.error });
        continue;
      }
      if (index.length >= MAX_RECORDS) {
        skipped.push({ index: i, reason: "too_many_records" });
        continue;
      }
      const f = validated.fields;
      const wanted = new Set([f.imei1, f.imei2].filter(Boolean));
      const dup = index.find((x) => wanted.has(x.imei1) || (x.imei2 && wanted.has(x.imei2)));
      if (dup) {
        skipped.push({ index: i, reason: "duplicate_imei" });
        continue;
      }
      const now = Date.now();
      const record = {
        id: newRecordId(index, now), date: istDateStr(now),
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
        source: "photo-import",
        ...f,
      };
      await putJSON(RECORD_PREFIX + record.id, record);
      index.unshift(metaOf(record));
      created.push(record.id);
    }
    if (created.length) {
      await putJSON(INDEX_KEY, { records: index.slice(0, MAX_RECORDS) });
    }
    // Code tabhi used hota hai jab kuch save hua ho, ya sab duplicate nikle
    // (dobara bhejne se kuch nahi hoga). Sirf galat/plaintext records aaye
    // hon to code 10 minute ke andar theek karke dobara use ho sakta hai.
    const allDuplicate = skipped.length > 0 &&
      skipped.every((x) => x.reason === "duplicate_imei");
    const codeUsed = created.length > 0 || allDuplicate;
    let usesLeft = check.usesLeft;
    if (codeUsed) usesLeft = (await consumeImportCode(check)).usesLeft;
    return json(200, { ok: true, created, skipped, codeUsed, usesLeft, purpose: check.purpose });
  }

  /* Photo quality + field update: wahi Import Code, purane record ki
     photo/sensitive bundle badalti hai, aur payload ke "updates" me jo
     field aaye (customerName/brand/model/imei1/imei2/mobile/result/
     aadhaarLast4) wahi update hota hai, baaki waisa hi. Naya IMEI kisi
     dusre record me ho to poora update (photo samet) skip. Code se data
     read nahi hota. */
  if (path === "/api/import/update-photos" && request.method === "POST") {
    const { body, bad, tooLarge } = await readBody(MAX_IMPORT_BODY_CHARS);
    if (tooLarge) return json(413, { error: "too_large" });
    if (bad || !body) return json(401, { error: "invalid_import_code" });
    const check = await validateImportCode(body.code, ["import", "update"]);
    if (!check.ok) {
      if (check.locked) return json(429, { error: "locked", retryAfterSec: check.retryAfterSec });
      return json(401, { error: "invalid_import_code" });
    }
    if (!Array.isArray(body.records) || body.records.length === 0) {
      return json(400, { error: "invalid_records" });
    }
    if (body.records.length > MAX_IMPORT_RECORDS) {
      return json(400, { error: "too_many_import_records", maxRecords: MAX_IMPORT_RECORDS });
    }
    const index = await readIndex();
    const updated = [];
    const updatedDetails = [];
    const notFound = [];
    const ambiguous = [];
    const skipped = [];
    const doneIds = new Set();
    let indexDirty = false;
    for (let i = 0; i < body.records.length; i++) {
      const input = body.records[i];
      if (!input || typeof input !== "object" || hasPlaintextSensitive(input)) {
        skipped.push({ index: i, reason: "plaintext_sensitive" });
        continue;
      }
      if (!validEncrypted(input.encrypted)) {
        skipped.push({ index: i, reason: "invalid_encrypted" });
        continue;
      }
      const imei1 = cleanDigits(input.imei1);
      const imei2 = cleanDigits(input.imei2);
      const last4 = cleanDigits(input.aadhaarLast4);
      const name = normalizeName(input.customerName);
      if ((imei1 && !/^\d{15}$/.test(imei1)) || (imei2 && !/^\d{15}$/.test(imei2))) {
        skipped.push({ index: i, reason: "invalid_imei" });
        continue;
      }
      if (!imei1 && !imei2 && !(last4 && name)) {
        skipped.push({ index: i, reason: "no_match_key" });
        continue;
      }
      // Match: pehle IMEI, na mile to Aadhaar last4 + naam.
      let matches = [];
      const wanted = new Set([imei1, imei2].filter(Boolean));
      if (wanted.size) {
        matches = index.filter((x) => wanted.has(x.imei1) || (x.imei2 && wanted.has(x.imei2)));
      }
      if (matches.length === 0 && last4 && name) {
        matches = index.filter((x) =>
          (x.aadhaarLast4 || "") === last4 && normalizeName(x.customerName) === name);
      }
      // Fallback: purane record me IMEI/Aadhaar khaali tha to naam+purana
      // model, warna akela unique naam (bina-naam record par ye nahi chalega).
      const matchModel = normalizeName(input.matchModel);
      if (matches.length === 0 && name && matchModel) {
        matches = index.filter((x) =>
          normalizeName(x.customerName) === name && normalizeName(x.model) === matchModel);
      }
      if (matches.length === 0 && name && name !== "naam nahi diya") {
        const byName = index.filter((x) => normalizeName(x.customerName) === name);
        if (byName.length === 1) matches = byName;
      }
      if (matches.length === 0) { notFound.push(i); continue; }
      if (matches.length > 1) { ambiguous.push(i); continue; }
      const target = matches[0];
      if (doneIds.has(target.id)) {
        skipped.push({ index: i, reason: "duplicate_in_batch" });
        continue;
      }
      const record = await getJSON(RECORD_PREFIX + target.id);
      if (!record) { notFound.push(i); continue; }
      // Field updates pehle validate + duplicate IMEI check; galat/duplicate
      // ho to poora record skip, photo bhi nahi badlegi (aadha update nahi).
      const upd = validateFieldUpdates(input.updates, record);
      if (upd.error) {
        skipped.push({ index: i, reason: upd.error });
        continue;
      }
      if (upd.names.includes("imei1") || upd.names.includes("imei2")) {
        const finalSet = new Set([upd.finalImei1, upd.finalImei2].filter(Boolean));
        const dup = index.find((x) => x.id !== record.id &&
          (finalSet.has(x.imei1) || (x.imei2 && finalSet.has(x.imei2))));
        if (dup) {
          skipped.push({ index: i, reason: "duplicate_imei" });
          continue;
        }
      }
      const nowIso = new Date().toISOString();
      for (const k of upd.names) record[k] = upd.fields[k];
      if (upd.names.includes("brand") || upd.names.includes("model")) {
        record.device = ((record.brand || "") + " " + (record.model || "")).trim();
      }
      if (upd.names.includes("imei1")) {
        record.imei1LuhnValid = record.imei1 ? imeiLuhnValid(record.imei1) : null;
      }
      if (upd.names.includes("imei2")) {
        record.imei2LuhnValid = record.imei2 ? imeiLuhnValid(record.imei2) : null;
      }
      // IMEI khali ho gaya to result Pending (entry/edit jaisa hi niyam).
      if (!record.imei1 && record.result !== "pending") record.result = "pending";
      record.encrypted = {
        wrappedKey: input.encrypted.wrappedKey,
        iv: input.encrypted.iv,
        ciphertext: input.encrypted.ciphertext,
      };
      const pf = input.photoFlags;
      record.photoFlags = {
        aadhaarFront: !!(pf && pf.aadhaarFront),
        aadhaarBack: !!(pf && pf.aadhaarBack),
        resultScreenshot: !!(pf && pf.resultScreenshot),
      };
      record.photoUpdatedAt = nowIso;
      record.updatedAt = nowIso;
      await putJSON(RECORD_PREFIX + record.id, record);
      const pos = index.findIndex((x) => x.id === record.id);
      if (pos >= 0) { index[pos] = metaOf(record); indexDirty = true; }
      doneIds.add(record.id);
      updated.push(record.id);
      updatedDetails.push({ id: record.id, fields: upd.names });
    }
    if (indexDirty) await putJSON(INDEX_KEY, { records: index });
    // Code tabhi used jab kuch update hua, ya sab notFound/ambiguous nikle
    // (dobara bhejne se kuch nahi hoga). Sirf galat/plaintext aaye hon to
    // code apni validity ke andar theek karke dobara use ho sakta hai
    // (bada code ho to use bhi kharch nahi hota).
    const settled = notFound.length + ambiguous.length;
    const onlyDuplicateSkips = skipped.length > 0 &&
      skipped.every((x) => x.reason === "duplicate_imei");
    const codeUsed = updated.length > 0 ||
      (settled > 0 && skipped.length === 0) ||
      (settled + skipped.length > 0 && onlyDuplicateSkips);
    let usesLeft = check.usesLeft;
    if (codeUsed) usesLeft = (await consumeImportCode(check)).usesLeft;
    return json(200, {
      ok: true, updated, updatedDetails, notFound, ambiguous, skipped, codeUsed,
      usesLeft, purpose: check.purpose,
      counts: {
        updated: updated.length, notFound: notFound.length,
        ambiguous: ambiguous.length, skipped: skipped.length,
      },
    });
  }

  /* ---------- Iske aage sab Owner login ke bina 401 ---------- */
  const owner = await authOwner();
  if (!owner) return json(401, { error: "unauthorized" });

  if (path === "/api/me" && request.method === "GET") {
    return json(200, { ok: true, owner: ownerKeysView(owner) });
  }
  if (path === "/api/import-code" && request.method === "POST") {
    const { body } = await readBody();
    const purpose = body && body.purpose === "update" ? "update" : "import";
    const code = makeImportCode();
    const now = Date.now();
    const ttl = purpose === "update" ? UPDATE_CODE_TTL_MS : IMPORT_CODE_TTL_MS;
    // Sirf hash save hota hai; naya code bante hi usi purpose ka purana
    // code band (normal aur bada code ek dusre ko band nahi karte).
    await putJSON(purpose === "update" ? UPDATE_CODE_KEY : IMPORT_CODE_KEY, {
      hash: await sha256Hex(normalizeImportCode(code)),
      purpose,
      createdAt: now,
      expiresAt: now + ttl,
      usedAt: null,
      usesLeft: purpose === "update" ? UPDATE_CODE_MAX_USES : 1,
      maxUses: purpose === "update" ? UPDATE_CODE_MAX_USES : 1,
    });
    await putJSON(IMPORT_GUARD_KEY, { failCount: 0, lockedUntil: 0 });
    return json(201, {
      ok: true, code, purpose,
      maxUses: purpose === "update" ? UPDATE_CODE_MAX_USES : 1,
      expiresAt: new Date(now + ttl).toISOString(),
      expiresInSec: Math.floor(ttl / 1000),
    });
  }
  if (path === "/api/logout" && request.method === "POST") {
    return json(200, { ok: true });
  }
  if (path === "/api/change-password" && request.method === "POST") {
    const { body, bad } = await readBody();
    if (bad || !body) return json(400, { error: "invalid_body" });
    const current = String(body.currentPassword || "");
    const next = String(body.newPassword || "");
    const hash = await hashPassword(current, owner.salt, owner.iterations || PBKDF2_ITERATIONS);
    if (!timingSafeEqual(hash, owner.hash)) return json(401, { error: "invalid_credentials" });
    if (next.length < 8 || next.length > 200) return json(400, { error: "weak_password" });
    if (!validWrapped(body.passwordWrapped)) return json(400, { error: "invalid_wrapped_key" });
    owner.salt = randomHex(16);
    owner.hash = await hashPassword(next, owner.salt, PBKDF2_ITERATIONS);
    owner.iterations = PBKDF2_ITERATIONS;
    owner.passwordWrapped = body.passwordWrapped;
    const secret = randomHex(32);
    await putJSON(OWNER_KEY, owner);
    await kv.put(SECRET_KEY, secret);
    const token = await signToken(secret, owner.id);
    return json(200, { ok: true, token, owner: ownerKeysView(owner) });
  }
  if (path === "/api/rotate-recovery" && request.method === "POST") {
    const { body, bad } = await readBody();
    if (bad || !body) return json(400, { error: "invalid_body" });
    if (!validWrapped(body.recoveryWrapped)) return json(400, { error: "invalid_wrapped_key" });
    owner.recoveryWrapped = body.recoveryWrapped;
    await putJSON(OWNER_KEY, owner);
    return json(200, { ok: true });
  }

  /* ---------- Records ---------- */
  if (path === "/api/records" && request.method === "GET") {
    const index = await readIndex();
    const counts = { total: index.length, genuine: 0, blacklist: 0, duplicate: 0, pending: 0 };
    for (const r of index) if (counts[r.result] !== undefined) counts[r.result]++;
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const result = String(url.searchParams.get("result") || "").toLowerCase();
    const from = String(url.searchParams.get("from") || "");
    const to = String(url.searchParams.get("to") || "");
    let records = index.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (result && RESULTS.includes(result)) records = records.filter((r) => r.result === result);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) records = records.filter((r) => r.date >= from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) records = records.filter((r) => r.date <= to);
    if (q) {
      records = records.filter((r) => {
        const hay = [r.id, r.customerName, r.mobile, r.brand, r.model, r.device,
          r.imei1, r.imei2, r.aadhaarLast4].join(" ").toLowerCase();
        return hay.includes(q);
      });
    }
    return json(200, { ok: true, counts, records: records.map(metaOf) });
  }

  if (path === "/api/records" && request.method === "POST") {
    const { body, bad, tooLarge } = await readBody();
    if (tooLarge) return json(413, { error: "too_large" });
    if (bad || !body) return json(400, { error: "invalid_body" });
    const validated = validateRecordInput(body);
    if (validated.error) return json(400, { error: validated.error });
    const index = await readIndex();
    if (index.length >= MAX_RECORDS) return json(400, { error: "too_many_records" });
    const f = validated.fields;
    const wanted = new Set([f.imei1, f.imei2].filter(Boolean));
    const dup = index.find((x) => wanted.has(x.imei1) || (x.imei2 && wanted.has(x.imei2)));
    if (dup && body.force !== true) {
      return json(409, {
        error: "duplicate_imei",
        existing: {
          id: dup.id, date: dup.date, customerName: dup.customerName,
          brand: dup.brand, model: dup.model, device: dup.device,
          imei1: dup.imei1, result: dup.result,
        },
      });
    }
    const now = Date.now();
    const id = newRecordId(index, now);
    const record = {
      id, date: istDateStr(now),
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      ...f,
    };
    await putJSON(RECORD_PREFIX + id, record);
    index.unshift(metaOf(record));
    await putJSON(INDEX_KEY, { records: index.slice(0, MAX_RECORDS) });
    return json(201, { ok: true, record: metaOf(record) });
  }

  const recordMatch = path.match(/^\/api\/records\/([A-Za-z0-9-]+)$/);
  if (recordMatch) {
    const id = recordMatch[1];
    if (request.method === "GET") {
      const record = await getJSON(RECORD_PREFIX + id);
      if (!record) return json(404, { error: "not_found" });
      return json(200, { ok: true, record });
    }
    if (request.method === "PATCH") {
      const { body, bad } = await readBody();
      if (bad || !body) return json(400, { error: "invalid_body" });
      const record = await getJSON(RECORD_PREFIX + id);
      if (!record) return json(404, { error: "not_found" });
      // Pehle saari nayi values validate karo, phir hi record badlo —
      // galat value par purana record jaisa tha waisa hi rahe.
      const next = {
        brand: body.brand !== undefined ? cleanText(body.brand, 40) : (record.brand || ""),
        model: body.model !== undefined ? cleanText(body.model, 60) : (record.model || ""),
        imei1: body.imei1 !== undefined ? cleanDigits(body.imei1) : (record.imei1 || ""),
        imei2: body.imei2 !== undefined ? cleanDigits(body.imei2) : (record.imei2 || ""),
        mobile: body.mobile !== undefined ? cleanDigits(body.mobile) : (record.mobile || ""),
        result: body.result !== undefined ? String(body.result).toLowerCase() : record.result,
        checkMethod: body.checkMethod !== undefined ? String(body.checkMethod).toLowerCase() : record.checkMethod,
      };
      if (next.mobile && !/^\d{10}$/.test(next.mobile)) return json(400, { error: "invalid_mobile" });
      if (next.imei1 && !/^\d{15}$/.test(next.imei1)) return json(400, { error: "invalid_imei" });
      if (next.imei2 && !next.imei1) return json(400, { error: "invalid_imei2" });
      if (next.imei2 && !/^\d{15}$/.test(next.imei2)) return json(400, { error: "invalid_imei2" });
      if (next.imei2 && next.imei2 === next.imei1) return json(400, { error: "invalid_imei2" });
      if (!RESULTS.includes(next.result)) return json(400, { error: "invalid_result" });
      if (!METHODS.includes(next.checkMethod)) return json(400, { error: "invalid_method" });
      // Result screenshot ke liye naya encrypted bundle aa sakta hai
      // (browser me decrypt -> screenshot badla -> encrypt). Plaintext
      // sensitive kabhi nahi, bundle valid hona chahiye.
      if (hasPlaintextSensitive(body)) return json(400, { error: "plaintext_sensitive" });
      let nextEncrypted = null, nextPhotoFlags = null;
      if (body.encrypted !== undefined) {
        if (!validEncrypted(body.encrypted)) return json(400, { error: "invalid_encrypted" });
        nextEncrypted = {
          wrappedKey: body.encrypted.wrappedKey,
          iv: body.encrypted.iv,
          ciphertext: body.encrypted.ciphertext,
        };
        const pf = (body.photoFlags && typeof body.photoFlags === "object") ? body.photoFlags : {};
        nextPhotoFlags = {
          aadhaarFront: !!pf.aadhaarFront,
          aadhaarBack: !!pf.aadhaarBack,
          resultScreenshot: !!pf.resultScreenshot,
        };
      }
      const index = await readIndex();
      const wanted = new Set([next.imei1, next.imei2].filter(Boolean));
      // Duplicate rok tabhi jab IMEI badla ho — purane duplicate record ka
      // sirf result/mobile badalna band nahi hona chahiye.
      const imeiChanged = next.imei1 !== (record.imei1 || "") ||
        next.imei2 !== (record.imei2 || "");
      const dup = imeiChanged ? index.find((x) => x.id !== id &&
        (wanted.has(x.imei1) || (x.imei2 && wanted.has(x.imei2)))) : null;
      if (dup) {
        return json(409, {
          error: "duplicate_imei",
          existing: {
            id: dup.id, date: dup.date, customerName: dup.customerName,
            brand: dup.brand, model: dup.model, device: dup.device,
            imei1: dup.imei1, result: dup.result,
          },
        });
      }
      record.brand = next.brand;
      record.model = next.model;
      record.device = (next.brand + " " + next.model).trim();
      record.imei1 = next.imei1;
      record.imei2 = next.imei2;
      record.imei1LuhnValid = next.imei1 ? imeiLuhnValid(next.imei1) : null;
      record.imei2LuhnValid = next.imei2 ? imeiLuhnValid(next.imei2) : null;
      record.mobile = next.mobile;
      record.result = next.imei1 ? next.result : "pending";
      record.checkMethod = next.checkMethod;
      if (nextEncrypted) {
        record.encrypted = nextEncrypted;
        record.photoFlags = nextPhotoFlags;
        record.photoUpdatedAt = new Date().toISOString();
      }
      record.updatedAt = new Date().toISOString();
      await putJSON(RECORD_PREFIX + id, record);
      const pos = index.findIndex((x) => x.id === id);
      if (pos >= 0) { index[pos] = metaOf(record); await putJSON(INDEX_KEY, { records: index }); }
      return json(200, { ok: true, record: metaOf(record) });
    }
    if (request.method === "DELETE") {
      const record = await getJSON(RECORD_PREFIX + id);
      if (!record) return json(404, { error: "not_found" });
      await kv.delete(RECORD_PREFIX + id);
      const index = (await readIndex()).filter((x) => x.id !== id);
      await putJSON(INDEX_KEY, { records: index });
      return json(200, { ok: true });
    }
  }

  return json(404, { error: "not_found" });
}
