/* Generated from release-worker/worker.js. Run npm run build there.

The MIT License (MIT)

Copyright (c) 2018 Filip Skokan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// <define:FOLDERS_RELEASE_NOTES>
var define_FOLDERS_RELEASE_NOTES_default = { "1.0.0": ["Browse local files in tabs or split panes, rename files inline, and use the editable address bar to jump to a folder.", "Enter /t in the address bar to open Terminal at the current folder, or /t cd followed by a path to open another folder.", "Preview images and supported OBJ and FBX models in the details pane.", "Group downloads by date and customize toolbar actions, the app icon, window controls, and touch selection.", "Check for updates from the Folders menu, submit bug reports, and review a crash summary before choosing whether to send it.", "Prepare a universal Mac build for Apple silicon and Intel with bundled archive tools and license notices. Exclude development scripts and internal porting notes from the app.", "Add a publisher dashboard for download requests, update checks, and bug and crash reports.", "Keep one patch-note file per version and show its changes on the updates page when that version is published.", "Install Folders from a disk image using the compact installer window, larger icons, and an arrow showing where to drag the app. The website and in-app update checker link to the same download.", "Add numbered release-candidate disk images with Developer ID signing for Folders, its bundled tools, and the installer image."] };

// publisher-nav.js
var pages = [
  ["/upload", "Upload"],
  ["/upload/stats", "Statistics"],
  ["/upload/reports", "Reports"]
];
function publisherNav(currentPath) {
  const links = pages.map(
    ([path, label]) => `<a href="${path}"${currentPath === path ? ' aria-current="page"' : ""}>${label}</a>`
  ).join("");
  return `<header class="publisher-header"><a class="brand" href="/" aria-label="Folders homepage"><img src="/assets/macfiles.webp" alt="" width="34" height="34">Folders Publisher</a>
    <nav aria-label="Publisher">${links}</nav></header>`;
}

// stats.js
var statsPage = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Release statistics \xB7 Folders</title>
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/stats.css">
<body class="stats publisher-shell">${publisherNav("/upload/stats")}
<main><div class="stats-heading"><h1>Release statistics</h1><a href="/upload/metrics">View JSON \u2197</a></div>
<p id="stats-status" role="status">Loading statistics\u2026</p><button id="retry" hidden>Try again</button>
<div id="results" hidden>
<section aria-labelledby="trend-heading"><div class="stats-controls"><h2 id="trend-heading">Daily activity</h2>
<div><label>Metric <select id="metric"></select></label><label>Period <select id="period"><option value="7">7 days</option><option value="30" selected>30 days</option></select></label></div></div>
<p id="range-label"></p><div id="plot"></div><details><summary>Daily counts</summary><div id="daily-table"></div></details></section>
<div class="breakdowns"><section><h2>Download sources</h2><p>Download requests in the selected period</p><div id="sources"></div></section>
<section><h2>Activity by release</h2><p>Downloads and update checks in the selected period</p><div id="versions"></div></section></div>
<section><h2>All-time totals</h2><dl id="totals"></dl></section>
<p class="stats-note">All dates use UTC. Counts include repeat requests. A download counts when the server starts sending the file.</p></div></main>
<script type="module" src="/stats.js"><\/script></body></html>`;

// reports.js
var limit = 16 * 1024;
async function receiveReport(request, db, message3) {
  if (request.method !== "POST") return message3("Use POST.", 405, { Allow: "POST" });
  if (!db) return message3("Reporting is unavailable.", 503);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return message3("Invalid origin.", 403);
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return message3("JSON required.", 415);
  if (!request.body) return message3("Missing report.", 400);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let count = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (count + value.length > limit) {
      await reader.cancel();
      return message3("Report too large.", 413);
    }
    bytes.set(value, count);
    count += value.length;
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, count)));
  } catch {
    return message3("Invalid report.", 400);
  }
  if (!["bug", "crash"].includes(data?.kind) || typeof data.id !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(data.id) || typeof data.details !== "string" || !data.details.trim() || data.details.length > 3e3) {
    return message3("Invalid report.", 400);
  }
  const receipt = data.id.toLowerCase();
  const result = await db.prepare(`INSERT INTO reports(receipt,kind,details)
    SELECT ?,?,? WHERE (SELECT COUNT(*) FROM reports WHERE received >= datetime('now','start of day')) < 2000
    ON CONFLICT(receipt) DO NOTHING`).bind(receipt, data.kind, data.details.trim()).run();
  if (!result.meta.changes && !await db.prepare("SELECT 1 FROM reports WHERE receipt=?").bind(receipt).first()) {
    return message3("Please try again later.", 429);
  }
  return message3("Received.", 201);
}
async function reportInbox(request, db, message3, escape) {
  if (request.method !== "GET") return message3("Use GET.", 405, { Allow: "GET" });
  if (!db) return message3("Reporting is unavailable.", 503);
  const cursor = Number(new URL(request.url).searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(cursor) || cursor <= 0) return message3("Invalid page.", 400);
  const { results } = await db.prepare("SELECT sequence,kind,details,received FROM reports WHERE sequence < ? ORDER BY sequence DESC LIMIT 51").bind(cursor).all();
  const rows = results.slice(0, 50);
  const cards = rows.map((r) => `<article><h2>${r.kind === "bug" ? "Bug report" : "Crash report"}</h2><small>${escape(r.received)} UTC</small><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(r.details)}</pre></article>`).join("");
  return message3(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reports \xB7 Folders</title><link rel="stylesheet" href="/style.css"><body class="publisher-shell">${publisherNav("/upload/reports")}<main class="publisher releases"><h1>Reports</h1>${cards || "<p>No reports received yet.</p>"}${results.length > 50 ? '<a href="?before=' + rows.at(-1).sequence + '">Older reports</a>' : ""}</main></html>`,
    200,
    { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'" }
  );
}

// metrics.js
var increment = `INSERT INTO release_counts (day, event, source, version, requests)
  VALUES (strftime('%Y-%m-%d', 'now'), ?, ?, ?, 1)
  ON CONFLICT(day, event, source, version) DO UPDATE SET requests = requests + 1`;
function countRequest(env, ctx, request, event, source, version = "") {
  if (request.method !== "GET" || !env.RELEASE_METRICS) return;
  ctx.waitUntil(env.RELEASE_METRICS.prepare(increment).bind(event, source, version).run().catch(() => console.error("Release counter write failed")));
}
async function releaseMetrics(database) {
  const [totals, daily] = await database.batch([
    database.prepare("SELECT event, source, SUM(requests) AS requests FROM release_counts GROUP BY event, source ORDER BY event, source"),
    database.prepare(`SELECT day, event, source, version, requests FROM release_counts
      WHERE day >= date('now', '-29 days') ORDER BY day DESC, event, source, version`)
  ]);
  return { timezone: "UTC", totals: totals.results, last30Days: daily.results };
}

// node_modules/jose/dist/webapi/lib/buffer_utils.js
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var strictDecoder = new TextDecoder("utf-8", { fatal: true });
var UINT32_RANGE = 2 ** 32;
function concat(...buffers) {
  const size = buffers.reduce((acc, { length }) => acc + length, 0), buf = new Uint8Array(size);
  let i = 0;
  for (const buffer of buffers)
    buf.set(buffer, i), i += buffer.length;
  return buf;
}
var NON_ASCII = /[^\x00-\x7f]/;
function encode(string) {
  if (typeof string == "string" && string.length >= 128) {
    if (NON_ASCII.test(string))
      throw new TypeError("non-ASCII string encountered in encode()");
    return encoder.encode(string);
  }
  const bytes = new Uint8Array(string.length);
  for (let i = 0; i < string.length; i++) {
    const code = string.charCodeAt(i);
    if (code > 127)
      throw new TypeError("non-ASCII string encountered in encode()");
    bytes[i] = code;
  }
  return bytes;
}
function decodeBase64(encoded, url = false) {
  if (Uint8Array.fromBase64)
    return Uint8Array.fromBase64(encoded, { alphabet: url ? "base64url" : "base64" });
  if (url) {
    if (encoded.includes("+") || encoded.includes("/"))
      throw new TypeError("Invalid base64url");
    encoded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  }
  const binary = atob(encoded), bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// node_modules/jose/dist/webapi/util/errors.js
var JOSEError = class extends Error {
  static code = "ERR_JOSE_GENERIC";
  code = "ERR_JOSE_GENERIC";
  constructor(message3, options) {
    super(message3, options), this.name = this.constructor.name, Error.captureStackTrace?.(this, this.constructor);
  }
};
var JWTClaimValidationFailed = class extends JOSEError {
  static code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  claim;
  reason;
  payload;
  constructor(message3, payload, claim = "unspecified", reason = "unspecified") {
    super(message3, { cause: { claim, reason, payload } }), this.claim = claim, this.reason = reason, this.payload = payload;
  }
};
var JWTExpired = class extends JOSEError {
  static code = "ERR_JWT_EXPIRED";
  code = "ERR_JWT_EXPIRED";
  claim;
  reason;
  payload;
  constructor(message3, payload, claim = "unspecified", reason = "unspecified") {
    super(message3, { cause: { claim, reason, payload } }), this.claim = claim, this.reason = reason, this.payload = payload;
  }
};
var JOSEAlgNotAllowed = class extends JOSEError {
  static code = "ERR_JOSE_ALG_NOT_ALLOWED";
  code = "ERR_JOSE_ALG_NOT_ALLOWED";
};
var JOSENotSupported = class extends JOSEError {
  static code = "ERR_JOSE_NOT_SUPPORTED";
  code = "ERR_JOSE_NOT_SUPPORTED";
};
var JWSInvalid = class extends JOSEError {
  static code = "ERR_JWS_INVALID";
  code = "ERR_JWS_INVALID";
};
var JWTInvalid = class extends JOSEError {
  static code = "ERR_JWT_INVALID";
  code = "ERR_JWT_INVALID";
};
var JWKSInvalid = class extends JOSEError {
  static code = "ERR_JWKS_INVALID";
  code = "ERR_JWKS_INVALID";
};
var JWKSNoMatchingKey = class extends JOSEError {
  static code = "ERR_JWKS_NO_MATCHING_KEY";
  code = "ERR_JWKS_NO_MATCHING_KEY";
  constructor(message3 = "no applicable key found in the JSON Web Key Set", options) {
    super(message3, options);
  }
};
var JWKSMultipleMatchingKeys = class extends JOSEError {
  [Symbol.asyncIterator] = async function* () {
  };
  static code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
  code = "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
  constructor(message3 = "multiple matching keys found in the JSON Web Key Set", options) {
    super(message3, options);
  }
};
var JWKSTimeout = class extends JOSEError {
  static code = "ERR_JWKS_TIMEOUT";
  code = "ERR_JWKS_TIMEOUT";
  constructor(message3 = "request timed out", options) {
    super(message3, options);
  }
};
var JWSSignatureVerificationFailed = class extends JOSEError {
  static code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  constructor(message3 = "signature verification failed", options) {
    super(message3, options);
  }
};

// node_modules/jose/dist/webapi/util/base64url.js
var invalid = "The input to be decoded is not correctly encoded.";
function decode(input) {
  try {
    return decodeBase64(typeof input == "string" ? input : decoder.decode(input), true);
  } catch (cause) {
    throw new TypeError(invalid, { cause });
  }
}

// node_modules/jose/dist/webapi/lib/validate.js
function isObject(input) {
  if (typeof input != "object" || input === null || Object.prototype.toString.call(input) !== "[object Object]")
    return false;
  const prototype = Object.getPrototypeOf(input);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}
function isJwkSet(input) {
  return isObject(input) && Array.isArray(input.keys) && Array.from(input.keys).every(isObject);
}
function isDisjoint(...headers) {
  const parameters = /* @__PURE__ */ new Set();
  for (const header of headers)
    if (header)
      for (const parameter of Object.keys(header)) {
        if (parameters.has(parameter))
          return false;
        parameters.add(parameter);
      }
  return true;
}
function decodeBase64url(value, label, ErrorClass) {
  try {
    return decode(value);
  } catch (cause) {
    throw new ErrorClass(`Failed to base64url decode the ${label}`, { cause });
  }
}
function encodeAsciiMember(value, label, ErrorClass) {
  try {
    return encode(value);
  } catch (cause) {
    throw new ErrorClass(`The ${label} is not a valid base64url string`, { cause });
  }
}
function parseJoseHeader(encodedProtectedHeader, ErrorClass, message3) {
  let parsed;
  try {
    parsed = JSON.parse(strictDecoder.decode(decode(encodedProtectedHeader)));
  } catch (cause) {
    throw new ErrorClass(message3, { cause });
  }
  if (!isObject(parsed))
    throw new ErrorClass(message3);
  return parsed;
}
var JWS_RECOGNIZED = { __proto__: null, b64: true };
function validateAlgorithms(option, algorithms) {
  if (algorithms !== void 0 && (!Array.isArray(algorithms) || algorithms.some((s) => typeof s != "string")))
    throw new TypeError(`"${option}" option must be an array of strings`);
  return algorithms === void 0 ? void 0 : new Set(algorithms);
}
function validateCrit(Err, recognizedDefault, recognizedOption, protectedHeader, joseHeader) {
  if (joseHeader.crit !== void 0 && protectedHeader?.crit === void 0)
    throw new Err('"crit" (Critical) Header Parameter MUST be integrity protected');
  if (!protectedHeader || protectedHeader.crit === void 0)
    return [];
  if (!Array.isArray(protectedHeader.crit) || protectedHeader.crit.length === 0 || protectedHeader.crit.some((input) => typeof input != "string" || input.length === 0))
    throw new Err('"crit" (Critical) Header Parameter MUST be an array of non-empty strings when present');
  const recognized = recognizedOption === void 0 ? recognizedDefault : { __proto__: null, ...recognizedOption, ...recognizedDefault };
  for (const parameter of protectedHeader.crit) {
    if (!(parameter in recognized))
      throw new JOSENotSupported(`Extension Header Parameter "${parameter}" is not recognized`);
    if (!Object.hasOwn(joseHeader, parameter) || joseHeader[parameter] === void 0)
      throw new Err(`Extension Header Parameter "${parameter}" is missing`);
    if (recognized[parameter] && (!Object.hasOwn(protectedHeader, parameter) || protectedHeader[parameter] === void 0))
      throw new Err(`Extension Header Parameter "${parameter}" MUST be integrity protected`);
  }
  return protectedHeader.crit;
}
function validateB64(protectedHeader, extensions) {
  if (extensions.includes("b64")) {
    const b64 = protectedHeader.b64;
    if (typeof b64 != "boolean")
      throw new JWSInvalid('The "b64" (base64url-encode payload) Header Parameter must be a boolean');
    return b64;
  }
  return true;
}

