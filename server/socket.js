const { RoomManager, createId } = require("./room");

function attachSocket(io) {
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
            reason: "timeout",
          });
        }
      }
    });

    sendRoomList();
  }, 30 * 1000);

  cleanupTimer.unref?.();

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
    const playerId = socket.handshake.auth?.playerId || createId("player");
    const playerName =
      String(socket.handshake.auth?.playerName || "").trim() || `玩家-${playerId.slice(-4)}`;

    socket.data.session = {
      id: playerId,
      name: playerName,
    };

    socket.emit("session", socket.data.session);

    const reconnected = rooms.reconnectPlayer(playerId, socket.id);
    if (reconnected) {
      reconnected.player.name = playerName;
      emitRoomState(reconnected.room);
    }
    sendRoomList();

    socket.on("lobby_sync", () => {
      socket.emit("session", getSession(socket));
      socket.emit("room_list", rooms.listRooms());
    });

    socket.on("create_room", (payload = {}, callback = () => {}) => {
      const session = getSession(socket);
      if (payload.playerName) {
        session.name = String(payload.playerName).trim() || session.name;
      }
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

    socket.on("join_room", ({ roomId, playerName } = {}, callback = () => {}) => {
      const session = getSession(socket);
      if (playerName) {
        session.name = String(playerName).trim() || session.name;
      }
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
