const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { attachSocket } = require("./socket");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "..", "client")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "client", "index.html"));
});

attachSocket(io);

server.listen(PORT, () => {
  console.log(`Minesweeper server listening on http://localhost:${PORT}`);
});