// node_modules/jose/dist/webapi/lib/key.js
var tag = (key) => key[Symbol.toStringTag];
var jwkMatchesOp = (entry, key, usage) => {
  const { alg } = entry;
  if (key.use !== void 0) {
    const expected = usage === "sign" || usage === "verify" ? "sig" : "enc";
    if (key.use !== expected)
      throw new TypeError(`Invalid key for this operation, its "use" must be "${expected}" when present`);
  }
  if (key.kty === "AKP" && key.alg === void 0)
    throw new TypeError('missing "alg" (Algorithm) Parameter value');
  if (key.alg !== void 0 && key.alg !== alg)
    throw new TypeError(`Invalid key for this operation, its "alg" must be "${alg}" when present`);
  if (Array.isArray(key.key_ops)) {
    const expectedKeyOp = usage === "encrypt" || usage === "decrypt" ? entry.ops?.[usage === "encrypt" ? 0 : 1] : usage;
    if (expectedKeyOp && !key.key_ops.includes(expectedKeyOp))
      throw new TypeError(`Invalid key for this operation, its "key_ops" must include "${expectedKeyOp}" when present`);
  }
};
async function prepareKey(entry, key, usage) {
  const { alg, secret } = entry, requiresPrivateKey = usage === "decrypt" || usage === "sign";
  if (secret && key instanceof Uint8Array)
    return key;
  let normalized, keyObject;
  if (isObject(key)) {
    if (normalized = normalizeJwk(key), typeof normalized.kty != "string")
      throw invalidKeyType(alg, key, secret);
    if (!(secret ? normalized.kty === "oct" && typeof normalized.k == "string" : normalized.kty !== "oct" && (requiresPrivateKey ? normalized.kty === "AKP" && typeof normalized.priv == "string" || typeof normalized.d == "string" : normalized.d === void 0 && normalized.priv === void 0)))
      throw new TypeError(secret ? 'JSON Web Key for symmetric algorithms must have JWK "kty" (Key Type) equal to "oct" and the JWK "k" (Key Value) present' : `JSON Web Key for this operation must be a ${requiresPrivateKey ? "private" : "public"} JWK`);
    if (jwkMatchesOp(entry, normalized, usage), normalized.kty === "oct")
      return decode(normalized.k);
    if (!Object.isFrozen(key)) {
      const { key_ops } = key;
      Array.isArray(key_ops) && Object.freeze(key_ops), Object.freeze(key);
    }
  } else {
    if (!isKeyLike(key))
      throw invalidKeyType(alg, key, secret);
    const expectedType = secret ? "secret" : requiresPrivateKey ? "private" : "public";
    if (key.type !== expectedType && (secret || ["secret", "public", "private"].includes(key.type)))
      throw new TypeError(`${tag(key)} instances must be of type "${expectedType}" for the ${alg} algorithm`);
    if (isCryptoKey(key))
      return key;
    if (keyObject = key, keyObject.type === "secret")
      return keyObject.export();
  }
  cache ||= /* @__PURE__ */ new WeakMap();
  const cacheKey = key;
  let cached = cache.get(cacheKey);
  if (cached?.[alg])
    return cached[alg];
  if (cached || cache.set(cacheKey, cached = {}), keyObject && typeof keyObject.toCryptoKey == "function") {
    const isPublic = keyObject.type === "public", crv = nist[keyObject.asymmetricKeyDetails?.namedCurve], params = entry.resolve?.({ crv, asymmetricKeyType: keyObject.asymmetricKeyType }) ?? entry.subtle;
    return cached[alg] = keyObject.toCryptoKey(params, isPublic, entry.usages[isPublic ? 0 : 1]);
  }
  return normalized ??= keyObject.export({ format: "jwk" }), normalized.alg = alg, cached[alg] = await jwkToKey(entry, normalized);
}
var cache;
var nist = {
  __proto__: null,
  prime256v1: "P-256",
  secp384r1: "P-384",
  secp521r1: "P-521"
};
var isCryptoKey = (key) => {
  if (key?.[Symbol.toStringTag] === "CryptoKey")
    return true;
  try {
    return key instanceof CryptoKey;
  } catch {
    return false;
  }
};
var isKeyObject = (key) => key?.[Symbol.toStringTag] === "KeyObject";
var isKeyLike = (key) => isCryptoKey(key) || isKeyObject(key);
function message(msg, actual, ...types) {
  if (types.length > 2) {
    const last = types.pop();
    msg += `one of type ${types.join(", ")}, or ${last}.`;
  } else types.length === 2 ? msg += `one of type ${types[0]} or ${types[1]}.` : msg += `of type ${types[0]}.`;
  return actual == null ? msg += ` Received ${actual}` : typeof actual == "function" && actual.name ? msg += ` Received function ${actual.name}` : typeof actual == "object" && actual != null && actual.constructor?.name && (msg += ` Received an instance of ${actual.constructor.name}`), msg;
}
function invalidKeyType(alg, actual, secret) {
  const types = ["CryptoKey", "KeyObject", "JSON Web Key"];
  return secret && types.push("Uint8Array"), new TypeError(message(`Key for the ${alg} algorithm must be `, actual, ...types));
}
var unusable = (name, prop = "algorithm.name") => new TypeError(`CryptoKey does not support this operation, its ${prop} must be ${name}`);
function checkUsage(key, usage) {
  if (usage && !key.usages.includes(usage))
    throw new TypeError(`CryptoKey does not support this operation, its usages must include ${usage}.`);
}
function checkModulusLength(alg, key) {
  const { modulusLength } = key.algorithm;
  if (typeof modulusLength != "number" || modulusLength < 2048)
    throw new TypeError(`${alg} requires key modulusLength to be 2048 bits or larger`);
}
function checkCryptoKey(key, expected, usage) {
  const algorithm = key.algorithm;
  if (algorithm.name !== expected.name)
    throw unusable(expected.name);
  if (expected.hash && algorithm.hash?.name !== expected.hash)
    throw unusable(expected.hash, "algorithm.hash");
  if (expected.namedCurve && algorithm.namedCurve !== expected.namedCurve)
    throw unusable(expected.namedCurve, "algorithm.namedCurve");
  if (expected.length !== void 0 && algorithm.length !== expected.length)
    throw unusable(expected.length, "algorithm.length");
  checkUsage(key, usage);
}
function snapshotJwk(jwk) {
  return { __proto__: null, ...jwk };
}
function normalizeJwk(jwk) {
  const normalized = snapshotJwk(jwk);
  if (normalized.ext !== void 0 && typeof normalized.ext != "boolean")
    throw new TypeError('"ext" (Extractable) Parameter must be a boolean');
  if (normalized.key_ops !== void 0) {
    const value = normalized.key_ops, keyOps = Array.isArray(value) ? [...value] : void 0;
    if (!keyOps || keyOps.some((operation) => typeof operation != "string") || new Set(keyOps).size !== keyOps.length)
      throw new TypeError('"key_ops" (Key Operations) Parameter must be an array of unique strings');
    normalized.key_ops = keyOps;
  }
  return normalized;
}
async function jwkToKey(entry, jwk, extractable) {
  if (!entry.kty.includes(jwk.kty))
    throw new JOSENotSupported('Invalid or unsupported JWK "alg" (Algorithm) Parameter value');
  const algorithm = entry.resolve?.({ kty: jwk.kty, crv: jwk.crv }) ?? entry.subtle, isPrivate = !!(jwk.d || jwk.priv), keyData = { ...jwk, ext: extractable ?? jwk.ext };
  return keyData.kty !== "AKP" && delete keyData.alg, delete keyData.use, crypto.subtle.importKey("jwk", keyData, algorithm, keyData.ext ?? !isPrivate, jwk.key_ops ?? entry.usages[isPrivate ? 1 : 0]);
}
async function rawKey(key, expected, usage, extractable = false) {
  return key instanceof Uint8Array && (key = await crypto.subtle.importKey("raw", key, expected, extractable, [usage])), checkCryptoKey(key, expected, usage), key;
}

