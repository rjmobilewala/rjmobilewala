#!/usr/bin/env node
/* RJ IMEI Check — Photo Import script (Muse chalata hai)
   RJ app ke Owner tab se Import Code banakar chat me deta hai: normal code
   10-minute one-time (nayi entry + update dono), Bada Update Code 60-minute
   30-use sirf --update-photos ke liye (nayi entry isse nahi hogi).
   Ye script us code se owner public key leti hai, har record ka sensitive
   bundle (Aadhaar/address/note/photos) AES-GCM + RSA-OAEP se encrypt karti hai,
   aur sirf ciphertext + metadata server ko bhejti hai.
   Code se purana data padhna/delete karna mumkin nahi hai.
   Script koi sensitive data (Aadhaar, address, photo, code) log nahi karti.

   Usage:
     RJ_IMPORT_CODE=XXXX-XXXX node import-records.mjs --input records.json
     RJ_IMPORT_CODE=XXXX-XXXX node import-records.mjs --input records.json --update-photos
       (purane record ki photo badhiya quality se update + records JSON ke
        bhare hue naam/brand/model/IMEI/mobile/result field bhi update;
        match IMEI se, warna Aadhaar last4 + naam se; khali field purani
        value nahi mitata, "Naam nahi diya"/pending se asli data nahi dabta.
        Naam/IMEI sudhaar me purani value match ke liye matchName /
        matchImei1 / matchImei2 alag se de sakte hain)
     node import-records.mjs --code XXXX-XXXX --input records.json [--base https://rj-imei-check.pages.dev]
     node import-records.mjs --input records.json --dry-run   (bina network, sirf validation)

   Input JSON format README-DEPLOY.md me hai. */
