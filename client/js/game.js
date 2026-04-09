(function () {
  const { STORAGE_KEYS, createSocket } = window.MinesweeperSocket;
  const socket = createSocket();
  const params = new URLSearchParams(window.location.search);
  const requestedRoomId = params.get("room") || localStorage.getItem(STORAGE_KEYS.currentRoomId);

  const roomTitle = document.getElementById("roomTitle");
  const roomMeta = document.getElementById("roomMeta");
  const gameStatus = document.getElementById("gameStatus");
  const remainingFlags = document.getElementById("remainingFlags");
  const revealedProgress = document.getElementById("revealedProgress");
  const elapsedTime = document.getElementById("elapsedTime");
  const playerList = document.getElementById("playerList");
  const board = document.getElementById("board");
  const readyButton = document.getElementById("readyButton");
  const startButton = document.getElementById("startButton");
  const restartButton = document.getElementById("restartButton");
  const leaveButton = document.getElementById("leaveButton");
  const connectionState = document.getElementById("connectionState");

  let roomState = null;
  let timerId = null;

  if (!requestedRoomId) {
    window.location.href = "/";
  }

  function showMessage(message) {
    window.alert(message);
  }

  function withAck(event, payload) {
    return new Promise((resolve) => {
      socket.emit(event, payload, resolve);
    });
  }

  function formatDuration(room) {
    const start = room.game.startTime;
    if (!start) {
      return "00:00";
    }

    const end = room.game.endTime || Date.now();
    const seconds = Math.max(0, Math.floor((end - start) / 1000));
    const minutesPart = String(Math.floor(seconds / 60)).padStart(2, "0");
    const secondsPart = String(seconds % 60).padStart(2, "0");
    return `${minutesPart}:${secondsPart}`;
  }

  function getPlayer(playerId) {
    return roomState?.players.find((player) => player.id === playerId);
  }

  function updateStatus(room) {
    const self = getPlayer(room.selfId);
    const winner = getPlayer(room.game.winnerId);
    const base =
      room.status === "waiting"
        ? "等待房主开始。"
        : room.status === "playing"
          ? room.config.mode === "competitive"
            ? "竞速模式进行中，踩雷将个人出局。"
            : "协作模式进行中，踩雷将导致全队失败。"
          : room.game.winnerId
            ? `游戏结束，${winner?.name || "玩家"} 获胜。`
            : "游戏结束。";

    let suffix = "";
    if (self?.eliminated && room.status === "playing") {
      suffix = " 你已出局，等待其他玩家结束本局。";
    }
    if (room.status === "finished" && room.config.mode === "cooperative" && !room.game.winnerId) {
      suffix = " 协作挑战失败。";
    }

    gameStatus.textContent = base + suffix;
  }

  function renderPlayers(room) {
    playerList.innerHTML = "";
    room.players.forEach((player) => {
      const item = document.createElement("article");
      item.className = "player-item";
      item.innerHTML = `
        <strong>${player.name}${player.id === room.selfId ? "（你）" : ""}${player.isHost ? " · 房主" : ""}</strong>
        <span>
          ${player.connected ? "在线" : "离线"} ·
          ${player.eliminated ? "已出局" : player.ready ? "已准备" : "未准备"} ·
          翻开 ${player.stats.revealed} 格 · 插旗 ${player.stats.flagsPlaced}
        </span>
      `;
      playerList.appendChild(item);
    });
  }

  function getCellContent(cell) {
    if (cell.exploded) {
      return "X";
    }
    if (cell.flagged && !cell.revealed) {
      return "⚑";
    }
    if (cell.isMine) {
      return "✹";
    }
    if (cell.revealed && cell.adjacentMines > 0) {
      return String(cell.adjacentMines);
    }
    return "";
  }

  function renderBoard(room) {
    const rows = room.game.board;
    if (!rows.length) {
      board.innerHTML = "";
      return;
    }

    board.style.gridTemplateColumns = `repeat(${rows[0].length}, 34px)`;
    board.innerHTML = "";

    rows.forEach((row, y) => {
      row.forEach((cell, x) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cell";
        if (cell.revealed) {
          button.classList.add("revealed");
        }
        if (cell.flagged) {
          button.classList.add("flagged");
        }
        if (cell.isMine) {
          button.classList.add("mine");
        }
        if (cell.exploded) {
          button.classList.add("exploded");
        }
        if (cell.revealed && cell.adjacentMines > 0) {
          button.classList.add(`n${cell.adjacentMines}`);
        }

        button.textContent = getCellContent(cell);
        button.disabled = room.status !== "playing";
        button.addEventListener("click", async () => {
          const result = await withAck("reveal_cell", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(result.message || "翻格失败");
          }
        });
        button.addEventListener("contextmenu", async (event) => {
          event.preventDefault();
          const result = await withAck("toggle_flag", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(result.message || "插旗失败");
          }
        });
        board.appendChild(button);
      });
    });
  }

  function updateButtons(room) {
    const self = getPlayer(room.selfId);
    const isHost = self?.isHost;
    const isWaiting = room.status === "waiting";
    readyButton.disabled = !self || !isWaiting;
    readyButton.textContent = self?.ready ? "取消准备" : "准备";
    startButton.disabled = !isHost || !isWaiting;
    restartButton.disabled = !isHost || room.status !== "finished";
  }

  function refreshTimer(room) {
    elapsedTime.textContent = formatDuration(room);
  }

  function syncTimer(room) {
    window.clearInterval(timerId);
    refreshTimer(room);
    if (room.status === "playing" && room.game.startTime) {
      timerId = window.setInterval(() => refreshTimer(roomState), 1000);
    }
  }

  function renderRoom(room) {
    roomState = room;
    roomTitle.textContent = room.name;
    roomMeta.textContent = `${room.config.width} x ${room.config.height} / ${room.config.mines} 雷 / ${
      room.config.mode === "competitive" ? "竞速模式" : "协作模式"
    }`;
    remainingFlags.textContent = String(room.game.remainingFlags);
    revealedProgress.textContent = `${room.game.revealedSafeCells} / ${room.game.safeCellsTotal}`;
    updateStatus(room);
    renderPlayers(room);
    renderBoard(room);
    updateButtons(room);
    syncTimer(room);
  }

  readyButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }
    const self = getPlayer(roomState.selfId);
    const result = await withAck("player_ready", { roomId: roomState.id, ready: !self.ready });
    if (!result.ok) {
      showMessage(result.message || "更新准备状态失败");
    }
  });

  startButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }
    const result = await withAck("start_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(result.message || "开始失败");
    }
  });

  restartButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }
    const result = await withAck("restart_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(result.message || "重开失败");
    }
  });

  leaveButton.addEventListener("click", async () => {
    await withAck("leave_room", {});
    localStorage.removeItem(STORAGE_KEYS.currentRoomId);
    window.location.href = "/";
  });

  socket.on("connect", async () => {
    connectionState.textContent = "已连接";
    const roomId = requestedRoomId || localStorage.getItem(STORAGE_KEYS.currentRoomId);
    if (!roomId) {
      window.location.href = "/";
      return;
    }

    const result = await withAck("join_room", {
      roomId,
      playerName: localStorage.getItem(STORAGE_KEYS.playerName) || "",
    });
    if (!result.ok && result.message !== "游戏进行中，无法加入") {
      showMessage(result.message || "无法进入房间");
      window.location.href = "/";
    }
  });

  socket.on("disconnect", () => {
    connectionState.textContent = "连接断开";
  });

  socket.on("session", (session) => {
    localStorage.setItem(STORAGE_KEYS.playerId, session.id);
  });

  socket.on("room_state", (room) => {
    localStorage.setItem(STORAGE_KEYS.currentRoomId, room.id);
    renderRoom(room);
  });
})();