// node_modules/jose/dist/webapi/lib/key_descriptor.js
function table(entries) {
  const out = { __proto__: null };
  for (const alg in entries)
    out[alg] = { ...entries[alg], alg };
  return out;
}

// node_modules/jose/dist/webapi/lib/jws_algorithms.js
var sig = [["verify"], ["sign"]];
function hmac(bits) {
  const subtle = { name: "HMAC", hash: `SHA-${bits}` };
  return { kty: ["oct"], secret: true, subtle, signing: subtle, usages: sig };
}
function rsa(bits, saltLength) {
  const subtle = { name: saltLength ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash: `SHA-${bits}` };
  return {
    kty: ["RSA"],
    subtle,
    signing: saltLength ? { ...subtle, saltLength } : subtle,
    usages: sig,
    minRsaBits: 2048
  };
}
function ecdsa(crv, bits) {
  return {
    kty: ["EC"],
    crv,
    subtle: { name: "ECDSA", namedCurve: crv },
    signing: { name: "ECDSA", hash: `SHA-${bits}` },
    usages: sig
  };
}
function eddsa() {
  const subtle = { name: "Ed25519" };
  return {
    kty: ["OKP"],
    crv: "Ed25519",
    subtle,
    signing: subtle,
    usages: sig
  };
}
function mldsa(parameterSet) {
  const subtle = { name: `ML-DSA-${parameterSet}` };
  return {
    kty: ["AKP"],
    subtle,
    signing: subtle,
    usages: sig
  };
}
var JWS = table({
  HS256: hmac(256),
  HS384: hmac(384),
  HS512: hmac(512),
  RS256: rsa(256),
  RS384: rsa(384),
  RS512: rsa(512),
  PS256: rsa(256, 32),
  PS384: rsa(384, 48),
  PS512: rsa(512, 64),
  ES256: ecdsa("P-256", 256),
  ES384: ecdsa("P-384", 384),
  ES512: ecdsa("P-521", 512),
  EdDSA: eddsa(),
  Ed25519: eddsa(),
  "ML-DSA-44": mldsa(44),
  "ML-DSA-65": mldsa(65),
  "ML-DSA-87": mldsa(87)
});
function jwsAlgorithm(alg) {
  const entry = typeof alg == "string" ? JWS[alg] : void 0;
  if (!entry)
    throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
  return entry;
}

