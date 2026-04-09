(function () {
  const { STORAGE_KEYS, createSocket, clearAuthSession } = window.MinesweeperSocket;
  const socket = createSocket();
  const params = new URLSearchParams(window.location.search);
  const requestedRoomId = params.get("room") || localStorage.getItem(STORAGE_KEYS.currentRoomId);
  const LANGUAGE_KEY = "ms-room-lang";
  const LONG_PRESS_MS = 420;
  const PRE_ACTIVATION_MOVE_PX = 14;
  const FLAG_TARGET_RADIUS = 34;

  const translations = {
    zh: {
      pageTitle: "联机扫雷房间",
      backToLobby: "返回大厅",
      connecting: "连接中",
      connected: "已连接",
      disconnected: "连接断开",
      roomFallback: "房间",
      waitingStatus: "等待房主开始",
      competitiveStatus: "竞速模式进行中，踩雷将个人出局。",
      cooperativeStatus: "协作模式进行中，踩雷将导致全队失败。",
      finishedWithWinner: "{name} 赢得了本局。",
      finishedNoWinner: "本局已结束。",
      selfEliminated: " 你已出局，等待房间结束。",
      cooperativeFailed: " 协作挑战失败。",
      copyRoomLink: "复制房间链接",
      linkCopied: "链接已复制",
      ready: "准备",
      cancelReady: "取消准备",
      startGame: "开始游戏",
      restart: "再来一局",
      leaveRoom: "退出房间",
      remainingFlags: "剩余旗子",
      revealedProgress: "已翻安全格",
      timer: "计时",
      players: "玩家列表",
      you: "你",
      host: "房主",
      online: "在线",
      offline: "离线",
      out: "已出局",
      notReady: "未准备",
      flags: "插旗",
      revealed: "翻开",
      roomMeta: "{width} x {height} / {mines} 雷 / {mode}",
      competitiveMode: "竞速模式",
      cooperativeMode: "协作模式",
      copyFailed: "复制房间链接失败",
      revealFailed: "翻格失败",
      flagFailed: "插旗失败",
      readyFailed: "更新准备状态失败",
      startFailed: "开始游戏失败",
      restartFailed: "重新开始失败",
      joinFailed: "无法加入房间",
      roomTimeout: "房间 5 分钟未开始，已自动销毁。",
      finishedRoomTimeout: "对局结束后保留了 5 分钟，房间现已自动销毁。",
      roomClosed: "房间已关闭。",
      langToggle: "English",
    },
    en: {
      pageTitle: "Minesweeper Room",
      backToLobby: "Back to Lobby",
      connecting: "Connecting",
      connected: "Connected",
      disconnected: "Disconnected",
      roomFallback: "Room",
      waitingStatus: "Waiting for host to start",
      competitiveStatus: "Competitive mode in progress. Hitting a mine knocks you out.",
      cooperativeStatus: "Co-op mode in progress. One mine ends the run for everyone.",
      finishedWithWinner: "{name} won the game.",
      finishedNoWinner: "Game finished.",
      selfEliminated: " You are out, waiting for the room to finish.",
      cooperativeFailed: " The co-op run failed.",
      copyRoomLink: "Copy Room Link",
      linkCopied: "Link Copied",
      ready: "Ready",
      cancelReady: "Cancel Ready",
      startGame: "Start Game",
      restart: "Restart",
      leaveRoom: "Leave Room",
      remainingFlags: "Remaining Flags",
      revealedProgress: "Safe Cells Revealed",
      timer: "Timer",
      players: "Players",
      you: "You",
      host: "Host",
      online: "Online",
      offline: "Offline",
      out: "Out",
      notReady: "Not ready",
      flags: "Flags",
      revealed: "Revealed",
      roomMeta: "{width} x {height} / {mines} mines / {mode}",
      competitiveMode: "competitive",
      cooperativeMode: "cooperative",
      copyFailed: "Failed to copy room link",
      revealFailed: "Failed to reveal cell",
      flagFailed: "Failed to place flag",
      readyFailed: "Failed to update ready state",
      startFailed: "Failed to start game",
      restartFailed: "Failed to restart game",
      joinFailed: "Unable to join room",
      roomTimeout: "Room expired after 5 minutes without starting.",
      finishedRoomTimeout: "Room auto-closed 5 minutes after the game ended.",
      roomClosed: "Room closed.",
      langToggle: "中文",
    },
  };

  const roomTitle = document.getElementById("roomTitle");
  const roomMeta = document.getElementById("roomMeta");
  const gameStatus = document.getElementById("gameStatus");
  const remainingFlagsLabel = document.getElementById("remainingFlagsLabel");
  const remainingFlags = document.getElementById("remainingFlags");
  const revealedProgressLabel = document.getElementById("revealedProgressLabel");
  const revealedProgress = document.getElementById("revealedProgress");
  const elapsedTimeLabel = document.getElementById("elapsedTimeLabel");
  const elapsedTime = document.getElementById("elapsedTime");
  const playersHeading = document.getElementById("playersHeading");
  const playerList = document.getElementById("playerList");
  const board = document.getElementById("board");
  const backLink = document.getElementById("backLink");
  const langToggleButton = document.getElementById("langToggleButton");
  const copyLinkButton = document.getElementById("copyLinkButton");
  const readyButton = document.getElementById("readyButton");
  const startButton = document.getElementById("startButton");
  const restartButton = document.getElementById("restartButton");
  const leaveButton = document.getElementById("leaveButton");
  const connectionState = document.getElementById("connectionState");
  const flagGesture = document.getElementById("flagGesture");
  const flagGestureTarget = document.getElementById("flagGestureTarget");
  const appVersion = document.getElementById("appVersion");

  let roomState = null;
  let timerId = null;
  let suppressReveal = null;
  let flagIntent = null;
  let currentLanguage = localStorage.getItem(LANGUAGE_KEY) === "en" ? "en" : "zh";

  if (!requestedRoomId) {
    window.location.href = "/";
  }

  function t(key, params = {}) {
    const template = translations[currentLanguage][key] || translations.zh[key] || key;
    return template.replace(/\{(\w+)\}/g, (_, token) => `${params[token] ?? ""}`);
  }

  function isAuthErrorMessage(message) {
    return [
      "未登录",
      "登录已失效",
      "登录已过期",
      "用户不存在",
    ].includes(message);
  }

  function showMessage(message) {
    window.alert(message);
  }

  async function loadAppVersion() {
    try {
      const response = await fetch("/api/app-meta");
      const result = await response.json();
      if (result?.ok && result.version) {
        appVersion.textContent =
          currentLanguage === "zh" ? `版本：${result.version}` : `Version: ${result.version}`;
      }
    } catch (error) {
      appVersion.textContent = currentLanguage === "zh" ? "版本：--" : "Version: --";
    }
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
    return roomState?.players.find((player) => player.id === playerId) || null;
  }

  function getRoomLink(roomId) {
    const url = new URL("/game.html", window.location.origin);
    url.searchParams.set("room", roomId);
    return url.toString();
  }

  async function writeClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const input = document.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "readonly");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    document.body.removeChild(input);
  }

  function getConnectionStatusKey() {
    return socket.connected ? "connected" : "connecting";
  }

  function setCopyButtonLabel(copied = false) {
    copyLinkButton.textContent = copied ? t("linkCopied") : t("copyRoomLink");
  }

  function updateStaticTexts() {
    document.title = t("pageTitle");
    document.documentElement.lang = currentLanguage === "zh" ? "zh-CN" : "en";
    backLink.textContent = t("backToLobby");
    connectionState.textContent = t(getConnectionStatusKey());
    remainingFlagsLabel.textContent = t("remainingFlags");
    revealedProgressLabel.textContent = t("revealedProgress");
    elapsedTimeLabel.textContent = t("timer");
    playersHeading.textContent = t("players");
    startButton.textContent = t("startGame");
    restartButton.textContent = t("restart");
    leaveButton.textContent = t("leaveRoom");
    langToggleButton.textContent = t("langToggle");
    setCopyButtonLabel(false);
    if (!appVersion.textContent || appVersion.textContent.endsWith("--")) {
      appVersion.textContent = currentLanguage === "zh" ? "版本：--" : "Version: --";
    } else {
      appVersion.textContent = appVersion.textContent.replace(/^版本：|^Version: /, currentLanguage === "zh" ? "版本：" : "Version: ");
    }
  }

  function updateStatus(room) {
    const self = getPlayer(room.selfId);
    const winner = getPlayer(room.game.winnerId);
    let text = t("waitingStatus");

    if (room.status === "playing") {
      text = room.config.mode === "competitive" ? t("competitiveStatus") : t("cooperativeStatus");
    } else if (room.status === "finished") {
      text = winner ? t("finishedWithWinner", { name: winner.name }) : t("finishedNoWinner");
    }

    if (self?.eliminated && room.status === "playing") {
      text += t("selfEliminated");
    } else if (room.status === "finished" && room.config.mode === "cooperative" && !room.game.winnerId) {
      text += t("cooperativeFailed");
    }

    gameStatus.textContent = text;
  }

  function renderPlayers(room) {
    playerList.innerHTML = "";
    room.players.forEach((player) => {
      const item = document.createElement("article");
      item.className = "player-item";
      const readyStatus = player.eliminated ? t("out") : player.ready ? t("ready") : t("notReady");
      item.innerHTML = `
        <strong>${player.name}${player.id === room.selfId ? ` (${t("you")})` : ""}${player.isHost ? ` · ${t("host")}` : ""}</strong>
        <span>
          ${player.connected ? t("online") : t("offline")} ·
          ${readyStatus} ·
          ${t("revealed")} ${player.stats.revealed} ·
          ${t("flags")} ${player.stats.flagsPlaced}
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
      return "F";
    }
    if (cell.isMine) {
      return "*";
    }
    if (cell.revealed && cell.adjacentMines > 0) {
      return String(cell.adjacentMines);
    }
    return "";
  }

  function isSuppressedCell(x, y) {
    return Boolean(
      suppressReveal &&
        suppressReveal.x === x &&
        suppressReveal.y === y &&
        suppressReveal.expiresAt > Date.now(),
    );
  }

  function consumeSuppressedCell(x, y) {
    if (!isSuppressedCell(x, y)) {
      return false;
    }

    suppressReveal = null;
    return true;
  }

  function hideFlagGesture() {
    if (flagIntent?.timerId) {
      window.clearTimeout(flagIntent.timerId);
    }

    flagIntent = null;
    flagGesture.classList.remove("visible");
    flagGestureTarget.classList.remove("active");
    flagGestureTarget.style.left = "";
    flagGestureTarget.style.top = "";
  }

  function positionFlagGesture(button) {
    const rect = button.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top - 28;
    flagGestureTarget.style.left = `${centerX}px`;
    flagGestureTarget.style.top = `${centerY}px`;
    return { x: centerX, y: centerY };
  }

  function updateFlagGestureHover(clientX, clientY) {
    if (!flagIntent?.active) {
      return false;
    }

    const dx = clientX - flagIntent.targetCenter.x;
    const dy = clientY - flagIntent.targetCenter.y;
    const isHovering = Math.hypot(dx, dy) <= FLAG_TARGET_RADIUS;
    flagIntent.isHoveringTarget = isHovering;
    flagGestureTarget.classList.toggle("active", isHovering);
    return isHovering;
  }

  function startFlagIntent(event, button, roomId, x, y) {
    if (event.button !== 0 || !roomState || roomState.status !== "playing") {
      return;
    }

    hideFlagGesture();
    flagIntent = {
      pointerId: event.pointerId,
      roomId,
      x,
      y,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      isHoveringTarget: false,
      timerId: window.setTimeout(() => {
        if (!flagIntent || flagIntent.pointerId !== event.pointerId) {
          return;
        }

        flagIntent.active = true;
        flagIntent.targetCenter = positionFlagGesture(button);
        flagGesture.classList.add("visible");
        updateFlagGestureHover(flagIntent.startX, flagIntent.startY);
      }, LONG_PRESS_MS),
    };
  }

  async function finishFlagIntent(clientX, clientY) {
    if (!flagIntent) {
      return;
    }

    const currentIntent = flagIntent;
    if (currentIntent.active) {
      updateFlagGestureHover(clientX, clientY);
      suppressReveal = {
        x: currentIntent.x,
        y: currentIntent.y,
        expiresAt: Date.now() + 800,
      };
    }

    hideFlagGesture();

    if (!currentIntent.active || !currentIntent.isHoveringTarget) {
      return;
    }

    const result = await withAck("toggle_flag", {
      roomId: currentIntent.roomId,
      x: currentIntent.x,
      y: currentIntent.y,
    });

    if (!result.ok) {
      showMessage(t("flagFailed"));
    }
  }

  function handleGlobalPointerMove(event) {
    if (!flagIntent || event.pointerId !== flagIntent.pointerId) {
      return;
    }

    if (!flagIntent.active) {
      const moved = Math.hypot(event.clientX - flagIntent.startX, event.clientY - flagIntent.startY);
      if (moved > PRE_ACTIVATION_MOVE_PX) {
        hideFlagGesture();
      }
      return;
    }

    updateFlagGestureHover(event.clientX, event.clientY);
  }

  function handleGlobalPointerEnd(event) {
    if (!flagIntent || event.pointerId !== flagIntent.pointerId) {
      return;
    }

    finishFlagIntent(event.clientX, event.clientY);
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

        button.addEventListener("click", async (event) => {
          if (consumeSuppressedCell(x, y)) {
            event.preventDefault();
            return;
          }

          if (cell.revealed) {
            event.preventDefault();
            return;
          }

          const result = await withAck("reveal_cell", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(t("revealFailed"));
          }
        });

        button.addEventListener("dblclick", async (event) => {
          event.preventDefault();
          hideFlagGesture();

          if (!cell.revealed || cell.adjacentMines <= 0) {
            return;
          }

          const result = await withAck("chord_reveal", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(result.message || t("revealFailed"));
          }
        });

        button.addEventListener("contextmenu", async (event) => {
          event.preventDefault();
          hideFlagGesture();
          const result = await withAck("toggle_flag", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(t("flagFailed"));
          }
        });

        button.addEventListener("pointerdown", (event) => {
          startFlagIntent(event, button, room.id, x, y);
        });

        board.appendChild(button);
      });
    });
  }

  function updateButtons(room) {
    const self = getPlayer(room.selfId);
    const isHost = self?.isHost;
    const isWaiting = room.status === "waiting";

    copyLinkButton.disabled = !room.id;
    readyButton.disabled = !self || !isWaiting;
    readyButton.textContent = self?.ready ? t("cancelReady") : t("ready");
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
    roomTitle.textContent = room.name || t("roomFallback");
    roomMeta.textContent = t("roomMeta", {
      width: room.config.width,
      height: room.config.height,
      mines: room.config.mines,
      mode: room.config.mode === "competitive" ? t("competitiveMode") : t("cooperativeMode"),
    });
    remainingFlags.textContent = String(room.game.remainingFlags);
    revealedProgress.textContent = `${room.game.revealedSafeCells} / ${room.game.safeCellsTotal}`;
    updateStatus(room);
    renderPlayers(room);
    renderBoard(room);
    updateButtons(room);
    syncTimer(room);
    setCopyButtonLabel(false);
  }

  function applyLanguage() {
    localStorage.setItem(LANGUAGE_KEY, currentLanguage);
    updateStaticTexts();
    if (roomState) {
      renderRoom(roomState);
    }
  }

  langToggleButton.addEventListener("click", () => {
    currentLanguage = currentLanguage === "zh" ? "en" : "zh";
    applyLanguage();
  });

  copyLinkButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    try {
      await writeClipboard(getRoomLink(roomState.id));
      setCopyButtonLabel(true);
      window.setTimeout(() => {
        if (roomState) {
          setCopyButtonLabel(false);
        }
      }, 1800);
    } catch (error) {
      showMessage(t("copyFailed"));
    }
  });

  readyButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const self = getPlayer(roomState.selfId);
    const result = await withAck("player_ready", { roomId: roomState.id, ready: !self.ready });
    if (!result.ok) {
      showMessage(t("readyFailed"));
    }
  });

  startButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const result = await withAck("start_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(t("startFailed"));
    }
  });

  restartButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const result = await withAck("restart_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(t("restartFailed"));
    }
  });

  leaveButton.addEventListener("click", async () => {
    hideFlagGesture();
    await withAck("leave_room", {});
    localStorage.removeItem(STORAGE_KEYS.currentRoomId);
    window.location.href = "/";
  });

  document.addEventListener("pointermove", handleGlobalPointerMove);
  document.addEventListener("pointerup", handleGlobalPointerEnd);
  document.addEventListener("pointercancel", handleGlobalPointerEnd);
  document.addEventListener("scroll", hideFlagGesture, true);

  socket.on("connect", async () => {
    connectionState.textContent = t("connected");
    const roomId = requestedRoomId || localStorage.getItem(STORAGE_KEYS.currentRoomId);
    if (!roomId) {
      window.location.href = "/";
      return;
    }

    const result = await withAck("join_room", {
      roomId,
      playerName: localStorage.getItem(STORAGE_KEYS.playerName) || "",
    });

    if (!result.ok) {
      window.setTimeout(() => {
        if (roomState?.id === roomId) {
          return;
        }

        showMessage(t("joinFailed"));
        window.location.href = "/";
      }, 250);
    }
  });

  socket.on("disconnect", () => {
    connectionState.textContent = t("disconnected");
    hideFlagGesture();
  });

  socket.on("connect_error", (error) => {
    hideFlagGesture();
    if (isAuthErrorMessage(error?.message)) {
      clearAuthSession();
      showMessage(error.message);
      window.location.href = "/";
      return;
    }

    connectionState.textContent = t("disconnected");
    showMessage(error?.message || t("joinFailed"));
  });

  socket.on("session", (session) => {
    localStorage.setItem(STORAGE_KEYS.playerId, session.id);
  });

  socket.on("room_state", (room) => {
    localStorage.setItem(STORAGE_KEYS.currentRoomId, room.id);
    renderRoom(room);
  });

  socket.on("room_closed", ({ roomId, reason }) => {
    if (!roomState || roomState.id !== roomId) {
      return;
    }

    hideFlagGesture();
    localStorage.removeItem(STORAGE_KEYS.currentRoomId);
    showMessage(
      reason === "timeout"
        ? t("roomTimeout")
        : reason === "finished_timeout"
          ? t("finishedRoomTimeout")
          : t("roomClosed"),
    );
    window.location.href = "/";
  });

  applyLanguage();
  loadAppVersion();
})();
