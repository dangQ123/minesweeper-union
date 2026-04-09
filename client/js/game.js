(function () {
  const { STORAGE_KEYS, createSocket } = window.MinesweeperSocket;
  const socket = createSocket();
  const params = new URLSearchParams(window.location.search);
  const requestedRoomId = params.get("room") || localStorage.getItem(STORAGE_KEYS.currentRoomId);
  const LONG_PRESS_MS = 420;
  const PRE_ACTIVATION_MOVE_PX = 14;
  const FLAG_TARGET_RADIUS = 34;

  const roomTitle = document.getElementById("roomTitle");
  const roomMeta = document.getElementById("roomMeta");
  const gameStatus = document.getElementById("gameStatus");
  const remainingFlags = document.getElementById("remainingFlags");
  const revealedProgress = document.getElementById("revealedProgress");
  const elapsedTime = document.getElementById("elapsedTime");
  const playerList = document.getElementById("playerList");
  const board = document.getElementById("board");
  const copyLinkButton = document.getElementById("copyLinkButton");
  const readyButton = document.getElementById("readyButton");
  const startButton = document.getElementById("startButton");
  const restartButton = document.getElementById("restartButton");
  const leaveButton = document.getElementById("leaveButton");
  const connectionState = document.getElementById("connectionState");
  const flagGesture = document.getElementById("flagGesture");
  const flagGestureTarget = document.getElementById("flagGestureTarget");

  let roomState = null;
  let timerId = null;
  let suppressReveal = null;
  let flagIntent = null;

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

  function setCopyButtonLabel(label) {
    copyLinkButton.textContent = label;
  }

  function updateStatus(room) {
    const self = getPlayer(room.selfId);
    const winner = getPlayer(room.game.winnerId);
    let text = "Waiting for host to start";

    if (room.status === "playing") {
      text =
        room.config.mode === "competitive"
          ? "Competitive mode in progress. Hitting a mine knocks you out."
          : "Co-op mode in progress. One mine ends the run for everyone.";
    } else if (room.status === "finished") {
      text = winner ? `${winner.name} won the game.` : "Game finished.";
    }

    if (self?.eliminated && room.status === "playing") {
      text += " You are out, waiting for the room to finish.";
    } else if (room.status === "finished" && room.config.mode === "cooperative" && !room.game.winnerId) {
      text += " The co-op run failed.";
    }

    gameStatus.textContent = text;
  }

  function renderPlayers(room) {
    playerList.innerHTML = "";
    room.players.forEach((player) => {
      const item = document.createElement("article");
      item.className = "player-item";
      const status = player.eliminated ? "Out" : player.ready ? "Ready" : "Not ready";
      item.innerHTML = `
        <strong>${player.name}${player.id === room.selfId ? " (You)" : ""}${player.isHost ? " · Host" : ""}</strong>
        <span>
          ${player.connected ? "Online" : "Offline"} ·
          ${status} ·
          Revealed ${player.stats.revealed} ·
          Flags ${player.stats.flagsPlaced}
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
      showMessage(result.message || "Failed to place flag");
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

          const result = await withAck("reveal_cell", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(result.message || "Failed to reveal cell");
          }
        });

        button.addEventListener("contextmenu", async (event) => {
          event.preventDefault();
          hideFlagGesture();
          const result = await withAck("toggle_flag", { roomId: room.id, x, y });
          if (!result.ok) {
            showMessage(result.message || "Failed to place flag");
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
    readyButton.textContent = self?.ready ? "Cancel Ready" : "Ready";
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
    roomMeta.textContent = `${room.config.width} x ${room.config.height} / ${room.config.mines} mines / ${
      room.config.mode === "competitive" ? "competitive" : "cooperative"
    }`;
    remainingFlags.textContent = String(room.game.remainingFlags);
    revealedProgress.textContent = `${room.game.revealedSafeCells} / ${room.game.safeCellsTotal}`;
    updateStatus(room);
    renderPlayers(room);
    renderBoard(room);
    updateButtons(room);
    syncTimer(room);
    setCopyButtonLabel("Copy Room Link");
  }

  copyLinkButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    try {
      await writeClipboard(getRoomLink(roomState.id));
      setCopyButtonLabel("Link Copied");
      window.setTimeout(() => {
        if (roomState) {
          setCopyButtonLabel("Copy Room Link");
        }
      }, 1800);
    } catch (error) {
      showMessage("Failed to copy room link");
    }
  });

  readyButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const self = getPlayer(roomState.selfId);
    const result = await withAck("player_ready", { roomId: roomState.id, ready: !self.ready });
    if (!result.ok) {
      showMessage(result.message || "Failed to update ready state");
    }
  });

  startButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const result = await withAck("start_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(result.message || "Failed to start game");
    }
  });

  restartButton.addEventListener("click", async () => {
    if (!roomState) {
      return;
    }

    const result = await withAck("restart_game", { roomId: roomState.id });
    if (!result.ok) {
      showMessage(result.message || "Failed to restart game");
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
    connectionState.textContent = "Connected";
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

        showMessage(result.message || "Unable to join room");
        window.location.href = "/";
      }, 250);
    }
  });

  socket.on("disconnect", () => {
    connectionState.textContent = "Disconnected";
    hideFlagGesture();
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
    showMessage(reason === "timeout" ? "Room expired after 5 minutes without starting." : "Room closed.");
    window.location.href = "/";
  });
})();
