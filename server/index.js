const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { attachSocket } = require("./socket");
const { AuthManager, SESSION_TTL_MS } = require("./auth");
const packageJson = require("../package.json");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const authManager = new AuthManager();
const PACKAGE_VERSION = packageJson.version || "0.0.0";

function getAppVersion(argv = process.argv.slice(2)) {
  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    if (current === "--version" || current === "-v") {
      return argv[index + 1] || PACKAGE_VERSION;
    }

    if (current.startsWith("--version=")) {
      return current.slice("--version=".length) || PACKAGE_VERSION;
    }
  }

  return PACKAGE_VERSION;
}

const APP_VERSION = getAppVersion();

function getTokenFromRequest(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }
  return "";
}

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "client")));

app.post("/api/register", (req, res) => {
  const result = authManager.register(req.body?.username, req.body?.password);
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }

  res.json(result);
});

app.post("/api/login", (req, res) => {
  const result = authManager.login(req.body?.username, req.body?.password);
  if (!result.ok) {
    res.status(401).json(result);
    return;
  }

  res.json(result);
});

app.get("/api/me", (req, res) => {
  const token = getTokenFromRequest(req);
  const result = authManager.verifySessionToken(token);
  if (!result.ok) {
    res.status(401).json(result);
    return;
  }

  res.json({
    ok: true,
    user: {
      username: result.session.username,
    },
    expiresAt: result.session.expiresAt,
    expiresInMs: Math.max(0, result.session.expiresAt - Date.now()),
    sessionTtlMs: SESSION_TTL_MS,
  });
});

app.get("/api/app-meta", (req, res) => {
  res.json({
    ok: true,
    version: APP_VERSION,
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "client", "index.html"));
});

attachSocket(io, authManager);

server.listen(PORT, () => {
  console.log(`Minesweeper server listening on http://localhost:${PORT} (version ${APP_VERSION})`);
});