import { readFile, mkdtemp, rm, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";

const execFileAsync = promisify(execFile);
const MAX_PHOTO_DATAURL_CHARS = 2500000; // badhiya quality, entry form jaisa hi limit
const MAX_RECORDS = 20;
const RESULTS = ["genuine", "blacklist", "duplicate", "pending"];
const METHODS = ["sms", "website", "manual"];

function parseArgs(argv) {
  const args = { base: "https://rj-imei-check.pages.dev", dryRun: false, updatePhotos: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--code") args.code = argv[++i];
    else if (a === "--input") args.input = argv[++i];
    else if (a === "--base") args.base = argv[++i];
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--update-photos") args.updatePhotos = true;
    else throw new Error("Unknown argument: " + a);
  }
  args.code = args.code || process.env.RJ_IMPORT_CODE || "";
  args.base = String(args.base || "").replace(/\/+$/, "");
  return args;
}
const digits = (v) => String(v == null ? "" : v).replace(/[\s-]/g, "");
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const bufToB64 = (buf) => Buffer.from(buf).toString("base64");

function validateLocal(rec, i) {
  const where = "Record #" + (i + 1);
  if (!rec || typeof rec !== "object") throw new Error(where + ": object nahi hai");
  const customerName = text(rec.customerName, 80);
  const mobile = digits(rec.mobile);
  const brand = text(rec.brand, 40);
  const model = text(rec.model, 60);
  const imei1 = digits(rec.imei1);
  const imei2 = digits(rec.imei2);
  let result = String(rec.result || "").toLowerCase();
  const checkMethod = String(rec.checkMethod || "website").toLowerCase();
  if (!customerName) throw new Error(where + ": customerName khali hai");
  if (mobile && !/^\d{10}$/.test(mobile)) throw new Error(where + ": mobile 10 digit ka ho ya khali chhodo");
  // Adhura record chalega: brand/model/imei1 photo me na dikhe to khali
  // chhodo, record Pending save hoga aur baad me detail edit se poora hoga.
  if (imei1 && !/^\d{15}$/.test(imei1)) throw new Error(where + ": imei1 15 digit ka ho ya khali chhodo");
  if (imei2 && !imei1) throw new Error(where + ": imei2 tabhi jab imei1 ho");
  if (imei2 && !/^\d{15}$/.test(imei2)) throw new Error(where + ": imei2 15 digit ka chahiye");
  if (imei2 && imei2 === imei1) throw new Error(where + ": imei2, imei1 se alag hona chahiye");
  if (!imei1) result = "pending";
  if (!RESULTS.includes(result)) throw new Error(where + ": result genuine/blacklist/duplicate/pending me se ho");
  if (!METHODS.includes(checkMethod)) throw new Error(where + ": checkMethod sms/website/manual me se ho");
  if (rec.consent !== true) throw new Error(where + ": consent true hona chahiye (customer ki sahmati)");
  const s = { ...(rec.sensitive || {}) };
  for (const k of ["aadhaar", "address", "note"]) if (rec[k] !== undefined) s[k] = rec[k];
  const aadhaar = digits(s.aadhaar);
  if (aadhaar && !/^\d{12}$/.test(aadhaar)) throw new Error(where + ": aadhaar 12 digit ka ho ya khali");
  return {
    meta: {
      customerName, mobile, brand, model, imei1, imei2, result, checkMethod,
      aadhaarLast4: aadhaar ? aadhaar.slice(-4) : digits(rec.aadhaarLast4),
      consent: true,
    },
    sensitive: {
      aadhaar,
      address: text(s.address, 500),
      note: text(s.note, 1000),
      aadhaarFront: "", aadhaarBack: "", resultScreenshot: "",
    },
    photos: rec.photos || {},
  };
}

/* Update-photos mode: match key + naya sensitive bundle, aur records JSON
   ke bhare hue field (naam/brand/model/IMEI/mobile/result) "updates" me
   jaate hain taaki adhura/galat record poora ho jaye. Khali field nahi
   bhejte (purani value nahi mitegi), "Naam nahi diya" aur result pending
   bhi nahi bhejte (asli naam/result nahi dabega). rec.updates me alag se
   kuch diya ho to wahi sabse upar. Match key ke liye purani value
   matchName/matchImei1/matchImei2 se de sakte hain. */
function validateUpdateLocal(rec, i) {
  const where = "Record #" + (i + 1);
  if (!rec || typeof rec !== "object") throw new Error(where + ": object nahi hai");
  const customerName = text(rec.customerName, 80);
  const brand = text(rec.brand, 40);
  const model = text(rec.model, 60);
  const mobile = digits(rec.mobile);
  const imei1 = digits(rec.imei1);
  const imei2 = digits(rec.imei2);
  const result = String(rec.result || "").toLowerCase();
  if (mobile && !/^\d{10}$/.test(mobile)) throw new Error(where + ": mobile 10 digit ka ho ya khali chhodo");
  if (imei1 && !/^\d{15}$/.test(imei1)) throw new Error(where + ": imei1 15 digit ka ho ya khali chhodo");
  if (imei2 && !/^\d{15}$/.test(imei2)) throw new Error(where + ": imei2 15 digit ka ho ya khali chhodo");
  if (imei2 && imei1 && imei2 === imei1) throw new Error(where + ": imei2, imei1 se alag hona chahiye");
  if (result && !RESULTS.includes(result)) throw new Error(where + ": result genuine/blacklist/duplicate/pending me se ho");
  const s = { ...(rec.sensitive || {}) };
  for (const k of ["aadhaar", "address", "note"]) if (rec[k] !== undefined) s[k] = rec[k];
  const aadhaar = digits(s.aadhaar);
  if (aadhaar && !/^\d{12}$/.test(aadhaar)) throw new Error(where + ": aadhaar 12 digit ka ho ya khali");
  const aadhaarLast4 = aadhaar ? aadhaar.slice(-4) : digits(rec.aadhaarLast4);
  // Match key: purani value di ho to wahi, warna record wali hi.
  const matchName = text(rec.matchName, 80) || customerName;
  const matchImei1 = digits(rec.matchImei1) || imei1;
  const matchImei2 = digits(rec.matchImei2) || imei2;
  if ((matchImei1 && !/^\d{15}$/.test(matchImei1)) || (matchImei2 && !/^\d{15}$/.test(matchImei2))) {
    throw new Error(where + ": matchImei 15 digit ka ho ya khali chhodo");
  }
  if (!matchImei1 && !matchImei2 && !(matchName && /^\d{4}$/.test(aadhaarLast4))) {
    throw new Error(where + ": match key chahiye — imei1/imei2, ya customerName + aadhaar (last4)");
  }
  const updates = {};
  if (customerName && customerName.toLowerCase() !== "naam nahi diya") updates.customerName = customerName;
  if (brand) updates.brand = brand;
  if (model) updates.model = model;
  if (mobile) updates.mobile = mobile;
  if (imei1) updates.imei1 = imei1;
  if (imei2) updates.imei2 = imei2;
  if (result && result !== "pending") updates.result = result;
  if (/^\d{4}$/.test(aadhaarLast4)) updates.aadhaarLast4 = aadhaarLast4;
  if (rec.updates && typeof rec.updates === "object") Object.assign(updates, rec.updates);
  return {
    meta: {
      customerName: matchName, imei1: matchImei1, imei2: matchImei2,
      matchModel: text(rec.matchModel, 60),
      aadhaarLast4, updates,
    },
    sensitive: {
      aadhaar,
      address: text(s.address, 500),
      note: text(s.note, 1000),
      aadhaarFront: "", aadhaarBack: "", resultScreenshot: "",
    },
    photos: rec.photos || {},
  };
}

async function compressPhoto(filePath) {
  const abs = path.resolve(filePath);
  await stat(abs); // file na ho to yahi error
  const tmp = await mkdtemp(path.join(tmpdir(), "rj-imei-photo-"));
  try {
    // Badhiya quality pehle: 2400px, ffmpeg q:v 2 (sabse saaf).
    // Cap se badi ho tabhi dheere-dheere quality/size kam hota hai.
    // Photo pehle se chhoti ho to scale upscale nahi karta (min(dim,iw)).
    const attempts = [];
    for (const dim of [2400, 2000, 1600, 1280, 1000]) {
      for (const q of [2, 3, 4, 6, 9]) attempts.push([dim, q]);
    }
    let last = "";
    for (const [dim, q] of attempts) {
      const out = path.join(tmp, "out.jpg");
      try {
        await execFileAsync("ffmpeg", [
          "-y", "-v", "error", "-i", abs,
          "-vf", `scale='min(${dim},iw)':-2`,
          "-frames:v", "1", "-q:v", String(q), out,
        ]);
      } catch {
        break; // ffmpeg nahi hai ya photo nahi khuli — neeche fallback
      }
      const data = await readFile(out);
      last = "data:image/jpeg;base64," + data.toString("base64");
      if (last.length <= MAX_PHOTO_DATAURL_CHARS) return last;
    }
    if (last) return last;
    // Fallback: ffmpeg na ho to chhoti jpeg/png seedha le lo
    const raw = await readFile(abs);
    const ext = path.extname(abs).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const dataUrl = `data:${mime};base64,` + raw.toString("base64");
    if (dataUrl.length > MAX_PHOTO_DATAURL_CHARS) {
      throw new Error("Photo bahut badi hai aur compress nahi ho payi: " + path.basename(abs));
    }
    return dataUrl;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function encryptBundle(publicKey, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const [cipher, wrapped] = await Promise.all([
    crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, new TextEncoder().encode(JSON.stringify(obj))),
    crypto.subtle.wrapKey("raw", aes, publicKey, { name: "RSA-OAEP" }),
  ]);
  return { wrappedKey: bufToB64(wrapped), iv: bufToB64(iv), ciphertext: bufToB64(cipher) };
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.input) throw new Error("--input records.json dijiye");
  if (!args.dryRun && !args.code) throw new Error("Import code dijiye (--code ya RJ_IMPORT_CODE env)");
  const parsed = JSON.parse(await readFile(args.input, "utf8"));
  const list = Array.isArray(parsed) ? parsed : parsed.records;
  if (!Array.isArray(list) || list.length === 0) throw new Error("Input me records array khali hai");
  if (list.length > MAX_RECORDS) throw new Error("Ek batch me max " + MAX_RECORDS + " records");

  const prepared = [];
  for (let i = 0; i < list.length; i++) {
    const p = args.updatePhotos ? validateUpdateLocal(list[i], i) : validateLocal(list[i], i);
    for (const key of ["aadhaarFront", "aadhaarBack", "resultScreenshot"]) {
      const photoPath = p.photos[key];
      if (photoPath) p.sensitive[key] = await compressPhoto(String(photoPath));
    }
    prepared.push(p);
  }
  console.log("Records taiyaar:", prepared.length);
  if (args.dryRun) {
    console.log("Dry-run OK: validation + photo compress pass. Kuch bheja nahi gaya.");
    return;
  }

  const prep = await postJson(args.base + "/api/import/prepare",
    { code: args.code, purpose: args.updatePhotos ? "update" : "import" });
  if (prep.status !== 200 || !prep.data.publicKeyJwk) {
    throw new Error("Import code kaam nahi kiya (status " + prep.status +
      "). Code galat/expired/used ho sakta hai — RJ se naya code mangaiye.");
  }
  const publicKey = await crypto.subtle.importKey("jwk", prep.data.publicKeyJwk,
    { name: "RSA-OAEP", hash: "SHA-256" }, false, ["wrapKey", "encrypt"]);
  const records = [];
  for (const p of prepared) {
    const rec = { ...p.meta, encrypted: await encryptBundle(publicKey, p.sensitive) };
    if (args.updatePhotos) {
      rec.photoFlags = {
        aadhaarFront: !!p.sensitive.aadhaarFront,
        aadhaarBack: !!p.sensitive.aadhaarBack,
        resultScreenshot: !!p.sensitive.resultScreenshot,
      };
    }
    records.push(rec);
  }
  const endpoint = args.updatePhotos ? "/api/import/update-photos" : "/api/import/records";
  const res = await postJson(args.base + endpoint, { code: args.code, records });
  if (res.status !== 200) {
    throw new Error("Import fail (status " + res.status + ", error " +
      (res.data.error || "unknown") + "). Code dobara check kijiye.");
  }
  if (args.updatePhotos) {
    console.log("Updated:", (res.data.updated || []).length, (res.data.updated || []).join(", "));
    console.log("NotFound:", (res.data.notFound || []).length,
      (res.data.notFound || []).map((i) => "#" + (i + 1)).join(", "));
    console.log("Ambiguous (ek se zyada match, update nahi hua):",
      (res.data.ambiguous || []).length,
      (res.data.ambiguous || []).map((i) => "#" + (i + 1)).join(", "));
  } else {
    console.log("Created:", (res.data.created || []).length, (res.data.created || []).join(", "));
  }
  const skipped = res.data.skipped || [];
  console.log("Skipped:", skipped.length);
  for (const s of skipped) console.log("  record #" + (s.index + 1) + ":", s.reason);
  if (!res.data.codeUsed) {
    console.log("Code used: nahi (theek karke dobara bhej sakte hain)");
  } else if (typeof res.data.usesLeft === "number" && res.data.usesLeft > 0) {
    console.log("Code used: ek use kharch hua, Bada Update Code me abhi " +
      res.data.usesLeft + " use bache hain (wahi code dobara chalega)");
  } else {
    console.log("Code used: haan (ab ye code dobara nahi chalega)");
  }
}

main().catch((err) => {
  console.error("ERROR:", err.message);
  process.exit(1);
});
