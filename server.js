require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const STORE = path.join(DATA_DIR, "accounts.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(session({
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));
app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  dest: path.join(DATA_DIR, "uploads"),
  limits: { fileSize: 500 * 1024 * 1024 }
});
fs.mkdirSync(path.join(DATA_DIR, "uploads"), { recursive: true });

function keyBytes() {
  const k = process.env.TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-fA-F0-9]{64}$/.test(k)) throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hex characters.");
  return Buffer.from(k, "hex");
}
function encrypt(value) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex"), data: encrypted.toString("hex") };
}
function decrypt(value) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(value.iv, "hex"));
  decipher.setAuthTag(Buffer.from(value.tag, "hex"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, "hex")), decipher.final()]).toString("utf8"));
}
function readAccounts() {
  if (!fs.existsSync(STORE)) return {};
  return JSON.parse(fs.readFileSync(STORE, "utf8"));
}
function writeAccounts(accounts) {
  const tmp = STORE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(accounts, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STORE);
}
function configReady() {
  return !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET &&
            process.env.TIKTOK_REDIRECT_URI && process.env.TOKEN_ENCRYPTION_KEY);
}
function safeAccountList() {
  const all = readAccounts();
  return Array.from({ length: 5 }, (_, i) => {
    const slot = String(i + 1), a = all[slot];
    if (!a) return { slot: i + 1, connected: false };
    const token = decrypt(a.secret);
    return { slot: i + 1, connected: true, username: a.username || "TikTok account",
             open_id: token.open_id || "" };
  });
}

app.get("/api/status", (req, res) => {
  let accounts = [];
  try { accounts = safeAccountList(); } catch (e) {}
  res.json({ configured: configReady(), accounts,
    note: configReady() ? "Developer credentials configured." : "TikTok developer credentials are not configured yet." });
});

// Each slot has its own OAuth state. Never ask users for TikTok passwords.
app.get("/auth/tiktok/:slot", (req, res) => {
  const slot = Number(req.params.slot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 5) return res.status(400).send("Invalid account slot.");
  if (!configReady()) return res.status(503).send("TikTok Developer credentials have not been added yet.");
  const state = crypto.randomBytes(24).toString("hex");
  req.session.oauthStates = req.session.oauthStates || {};
  req.session.oauthStates[state] = slot;
  const params = new URLSearchParams({
    client_key: process.env.TIKTOK_CLIENT_KEY,
    scope: "user.info.basic,video.publish",
    response_type: "code",
    redirect_uri: process.env.TIKTOK_REDIRECT_URI,
    state
  });
  res.redirect("https://www.tiktok.com/v2/auth/authorize/?" + params.toString());
});

app.get("/auth/tiktok/callback", async (req, res) => {
  try {
    const { code, state, error, error_description } = req.query;
    if (error) return res.status(400).send("TikTok authorization error: " + String(error_description || error));
    const slot = req.session.oauthStates && req.session.oauthStates[state];
    if (!slot || !code) return res.status(400).send("Authorization state check failed. Please try again.");
    delete req.session.oauthStates[state];

    const body = new URLSearchParams({
      client_key: process.env.TIKTOK_CLIENT_KEY,
      client_secret: process.env.TIKTOK_CLIENT_SECRET,
      code: String(code),
      grant_type: "authorization_code",
      redirect_uri: process.env.TIKTOK_REDIRECT_URI
    });
    const tokenResponse = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || tokenData.error) throw new Error(tokenData.error_description || tokenData.error || "Token exchange failed.");

    const profileResponse = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", {
      headers: { Authorization: "Bearer " + tokenData.access_token }
    });
    const profileData = await profileResponse.json();
    const profile = profileData.data && profileData.data.user ? profileData.data.user : {};
    const accounts = readAccounts();
    accounts[String(slot)] = {
      username: profile.display_name || "TikTok account " + slot,
      secret: encrypt({ ...tokenData, open_id: profile.open_id })
    };
    writeAccounts(accounts);
    res.redirect("/?connected=" + slot);
  } catch (e) {
    res.status(500).send("TikTok connection could not be completed: " + e.message);
  }
});

app.post("/api/accounts/:slot/disconnect", (req, res) => {
  const slot = Number(req.params.slot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 5) return res.status(400).json({ error: "Invalid slot." });
  const accounts = readAccounts();
  delete accounts[String(slot)];
  writeAccounts(accounts);
  res.json({ ok: true });
});

// Posting is intentionally gated until the TikTok app has the approved video.publish
// scope and Content Posting API Direct Post product/audit. Do not silently claim success.
app.post("/api/publish", upload.single("video"), async (req, res) => {
  if (req.file) fs.unlink(req.file.path, () => {});
  res.status(501).json({
    error: "TikTok publishing is not activated yet.",
    detail: "Connect the approved Content Posting API and complete TikTok's Direct Post audit before enabling live publishing. The app must also query creator settings and obtain the user's explicit consent for each post."
  });
});

app.get("/health", (_, res) => res.json({ ok: true }));
app.listen(PORT, () => console.log(`TikTok Multi Publisher running on port ${PORT}`));