// node_modules/jose/dist/webapi/lib/jws_verify.js
function prepareVerify(options) {
  return [options && validateAlgorithms("algorithms", options.algorithms), options?.crit];
}
function parseProtectedHeader(encodedProtectedHeader) {
  return encodedProtectedHeader === void 0 ? {} : parseJoseHeader(encodedProtectedHeader, JWSInvalid, "JWS Protected Header is invalid");
}
function encodeCompactUnencodedPayload(payload) {
  try {
    return encode(payload);
  } catch (cause) {
    throw new JWSInvalid("JWS Compact Serialization payload must use only ASCII characters", {
      cause
    });
  }
}
async function verifySignature(jws, shared, key, encodeUnencodedPayload, parsedProtected) {
  const { protected: encodedProtectedHeader, header, payload: inputPayload } = jws, protectedHeader = parsedProtected ?? parseProtectedHeader(encodedProtectedHeader);
  if (!isDisjoint(protectedHeader, header))
    throw new JWSInvalid("JWS Protected and JWS Unprotected Header Parameter names must be disjoint");
  const joseHeader = { ...protectedHeader, ...header }, b64 = validateB64(protectedHeader, validateCrit(JWSInvalid, JWS_RECOGNIZED, shared[1], protectedHeader, joseHeader)), { alg } = joseHeader;
  if (typeof alg != "string" || !alg)
    throw new JWSInvalid('JWS "alg" (Algorithm) Header Parameter missing or invalid');
  if (shared[0] && !shared[0].has(alg))
    throw new JOSEAlgNotAllowed('"alg" (Algorithm) Header Parameter value not allowed');
  if (b64) {
    if (typeof inputPayload != "string")
      throw new JWSInvalid("JWS Payload must be a string");
  } else if (typeof inputPayload != "string" && !(inputPayload instanceof Uint8Array))
    throw new JWSInvalid("JWS Payload must be a string or an Uint8Array instance");
  const signingPayload = b64 || typeof inputPayload != "string" ? inputPayload : encodeUnencodedPayload(inputPayload);
  let resolvedKey = false;
  typeof key == "function" && (key = await key(protectedHeader, jws), resolvedKey = true);
  const entry = jwsAlgorithm(alg), signingInput = concat(encodedProtectedHeader !== void 0 ? encode(encodedProtectedHeader) : new Uint8Array(), encode("."), typeof signingPayload == "string" ? shared[2] ??= encodeAsciiMember(signingPayload, "payload", JWSInvalid) : signingPayload), signature = decodeBase64url(jws.signature, "signature", JWSInvalid), verificationKey = await prepareKey(entry, key, "verify"), cryptoKey = await rawKey(verificationKey, entry.subtle, "verify");
  entry.minRsaBits && checkModulusLength(entry.alg, cryptoKey);
  let verified = false;
  try {
    verified = await crypto.subtle.verify(entry.signing, cryptoKey, signature, signingInput);
  } catch (cause) {
    throw new JWSSignatureVerificationFailed(void 0, { cause });
  }
  if (!verified)
    throw new JWSSignatureVerificationFailed();
  const result = { payload: typeof signingPayload == "string" ? decodeBase64url(signingPayload, "payload", JWSInvalid) : signingPayload };
  return encodedProtectedHeader !== void 0 && (result.protectedHeader = protectedHeader), header !== void 0 && (result.unprotectedHeader = header), resolvedKey ? [{ ...result, key: verificationKey }, b64] : [result, b64];
}
async function verifyCompact(jws, shared, key) {
  if (jws instanceof Uint8Array && (jws = decoder.decode(jws)), typeof jws != "string")
    throw new JWSInvalid("Compact JWS must be a string or Uint8Array");
  const { 0: protectedHeader, 1: payload, 2: signature, length } = jws.split(".");
  if (length !== 3)
    throw new JWSInvalid("Invalid Compact JWS");
  return verifySignature({ payload, protected: protectedHeader, signature }, shared, key, encodeCompactUnencodedPayload);
}

