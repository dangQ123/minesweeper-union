const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SESSION_TTL_MS = 60 * 60 * 1000;

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input) {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

class AuthManager {
  constructor(options = {}) {
    const dataDir = options.dataDir || path.join(__dirname, "..", "data");
    ensureDir(dataDir);
    this.filePath = options.filePath || path.join(dataDir, "auth.json");
    this.data = this.load();
  }

  load() {
    if (!fs.existsSync(this.filePath)) {
      const initial = {
        secret: crypto.randomBytes(32).toString("hex"),
        users: {},
      };
      fs.writeFileSync(this.filePath, JSON.stringify(initial, null, 2));
      return initial;
    }

    const raw = fs.readFileSync(this.filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed.secret) {
      parsed.secret = crypto.randomBytes(32).toString("hex");
      fs.writeFileSync(this.filePath, JSON.stringify(parsed, null, 2));
    }
    if (!parsed.users || typeof parsed.users !== "object") {
      parsed.users = {};
    }
    return parsed;
  }

  save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
  }

  normalizeUsername(username) {
    return String(username || "").trim().toLowerCase();
  }

  validateCredentials(username, password) {
    const normalizedUsername = this.normalizeUsername(username);
    const plainPassword = String(password || "");

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(normalizedUsername)) {
      return { ok: false, message: "用户名需为 3-20 位字母、数字或下划线" };
    }

    if (plainPassword.length < 6 || plainPassword.length > 64) {
      return { ok: false, message: "密码长度需为 6-64 位" };
    }

    return { ok: true, username: normalizedUsername, password: plainPassword };
  }

  hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    return { salt, hash };
  }

  verifyPassword(password, user) {
    const derived = crypto.scryptSync(password, user.salt, 64);
    const stored = Buffer.from(user.passwordHash, "hex");
    if (derived.length !== stored.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, stored);
  }

  createSessionToken(username) {
    const payload = {
      username,
      expiresAt: Date.now() + SESSION_TTL_MS,
      nonce: crypto.randomBytes(12).toString("hex"),
    };
    const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
    const signature = crypto
      .createHmac("sha256", this.data.secret)
      .update(payloadEncoded)
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    return `${payloadEncoded}.${signature}`;
  }

  verifySessionToken(token) {
    if (!token || typeof token !== "string" || !token.includes(".")) {
      return { ok: false, message: "未登录" };
    }

    const [payloadEncoded, signature] = token.split(".");
    const expectedSignature = crypto
      .createHmac("sha256", this.data.secret)
      .update(payloadEncoded)
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

    if (signature !== expectedSignature) {
      return { ok: false, message: "登录已失效" };
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(payloadEncoded));
    } catch (error) {
      return { ok: false, message: "登录已失效" };
    }

    if (!payload.username || payload.expiresAt <= Date.now()) {
      return { ok: false, message: "登录已过期" };
    }

    const user = this.data.users[payload.username];
    if (!user) {
      return { ok: false, message: "用户不存在" };
    }

    return {
      ok: true,
      session: {
        username: payload.username,
        expiresAt: payload.expiresAt,
      },
    };
  }

  register(username, password) {
    const validated = this.validateCredentials(username, password);
    if (!validated.ok) {
      return validated;
    }

    if (this.data.users[validated.username]) {
      return { ok: false, message: "用户名已存在" };
    }

    const passwordData = this.hashPassword(validated.password);
    this.data.users[validated.username] = {
      username: validated.username,
      passwordHash: passwordData.hash,
      salt: passwordData.salt,
      createdAt: Date.now(),
    };
    this.save();

    return {
      ok: true,
      user: { username: validated.username },
      token: this.createSessionToken(validated.username),
      expiresInMs: SESSION_TTL_MS,
    };
  }

  login(username, password) {
    const normalizedUsername = this.normalizeUsername(username);
    const user = this.data.users[normalizedUsername];
    if (!user) {
      return { ok: false, message: "用户名或密码错误" };
    }

    if (!this.verifyPassword(String(password || ""), user)) {
      return { ok: false, message: "用户名或密码错误" };
    }

    return {
      ok: true,
      user: { username: normalizedUsername },
      token: this.createSessionToken(normalizedUsername),
      expiresInMs: SESSION_TTL_MS,
    };
  }
}

module.exports = {
  AuthManager,
  SESSION_TTL_MS,
};
