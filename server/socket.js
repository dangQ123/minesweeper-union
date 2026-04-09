const { RoomManager } = require("./room");

function attachSocket(io, authManager) {
  const rooms = new RoomManager();
  const cleanupTimer = setInterval(() => {
    const expiredRooms = rooms.cleanupExpiredRooms();
    if (!expiredRooms.length) {
      return;
    }

    expiredRooms.forEach((room) => {
      for (const player of room.players) {
        if (player.socketId) {
          io.to(player.socketId).emit("room_closed", {
            roomId: room.id,
            reason: room.status === "finished" ? "finished_timeout" : "timeout",
          });
        }
      }
    });

    sendRoomList();
  }, 30 * 1000);

  cleanupTimer.unref?.();

  io.use((socket, next) => {
    const token = socket.handshake.auth?.authToken || "";
    const result = authManager.verifySessionToken(token);
    if (!result.ok) {
      next(new Error(result.message || "未登录"));
      return;
    }

    socket.data.auth = result.session;
    next();
  });

  function sendRoomList() {
    io.emit("room_list", rooms.listRooms());
  }

  function emitRoomState(room) {
    for (const player of room.players) {
      if (player.socketId) {
        io.to(player.socketId).emit("room_state", rooms.toRoomState(room, player.id));
      }
    }
  }

  function getSession(socket) {
    return socket.data.session;
  }

  io.on("connection", (socket) => {
    const playerId = socket.data.auth.username;
    const playerName = socket.data.auth.username;

    socket.data.session = {
      id: playerId,
      name: playerName,
    };

    socket.emit("session", {
      ...socket.data.session,
      expiresAt: socket.data.auth.expiresAt,
    });

    const reconnected = rooms.reconnectPlayer(playerId, socket.id);
    if (reconnected) {
      emitRoomState(reconnected.room);
    }
    sendRoomList();

    socket.on("lobby_sync", () => {
      socket.emit("session", {
        ...getSession(socket),
        expiresAt: socket.data.auth.expiresAt,
      });
      socket.emit("room_list", rooms.listRooms());
    });

    socket.on("create_room", (payload = {}, callback = () => {}) => {
      const session = getSession(socket);
      const currentRoomId = rooms.playerRoomIndex.get(session.id);
      if (currentRoomId) {
        rooms.leaveRoom(session.id, true);
      }

      const room = rooms.createRoom({
        roomName: payload.roomName,
        config: payload.config,
        host: { ...session, socketId: socket.id },
      });
      socket.join(room.id);
      emitRoomState(room);
      sendRoomList();
      callback({ ok: true, roomId: room.id });
    });

    socket.on("join_room", ({ roomId } = {}, callback = () => {}) => {
      const session = getSession(socket);
      const currentRoomId = rooms.playerRoomIndex.get(session.id);
      if (currentRoomId && currentRoomId !== roomId) {
        rooms.leaveRoom(session.id, true);
      }

      const result = rooms.joinRoom(roomId, {
        ...session,
        socketId: socket.id,
      });
      callback(result.ok ? { ok: true, roomId } : result);
      if (!result.ok) {
        return;
      }

      socket.join(roomId);
      emitRoomState(result.room);
      sendRoomList();
    });

    socket.on("leave_room", (_, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.leaveRoom(session.id, true);
      callback({ ok: true });
      if (!result?.roomDeleted && result?.room) {
        emitRoomState(result.room);
      }
      sendRoomList();
    });

    socket.on("player_ready", ({ roomId, ready }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.setReady(roomId, session.id, ready);
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
        sendRoomList();
      }
    });

    socket.on("start_game", ({ roomId }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.startGame(roomId, session.id);
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
        sendRoomList();
      }
    });

    socket.on("restart_game", ({ roomId }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.restartGame(roomId, session.id);
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
        sendRoomList();
      }
    });

    socket.on("reveal_cell", ({ roomId, x, y }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.reveal(roomId, session.id, Number(x), Number(y));
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
        sendRoomList();
      }
    });

    socket.on("chord_reveal", ({ roomId, x, y }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.chord(roomId, session.id, Number(x), Number(y));
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
        sendRoomList();
      }
    });

    socket.on("toggle_flag", ({ roomId, x, y }, callback = () => {}) => {
      const session = getSession(socket);
      const result = rooms.flag(roomId, session.id, Number(x), Number(y));
      callback(result.ok ? { ok: true } : result);
      if (result.ok) {
        emitRoomState(result.room);
      }
    });

    socket.on("disconnect", () => {
      const session = getSession(socket);
      const result = rooms.leaveRoom(session.id, false);
      if (result?.room) {
        emitRoomState(result.room);
      }
      sendRoomList();
    });
  });
}

module.exports = { attachSocket };
