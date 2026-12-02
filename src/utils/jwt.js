// Session token & cookie helpers.
// Stores a signed token in both document.cookie and localStorage so large
// permission payloads (>4KB browser cookie limit) still survive page reloads.
const JWT_SECRET = "your-super-secret-jwt-key-change-this-in-production-123";
const LS_PREFIX = "botivate_session_";

const toBase64 = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};

const fromBase64 = (b64) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

// Fixed-length 16-char keyed signature (keeps cookie size well under 4KB).
const signInput = (input) => {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const combined = `${input}.${JWT_SECRET}`;
  for (let i = 0; i < combined.length; i++) {
    const c = combined.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
};

const legacySignature = (input) =>
  btoa(
    Array.from(input)
      .map((char, i) => String.fromCharCode(char.charCodeAt(0) ^ JWT_SECRET.charCodeAt(i % JWT_SECRET.length)))
      .join("")
  );

export const createJWT = (payload) => {
  const base64Header = toBase64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const base64Payload = toBase64(JSON.stringify(payload));
  const input = `${base64Header}.${base64Payload}`;
  return `${input}.${signInput(input)}`;
};

export const verifyJWT = (token) => {
  try {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const input = `${header}.${payload}`;

    if (signature !== signInput(input) && signature !== legacySignature(input)) {
      throw new Error("Invalid signature");
    }

    return JSON.parse(fromBase64(payload));
  } catch (e) {
    console.error("JWT verification failed:", e);
    return null;
  }
};

export const setCookie = (name, value, days = 7) => {
  const expires = new Date();
  expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
  const jwt = createJWT(value);

  // Always persist in localStorage too — browsers silently drop cookies >4096 bytes.
  try {
    localStorage.setItem(`${LS_PREFIX}${name}`, JSON.stringify({ jwt, exp: expires.getTime() }));
  } catch {
    /* ignore quota/private mode */
  }

  const isSecure = window.location.protocol === "https:";
  document.cookie = `${name}=${jwt};expires=${expires.toUTCString()};path=/;SameSite=Lax${isSecure ? ";Secure" : ""}`;
};

export const getCookie = (name) => {
  const nameEQ = name + "=";
  const ca = document.cookie.split(";");
  for (let i = 0; i < ca.length; i++) {
    let c = ca[i];
    while (c.charAt(0) === " ") c = c.substring(1, c.length);
    if (c.indexOf(nameEQ) === 0) {
      const parsed = verifyJWT(c.substring(nameEQ.length, c.length));
      if (parsed) return parsed;
    }
  }

  // Fallback to localStorage if the cookie was dropped (>4KB) or blocked.
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${name}`);
    if (raw) {
      const { jwt, exp } = JSON.parse(raw);
      if (!exp || Date.now() < exp) {
        const parsed = verifyJWT(jwt);
        if (parsed) return parsed;
      } else {
        localStorage.removeItem(`${LS_PREFIX}${name}`);
      }
    }
  } catch {
    /* ignore */
  }

  return null;
};

export const deleteCookie = (name) => {
  const isSecure = window.location.protocol === "https:";
  document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/;SameSite=Lax${isSecure ? ";Secure" : ""}`;
  document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/;`;
  try {
    localStorage.removeItem(`${LS_PREFIX}${name}`);
  } catch {
    /* ignore */
  }
};