// node_modules/jose/dist/webapi/lib/jwt_claims_set.js
var epoch = (date) => Math.floor(date.getTime() / 1e3);
var multipliers = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 604800,
  y: 31557600
};
var REGEX = /^(\+|\-)? ?(\d+|\d+\.\d+) ?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)(?: (ago|from now))?$/i;
var checkFailed = "check_failed";
function invalidDuration() {
  throw new TypeError("Invalid time period format");
}
function secs(str) {
  typeof str != "string" && invalidDuration();
  const matched = REGEX.exec(str);
  (!matched || matched[4] && matched[1]) && invalidDuration();
  const value = parseFloat(matched[2]), durationSeconds = Math.round(value * multipliers[matched[3][0].toLowerCase()]);
  return Number.isFinite(durationSeconds) || invalidDuration(), matched[1] === "-" || matched[4]?.toLowerCase() === "ago" ? -durationSeconds : durationSeconds;
}
function validateInput(label, input) {
  if (!Number.isFinite(input))
    throw new TypeError(`Invalid ${label} input`);
  return input;
}
var normalizeTyp = (value) => {
  const normalized = value.toLowerCase();
  return value.includes("/") ? normalized : `application/${normalized}`;
};
var checkAudiencePresence = (audPayload, audOption) => typeof audPayload == "string" ? audOption.includes(audPayload) : Array.isArray(audPayload) ? audOption.some((aud) => audPayload.includes(aud)) : false;
function validateNumericDate(claimsSet, claim, required = false) {
  const value = claimsSet[claim];
  if (!(value === void 0 && !required)) {
    if (typeof value != "number")
      throw new JWTClaimValidationFailed(`"${claim}" claim must be a number`, claimsSet, claim, "invalid");
    return value;
  }
}
function unexpectedClaim(claimsSet, claim) {
  throw new JWTClaimValidationFailed(`unexpected "${claim}" claim value`, claimsSet, claim, checkFailed);
}
function validateClaimsSet(protectedHeader, claimsSetBytes, options = {}) {
  let claimsSet;
  try {
    claimsSet = JSON.parse(strictDecoder.decode(claimsSetBytes));
  } catch (cause) {
    throw new JWTInvalid("JWT Claims Set must be a top-level JSON object", { cause });
  }
  if (!isObject(claimsSet))
    throw new JWTInvalid("JWT Claims Set must be a top-level JSON object");
  const { typ } = options;
  if (typ !== void 0 && (typeof protectedHeader.typ != "string" || normalizeTyp(protectedHeader.typ) !== normalizeTyp(typ)))
    throw new JWTClaimValidationFailed('unexpected "typ" JWT header value', claimsSet, "typ", checkFailed);
  const { requiredClaims = [], issuer, subject, audience, maxTokenAge } = options, presenceCheck = [...requiredClaims];
  maxTokenAge !== void 0 && presenceCheck.push("iat"), audience !== void 0 && presenceCheck.push("aud"), subject !== void 0 && presenceCheck.push("sub"), issuer !== void 0 && presenceCheck.push("iss");
  for (const claim of new Set(presenceCheck.reverse()))
    if (!Object.hasOwn(claimsSet, claim))
      throw new JWTClaimValidationFailed(`missing required "${claim}" claim`, claimsSet, claim, "missing");
  issuer !== void 0 && !(Array.isArray(issuer) ? issuer : [issuer]).includes(claimsSet.iss) && unexpectedClaim(claimsSet, "iss"), subject !== void 0 && claimsSet.sub !== subject && unexpectedClaim(claimsSet, "sub"), audience !== void 0 && !checkAudiencePresence(claimsSet.aud, typeof audience == "string" ? [audience] : audience) && unexpectedClaim(claimsSet, "aud");
  const { clockTolerance } = options;
  let tolerance = 0;
  if (typeof clockTolerance == "string")
    tolerance = secs(clockTolerance);
  else if (clockTolerance !== void 0) {
    if (typeof clockTolerance != "number")
      throw new TypeError("Invalid clockTolerance option type");
    tolerance = clockTolerance;
  }
  if (validateInput("clockTolerance option", tolerance), tolerance < 0)
    throw new TypeError("Invalid clockTolerance option input");
  const { currentDate } = options, now = validateInput("currentDate option", epoch(currentDate === void 0 ? /* @__PURE__ */ new Date() : currentDate)), iat = validateNumericDate(claimsSet, "iat", maxTokenAge !== void 0), nbf = validateNumericDate(claimsSet, "nbf");
  if (nbf !== void 0 && nbf > now + tolerance)
    throw new JWTClaimValidationFailed('"nbf" claim timestamp check failed', claimsSet, "nbf", checkFailed);
  const exp = validateNumericDate(claimsSet, "exp");
  if (exp !== void 0 && exp <= now - tolerance)
    throw new JWTExpired('"exp" claim timestamp check failed', claimsSet, "exp", checkFailed);
  if (maxTokenAge !== void 0) {
    const age = now - iat, max = validateInput("maxTokenAge option", typeof maxTokenAge == "number" ? maxTokenAge : secs(maxTokenAge));
    if (max < 0)
      throw new TypeError("Invalid maxTokenAge option input");
    if (age - tolerance > max)
      throw new JWTExpired('"iat" claim timestamp check failed (too far in the past)', claimsSet, "iat", checkFailed);
    if (age < -tolerance)
      throw new JWTClaimValidationFailed('"iat" claim timestamp check failed (it should be in the past)', claimsSet, "iat", checkFailed);
  }
  return claimsSet;
}

