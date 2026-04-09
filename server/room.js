const crypto = require("crypto");
const {
  GAME_STATUS,
  clampConfig,
  chordReveal,
  createGameState,
  revealAllMines,
  revealCell,
  serializeBoard,
  toggleFlag,
} = require("./game");

function createId(prefix) {
  return `${prefix}_${crypto.randomBytes(3).toString("hex")}`;
}

const ROOM_WAIT_TIMEOUT_MS = 5 * 60 * 1000;
const ROOM_FINISHED_RETENTION_MS = 5 * 60 * 1000;

class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.playerRoomIndex = new Map();
  }

  markRoomFinished(room) {
    room.status = GAME_STATUS.FINISHED;
    room.game.status = GAME_STATUS.FINISHED;
    room.game.endTime ||= Date.now();
    room.waitingStartedAt = null;
    room.finishedAt = room.game.endTime;
  }

  listRooms() {
    return Array.from(this.rooms.values()).map((room) => this.toRoomSummary(room));
  }

  createRoom({ roomName, config, host }) {
    const roomId = createId("room");
    const normalizedConfig = clampConfig(config);
    const room = {
      id: roomId,
      name: roomName?.trim() || `${host.name} 的房间`,
      hostId: host.id,
      status: GAME_STATUS.WAITING,
      players: [
        {
          ...host,
          ready: true,
          connected: true,
          eliminated: false,
          stats: { revealed: 0, flagsPlaced: 0 },
        },
      ],
      config: normalizedConfig,
      game: createGameState(normalizedConfig),
      createdAt: Date.now(),
      waitingStartedAt: Date.now(),
      finishedAt: null,
    };

    this.rooms.set(roomId, room);
    this.playerRoomIndex.set(host.id, roomId);
    return room;
  }

  joinRoom(roomId, player) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    if (room.status !== GAME_STATUS.WAITING) {
      return { ok: false, message: "游戏进行中，无法加入" };
    }

    const existing = room.players.find((item) => item.id === player.id);
    if (existing) {
      existing.name = player.name;
      existing.connected = true;
      existing.socketId = player.socketId;
      this.playerRoomIndex.set(player.id, roomId);
      return { ok: true, room, player: existing, rejoined: true };
    }

    room.players.push({
      ...player,
      ready: false,
      connected: true,
      eliminated: false,
      stats: { revealed: 0, flagsPlaced: 0 },
    });
    this.playerRoomIndex.set(player.id, roomId);
    return { ok: true, room, player };
  }

  reconnectPlayer(playerId, socketId) {
    const roomId = this.playerRoomIndex.get(playerId);
    if (!roomId) {
      return null;
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return null;
    }

    player.socketId = socketId;
    player.connected = true;
    return { room, player };
  }

  leaveRoom(playerId, removeOffline = false) {
    const roomId = this.playerRoomIndex.get(playerId);
    if (!roomId) {
      return null;
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      this.playerRoomIndex.delete(playerId);
      return null;
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return null;
    }

    if (removeOffline) {
      room.players = room.players.filter((item) => item.id !== playerId);
      this.playerRoomIndex.delete(playerId);
    } else {
      player.connected = false;
      player.socketId = null;
    }

    if (room.hostId === playerId && room.players.length > 0) {
      room.hostId = room.players[0].id;
    }

    if (room.players.length === 0) {
      this.rooms.delete(room.id);
      return { roomDeleted: true, roomId: room.id };
    }

    return { room };
  }

  setReady(roomId, playerId, ready) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return { ok: false, message: "玩家不存在" };
    }

    player.ready = Boolean(ready);
    return { ok: true, room };
  }

  startGame(roomId, playerId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    if (room.hostId !== playerId) {
      return { ok: false, message: "只有房主可以开始" };
    }

    const notReady = room.players.find((item) => !item.ready && item.id !== room.hostId);
    if (notReady) {
      return { ok: false, message: "还有玩家未准备" };
    }

    room.status = GAME_STATUS.PLAYING;
    room.game = createGameState(room.config);
    room.game.status = GAME_STATUS.PLAYING;
    room.waitingStartedAt = null;
    room.finishedAt = null;
    room.players = room.players.map((item) => ({
      ...item,
      eliminated: false,
      stats: { revealed: 0, flagsPlaced: 0 },
    }));
    return { ok: true, room };
  }

  restartGame(roomId, playerId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    if (room.hostId !== playerId) {
      return { ok: false, message: "只有房主可以重开" };
    }

    room.status = GAME_STATUS.WAITING;
    room.game = createGameState(room.config);
    room.waitingStartedAt = Date.now();
    room.finishedAt = null;
    room.players.forEach((player) => {
      player.ready = player.id === room.hostId;
      player.eliminated = false;
      player.stats = { revealed: 0, flagsPlaced: 0 };
    });
    return { ok: true, room };
  }

  reveal(roomId, playerId, x, y) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return { ok: false, message: "玩家不存在" };
    }

    const result = revealCell(room.game, x, y, player);
    if (!result.ok) {
      return result;
    }

    if (Array.isArray(result.revealed)) {
      player.stats.revealed += result.revealed.length;
    }

    if (result.gameOver || result.victory) {
      this.markRoomFinished(room);
      revealAllMines(room.game);
    } else if (room.config.mode === "competitive") {
      const activePlayers = room.players.filter((item) => !item.eliminated);
      if (activePlayers.length === 1 && room.players.length > 1) {
        room.game.endTime = Date.now();
        room.game.winnerId = activePlayers[0].id;
        this.markRoomFinished(room);
        revealAllMines(room.game);
        result.victory = true;
      } else if (activePlayers.length === 0) {
        room.game.endTime = Date.now();
        this.markRoomFinished(room);
        revealAllMines(room.game);
        result.gameOver = true;
      }
    }

    return { ok: true, room, result };
  }

  chord(roomId, playerId, x, y) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "鎴块棿涓嶅瓨鍦?" };
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return { ok: false, message: "鐜╁涓嶅瓨鍦?" };
    }

    const result = chordReveal(room.game, x, y, player);
    if (!result.ok) {
      return result;
    }

    if (Array.isArray(result.revealed)) {
      player.stats.revealed += result.revealed.length;
    }

    if (result.gameOver || result.victory) {
      this.markRoomFinished(room);
      revealAllMines(room.game);
    } else if (room.config.mode === "competitive") {
      const activePlayers = room.players.filter((item) => !item.eliminated);
      if (activePlayers.length === 1 && room.players.length > 1) {
        room.game.endTime = Date.now();
        room.game.winnerId = activePlayers[0].id;
        this.markRoomFinished(room);
        revealAllMines(room.game);
        result.victory = true;
      } else if (activePlayers.length === 0) {
        room.game.endTime = Date.now();
        this.markRoomFinished(room);
        revealAllMines(room.game);
        result.gameOver = true;
      }
    }

    return { ok: true, room, result };
  }

  flag(roomId, playerId, x, y) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, message: "房间不存在" };
    }

    const player = room.players.find((item) => item.id === playerId);
    if (!player) {
      return { ok: false, message: "玩家不存在" };
    }

    const result = toggleFlag(room.game, x, y, player);
    if (!result.ok) {
      return result;
    }

    player.stats.flagsPlaced += result.flagged ? 1 : -1;
    return { ok: true, room, result };
  }

  destroyRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }

    for (const player of room.players) {
      this.playerRoomIndex.delete(player.id);
    }

    this.rooms.delete(roomId);
    return room;
  }

  cleanupExpiredRooms(now = Date.now()) {
    const expiredRooms = [];

    for (const room of this.rooms.values()) {
      if (room.status === GAME_STATUS.WAITING && room.waitingStartedAt) {
        if (now - room.waitingStartedAt < ROOM_WAIT_TIMEOUT_MS) {
          continue;
        }
      } else if (room.status === GAME_STATUS.FINISHED && room.finishedAt) {
        if (now - room.finishedAt < ROOM_FINISHED_RETENTION_MS) {
          continue;
        }
      } else {
        continue;
      }

      const expiredRoom = this.destroyRoom(room.id);
      if (expiredRoom) {
        expiredRooms.push(expiredRoom);
      }
    }

    return expiredRooms;
  }

  toRoomSummary(room) {
    return {
      id: room.id,
      name: room.name,
      hostId: room.hostId,
      hostName: room.players.find((item) => item.id === room.hostId)?.name || "未知",
      status: room.status,
      playerCount: room.players.length,
      config: room.config,
      createdAt: room.createdAt,
    };
  }

  toRoomState(room, playerId) {
    const revealMines = room.status === GAME_STATUS.FINISHED;

    return {
      id: room.id,
      name: room.name,
      hostId: room.hostId,
      selfId: playerId,
      status: room.status,
      config: room.config,
      players: room.players.map((player) => ({
        id: player.id,
        name: player.name,
        ready: player.ready,
        connected: player.connected,
        eliminated: player.eliminated,
        isHost: player.id === room.hostId,
        stats: player.stats,
      })),
      game: {
        status: room.game.status,
        board: serializeBoard(room.game.board, revealMines),
        startTime: room.game.startTime,
        endTime: room.game.endTime,
        winnerId: room.game.winnerId,
        loserIds: room.game.loserIds,
        safeCellsTotal: room.game.safeCellsTotal,
        revealedSafeCells: room.game.revealedSafeCells,
        remainingFlags: room.game.remainingFlags,
        minesPlaced: room.game.minesPlaced,
      },
    };
  }
}

module.exports = {
  RoomManager,
  createId,
};