// node_modules/jose/dist/webapi/jwt/verify.js
async function jwtVerify(jwt, key, options) {
  const [verified, b64] = await verifyCompact(jwt, prepareVerify(options), key);
  if (!b64)
    throw new JWTInvalid("JWTs MUST NOT use unencoded payload");
  const payload = validateClaimsSet(verified.protectedHeader, verified.payload, options);
  return { ...verified, payload };
}

// node_modules/jose/dist/webapi/jwks/local.js
function isUsableJWK(jwk, entry, alg, kid) {
  const { kty, key_ops: keyOps, ext, kid: jwkKid, alg: jwkAlg, use, crv } = jwk;
  return (ext === void 0 || typeof ext == "boolean") && (keyOps === void 0 || Array.isArray(keyOps) && keyOps.every((operation, index) => typeof operation == "string" && keyOps.indexOf(operation) === index) && keyOps.includes("verify")) && entry.kty.includes(kty) && (kid === void 0 || typeof kid == "string" && kid === jwkKid) && (jwkAlg === void 0 ? kty !== "AKP" : alg === jwkAlg) && (use === void 0 || use === "sig") && (!entry.crv || crv === entry.crv);
}
async function importWithAlgCache(cache2, jwk, entry) {
  const cached = cache2.get(jwk) || cache2.set(jwk, {}).get(jwk), { alg } = entry;
  if (cached[alg] === void 0) {
    const pending = jwkToKey(entry, jwk, true).then((key) => {
      if (key.type !== "public")
        throw new JWKSInvalid("JSON Web Key Set members must be public keys");
      return cached[alg] = key, key;
    }).catch((error) => {
      throw cached[alg] === pending && delete cached[alg], error;
    });
    cached[alg] = pending;
  }
  return cached[alg];
}
function createLocalJWKSet(jwks) {
  let snapshot;
  try {
    snapshot = structuredClone(jwks);
  } catch (cause) {
    throw new JWKSInvalid("JSON Web Key Set malformed", { cause });
  }
  if (!isJwkSet(snapshot))
    throw new JWKSInvalid("JSON Web Key Set malformed");
  const metadata = snapshot.keys.map((jwk) => {
    const normalized = snapshotJwk(jwk);
    return Array.isArray(normalized.key_ops) && (normalized.key_ops = [...normalized.key_ops]), normalized;
  }), cached = /* @__PURE__ */ new WeakMap();
  return Object.defineProperty(async (protectedHeader, token) => {
    const { alg, kid } = { ...protectedHeader, ...token?.header }, entry = typeof alg == "string" ? JWS[alg] : void 0;
    if (!entry || entry.secret)
      throw new JOSENotSupported('Unsupported "alg" value for a JSON Web Key Set');
    const candidates = snapshot.keys.filter((_, index) => isUsableJWK(metadata[index], entry, alg, kid)), { 0: jwk, length } = candidates;
    if (!length)
      throw new JWKSNoMatchingKey();
    if (length !== 1) {
      const error = new JWKSMultipleMatchingKeys();
      throw error[Symbol.asyncIterator] = async function* () {
        for (const jwk2 of candidates)
          try {
            yield await importWithAlgCache(cached, jwk2, entry);
          } catch {
          }
      }, error;
    }
    return importWithAlgCache(cached, jwk, entry);
  }, "jwks", {
    value: () => structuredClone(snapshot)
  });
}

// node_modules/jose/dist/webapi/jwks/remote.js
function isCloudflareWorkers() {
  return typeof WebSocketPair < "u" || typeof navigator < "u" && navigator.userAgent === "Cloudflare-Workers" || typeof EdgeRuntime < "u" && EdgeRuntime === "vercel";
}
var USER_AGENT;
(typeof navigator > "u" || !navigator.userAgent?.startsWith?.("Mozilla/5.0 ")) && (USER_AGENT = "jose/v6.2.18");
var customFetch = /* @__PURE__ */ Symbol();
async function fetchJwks(url, headers, signal, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method: "GET",
    signal,
    redirect: "manual",
    headers
  }).catch((err) => {
    throw err.name === "TimeoutError" ? new JWKSTimeout(void 0, { cause: err }) : err;
  });
  if (response.status !== 200)
    throw new JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response");
  try {
    return await response.json();
  } catch (cause) {
    throw signal.aborted ? new JWKSTimeout(void 0, { cause }) : new JOSEError("Failed to parse the JSON Web Key Set HTTP response as JSON", { cause });
  }
}
var jwksCache = /* @__PURE__ */ Symbol();
function isFreshFor(timestamp, duration) {
  return Number.isFinite(timestamp) && Date.now() < timestamp + duration;
}
function validateDuration(value, fallback, option) {
  if (Number.isNaN(value))
    throw new TypeError(`"${option}" option must not be NaN`);
  if (typeof value == "number" && value < 0)
    throw new TypeError(`"${option}" option must not be negative`);
  return typeof value == "number" ? value : fallback;
}
function createRemoteJWKSet(url, options) {
  if (!(url instanceof URL))
    throw new TypeError("url must be an instance of URL");
  const href = new URL(url.href).href, opts = options ?? {}, timeoutOption = opts.timeoutDuration;
  if (typeof timeoutOption == "number" && (!Number.isInteger(timeoutOption) || timeoutOption < 0))
    throw new TypeError('"timeoutDuration" option must be a non-negative integer');
  const timeoutDuration = typeof timeoutOption == "number" ? timeoutOption : 5e3, cooldownDuration = validateDuration(opts.cooldownDuration, 3e4, "cooldownDuration"), cacheMaxAge = validateDuration(opts.cacheMaxAge, 6e5, "cacheMaxAge"), headers = new Headers(opts.headers);
  USER_AGENT && !headers.has("User-Agent") && headers.set("User-Agent", USER_AGENT), headers.has("accept") || headers.set("accept", "application/json, application/jwk-set+json");
  const fetchImpl = opts[customFetch], cache2 = opts[jwksCache];
  let jwksTimestamp, pendingFetch, reloadSequence = 0, appliedSequence = 0, local;
  if (cache2 && typeof cache2 == "object") {
    const { uat, jwks } = cache2;
    isFreshFor(uat, cacheMaxAge) && isJwkSet(jwks) && (jwksTimestamp = uat, local = createLocalJWKSet(jwks));
  }
  const reload = async () => {
    if (pendingFetch && isCloudflareWorkers() && (pendingFetch = void 0), !pendingFetch) {
      const sequence = ++reloadSequence, current = pendingFetch = fetchJwks(href, headers, AbortSignal.timeout(timeoutDuration), fetchImpl).then((json) => {
        const next = createLocalJWKSet(json);
        if (sequence <= appliedSequence)
          return;
        local = next;
        const updatedAt = Date.now();
        cache2 && (cache2.uat = updatedAt, cache2.jwks = json), jwksTimestamp = updatedAt, appliedSequence = sequence;
      }).finally(() => {
        pendingFetch === current && (pendingFetch = void 0);
      });
    }
    await pendingFetch;
  };
  return Object.defineProperties(async (protectedHeader, token) => {
    (!local || !isFreshFor(jwksTimestamp, cacheMaxAge)) && await reload();
    try {
      return await local(protectedHeader, token);
    } catch (err) {
      if (err instanceof JWKSNoMatchingKey && !isFreshFor(jwksTimestamp, cooldownDuration))
        return await reload(), local(protectedHeader, token);
      throw err;
    }
  }, {
    coolingDown: {
      get: () => isFreshFor(jwksTimestamp, cooldownDuration),
      enumerable: true
    },
    fresh: {
      get: () => isFreshFor(jwksTimestamp, cacheMaxAge),
      enumerable: true
    },
    reload: {
      value: reload,
      enumerable: true
    },
    reloading: {
      get: () => !!pendingFetch,
      enumerable: true
    },
    jwks: {
      value: () => local?.jwks(),
      enumerable: true
    }
  });
}

// worker.js
var maxBytes = 95 * 1024 * 1024;
var versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
var adminHeaders = { "Cache-Control": "no-store", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff" };
function releaseKey(version, format = "dmg") {
  const order = version.split(".").map((part) => String(999999 - Number(part)).padStart(6, "0"));
  return "stable/" + order.join(".") + "/MacFiles-" + version + "." + format;
}
function message2(text, status, extra = {}) {
  return new Response(text, { status, headers: { ...adminHeaders, ...extra } });
}
var keySet;
var keyIssuer;
async function authorize(request, env) {
  if (!/^[\x21-\x7e]{24,}$/.test(env.RELEASE_PASSWORD || "")) return message2("Set a strong publisher password in Cloudflare to enable uploads.", 503);
  const { ACCESS_ISSUER: issuer, ACCESS_AUD: audience, PUBLISHER_EMAIL: email } = env;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || "") || !audience || !email?.trim()) {
    return message2("Publisher access is not configured.", 503);
  }
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || token.length > 16384) return message2("Publisher access required.", 403);
  if (issuer !== keyIssuer) {
    keySet = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
    keyIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, keySet, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "email"]
    });
    if (typeof payload.email !== "string" || payload.email.toLowerCase() !== email.trim().toLowerCase()) {
      return message2("Publisher access required.", 403);
    }
  } catch {
    return message2("Publisher access required.", 403);
  }
  const expected = "Basic " + btoa("publisher:" + env.RELEASE_PASSWORD);
  const hash = (value) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const [provided, required] = await Promise.all([hash(request.headers.get("Authorization") || ""), hash(expected)]);
  if (!crypto.subtle.timingSafeEqual(provided, required)) {
    return message2("Publisher sign-in required.", 401, { "WWW-Authenticate": 'Basic realm="Folders releases", charset="UTF-8"' });
  }
}
var form = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Publish Folders</title>
<link rel="stylesheet" href="/style.css"><body class="publisher-shell">${publisherNav("/upload")}<main class="publisher">
<h1>Publish a release</h1><p>Upload the Folders disk image (.dmg). The highest published version becomes the public download.</p>
<form><label>Version <input name="version" required placeholder="1.0.0" maxlength="20"></label>
<label>What\u2019s new (optional)<textarea name="notes" maxlength="240" rows="3"></textarea></label>
<label>Folders DMG <input name="archive" type="file" accept=".dmg" required></label>
<button class="action">Publish release</button></form><p role="status" aria-live="polite"></p>
</main><script src="/publisher.js"><\/script></html>`;
async function publish(request, env, version) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return message2("Use the publisher on this site.", 403);
  if (!versionPattern.test(version)) return message2("Enter a version such as 1.0.0.", 400);
  if (request.headers.get("Content-Type") !== "application/x-apple-diskimage") return message2("Choose a DMG disk image.", 415);
  const size = Number(request.headers.get("Content-Length"));
  if (!size || size < 512 || !request.body) return message2("The disk image is empty or incomplete.", 400);
  if (size > maxBytes) return message2("The upload limit is 95 MiB.", 413);
  const digest = request.headers.get("X-Content-SHA256") || "";
  if (!/^[0-9a-f]{64}$/.test(digest)) return message2("Missing file checksum.", 400);
  let notes;
  try {
    notes = decodeURIComponent(request.headers.get("X-Release-Notes") || "").trim();
  } catch {
    return message2("Invalid release notes.", 400);
  }
  if (notes.length > 240) return message2("Keep release notes to 240 characters.", 400);
  const key = releaseKey(version);
  if (await env.RELEASES.head(releaseKey(version, "zip"))) return message2("This version already has a published download.", 409);
  const existing = await env.RELEASES.head(key);
  if (existing) return existing.customMetadata.sha256 === digest ? message2("This exact release is already published.", 200) : message2("This version already has a different download. Choose a new version.", 409);
  let offset = 0;
  const magic = new Uint8Array(4);
  let invalid2 = false;
  const stream = new FixedLengthStream(size);
  const writer = stream.writable.getWriter();
  const transfer = request.body.pipeTo(new WritableStream({
    async write(chunk) {
      const start = Math.max(offset, size - 512);
      const end = Math.min(offset + chunk.length, size - 508);
      if (end > start) magic.set(chunk.subarray(start - offset, end - offset), start - (size - 512));
      offset += chunk.length;
      if (offset >= size && (offset !== size || String.fromCharCode(...magic) !== "koly")) {
        invalid2 = true;
        const error = new Error("Invalid DMG trailer");
        await writer.abort(error);
        throw error;
      }
      return writer.write(chunk);
    },
    close() {
      invalid2 = offset !== size;
      return invalid2 ? writer.abort(new Error("Incomplete DMG")) : writer.close();
    },
    abort(reason) {
      return writer.abort(reason);
    }
  }));
  let object;
  try {
    [object] = await Promise.all([env.RELEASES.put(key, stream.readable, {
      sha256: digest,
      onlyIf: { etagDoesNotMatch: "*" },
      customMetadata: { version, sha256: digest, notes, format: "dmg" }
    }), transfer]);
  } catch (error) {
    if (invalid2) return message2("Choose a complete DMG disk image.", 400);
    throw error;
  }
  if (!object) {
    const existing2 = await env.RELEASES.head(key);
    return existing2?.customMetadata.sha256 === digest ? message2("This exact release is already published.", 200) : message2("This version already has a different download. Choose a new version.", 409);
  }
  return message2("Published Folders " + version + ".", 201);
}
function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}
async function releasePage(request, bucket, history) {
  const cursor = history ? new URL(request.url).searchParams.get("cursor") : null;
  const list = await bucket.list({
    prefix: "stable/",
    limit: history ? 25 : 1,
    include: ["customMetadata"],
    ...cursor && { cursor }
  });
  const title = history ? "What\u2019s new" : "Download Folders";
  const rows = list.objects.map((object) => {
    const { version, notes } = object.customMetadata;
    if (!versionPattern.test(version)) return "";
    const date = object.uploaded.toISOString().slice(0, 10);
    const changes = typeof define_FOLDERS_RELEASE_NOTES_default === "undefined" ? [] : define_FOLDERS_RELEASE_NOTES_default[version] ?? [];
    const changelog = history && changes.length ? "<ul>" + changes.map((change) => "<li>" + escapeHtml(change) + "</li>").join("") + "</ul>" : "";
    return `<article><h2>Folders ${version}</h2><p><time datetime="${date}">${date}</time></p>
      ${notes ? '<p class="release-notes">' + escapeHtml(notes) + "</p>" : ""}${changelog}
      <a class="action" href="/download/${version}?source=${history ? "history" : "website"}">Download v${version} \xB7 ${(object.size / 1048576).toFixed(1)} MiB ${object.customMetadata.format === "dmg" ? "DMG" : "ZIP"}</a></article>`;
  }).join("");
  const next = history && list.truncated ? '<a href="/updates?cursor=' + encodeURIComponent(list.cursor) + '">Older releases \u2192</a>' : "";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} \xB7 Folders</title><link rel="stylesheet" href="/style.css">
    <header><a class="brand" href="/"><img width="38" height="38" src="/assets/macfiles.webp" alt="">Folders</a>
    <nav aria-label="Main navigation"><a href="/download">Download</a><a href="/updates">Updates</a></nav></header>
    <main class="publisher releases"><h1>${title}</h1>${rows || "<p>The first public release is on its way.</p>"}${next}<p><small>We count download requests and app update checks by day and release. These counters contain no device IDs or IP addresses.</small></p></main></html>`;
  return message2(request.method === "HEAD" ? null : html, 200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  });
}
async function publicRelease(request, env, path, ctx) {
  const bucket = env.RELEASES;
  const source = new URL(request.url).searchParams.get("source");
  if (!["GET", "HEAD"].includes(request.method)) return message2("Method not allowed.", 405, { Allow: "GET, HEAD" });
  if (path === "/updates" || path === "/download") {
    const history = path === "/updates";
    const page = await releasePage(request, bucket, history);
    countRequest(env, ctx, request, history ? "history_page" : "download_page", !history && source === "homepage" ? "homepage" : "other");
    return page;
  }
  if (path === "/api/releases/latest") {
    const { objects } = await bucket.list({ prefix: "stable/", limit: 1, include: ["customMetadata"] });
    if (request.headers.get("X-MacFiles-Update-Check") === "app") {
      countRequest(env, ctx, request, "update_check", "updater", objects[0]?.customMetadata?.version);
    }
    if (!objects.length) return message2("No release published yet.", 404);
    const { version: version2, sha256 } = objects[0].customMetadata;
    return Response.json(
      { version: version2, sha256, size: objects[0].size, download: "/download/" + version2 },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  const version = path.slice("/download/".length);
  if (!versionPattern.test(version)) return message2("Release not found.", 404);
  const read = (key) => request.method === "HEAD" ? bucket.head(key) : bucket.get(key);
  let format = "dmg";
  let object = await read(releaseKey(version));
  if (!object) {
    format = "zip";
    object = await read(releaseKey(version, format));
  }
  if (!object) return message2("Release not found.", 404);
  const channel = ["updater", "website", "history"].includes(source) ? source : "direct";
  countRequest(env, ctx, request, "zip_request", channel, version);
  return new Response(object.body || null, { headers: {
    "Content-Type": format === "dmg" ? "application/x-apple-diskimage" : "application/zip",
    "Content-Disposition": 'attachment; filename="Folders-' + version + "." + format + '"',
    "Cache-Control": "no-store",
    "Content-Length": String(object.size),
    ETag: object.httpEtag,
    "X-Content-Type-Options": "nosniff"
  } });
}
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let path = url.pathname.replace(/\/$/, "");
    if (path === "/new" || path === "/downlad") {
      url.pathname = path === "/new" ? "/updates" : "/download";
      return Response.redirect(url.href, 308);
    }
    if (path === "/upload" || path.startsWith("/upload/")) path = "/admin" + path.slice("/upload".length);
    const admin = path === "/admin" || path.startsWith("/admin/");
    const release = path === "/updates" || path === "/download" || path === "/api/releases/latest" || path.startsWith("/download/");
    if (!admin && !release && path !== "/api/reports") return env.ASSETS.fetch(request);
    try {
      if (admin) {
        const denied = await authorize(request, env);
        if (denied) return denied;
      }
      if (path === "/api/reports") return await receiveReport(request, env.RELEASE_METRICS, message2);
      if (path === "/admin/reports") return await reportInbox(request, env.RELEASE_METRICS, message2, escapeHtml);
      if (path === "/admin/stats") {
        if (request.method !== "GET") return message2("Method not allowed.", 405, { Allow: "GET" });
        return message2(statsPage, 200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
        });
      }
      if (path === "/admin/metrics") {
        if (request.method !== "GET") return message2("Method not allowed.", 405, { Allow: "GET" });
        if (!env.RELEASE_METRICS) return message2("Bind RELEASE_METRICS to enable statistics.", 503);
        return Response.json(await releaseMetrics(env.RELEASE_METRICS), { headers: adminHeaders });
      }
      if (!env.RELEASES) return message2("Release storage is not configured.", 503);
      if (!admin) return await publicRelease(request, env, path, ctx);
      if (path === "/admin" || path === "/admin/") {
        if (request.method !== "GET") return message2("Method not allowed.", 405, { Allow: "GET" });
        return message2(form, 200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        });
      }
      if (!path.startsWith("/admin/releases/")) return message2("Not found.", 404);
      if (request.method !== "PUT") return message2("Method not allowed.", 405, { Allow: "PUT" });
      return await publish(request, env, path.slice("/admin/releases/".length));
    } catch {
      return message2("Release storage could not complete the request. Please try again.", 503);
    }
  }
};
export {
  worker_default as default
};
