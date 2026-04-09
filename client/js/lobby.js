(function () {
  const { STORAGE_KEYS, createSocket, getPlayerName } = window.MinesweeperSocket;
  const socket = createSocket();

  const playerNameInput = document.getElementById("playerName");
  const roomNameInput = document.getElementById("roomName");
  const difficultyInput = document.getElementById("difficulty");
  const widthInput = document.getElementById("width");
  const heightInput = document.getElementById("height");
  const minesInput = document.getElementById("mines");
  const modeInput = document.getElementById("mode");
  const roomList = document.getElementById("roomList");
  const sessionStatus = document.getElementById("sessionStatus");
  const saveProfileButton = document.getElementById("saveProfileButton");
  const createRoomButton = document.getElementById("createRoomButton");
  const refreshButton = document.getElementById("refreshButton");
  const difficultyPresets = {
    beginner: { width: 9, height: 9, mines: 10 },
    intermediate: { width: 16, height: 16, mines: 40 },
    expert: { width: 30, height: 16, mines: 99 },
  };

  playerNameInput.value = getPlayerName();

  function showMessage(message) {
    window.alert(message);
  }

  function saveProfile() {
    const playerName = playerNameInput.value.trim() || `玩家-${Math.random().toString(16).slice(-4)}`;
    localStorage.setItem(STORAGE_KEYS.playerName, playerName);
    showMessage("昵称已保存，重新连接后生效。");
  }

  function navigateToRoom(roomId) {
    localStorage.setItem(STORAGE_KEYS.currentRoomId, roomId);
    window.location.href = `/game.html?room=${encodeURIComponent(roomId)}`;
  }

  function withAck(event, payload) {
    return new Promise((resolve) => {
      socket.emit(event, payload, resolve);
    });
  }

  function syncDifficultyFields() {
    const preset = difficultyPresets[difficultyInput.value];
    const isCustom = difficultyInput.value === "custom";

    widthInput.disabled = !isCustom;
    heightInput.disabled = !isCustom;
    minesInput.disabled = !isCustom;

    if (preset) {
      widthInput.value = preset.width;
      heightInput.value = preset.height;
      minesInput.value = preset.mines;
    }
  }

  function renderRooms(rooms) {
    if (!rooms.length) {
      roomList.innerHTML = '<div class="empty-state">当前没有房间，创建一个开始游戏。</div>';
      return;
    }

    roomList.innerHTML = "";
    rooms
      .sort((left, right) => right.createdAt - left.createdAt)
      .forEach((room) => {
        const difficultyLabel =
          room.config.difficulty === "beginner"
            ? "初级"
            : room.config.difficulty === "intermediate"
              ? "中级"
              : room.config.difficulty === "expert"
                ? "高级"
                : "自定义";
        const item = document.createElement("article");
        item.className = "room-item";
        item.innerHTML = `
          <div class="room-topline">
            <div class="room-name">${room.name}</div>
            <button class="primary-button" type="button">加入房间</button>
          </div>
          <div class="room-meta">
            <span>房主：${room.hostName}</span>
            <span>人数：${room.playerCount}</span>
            <span>难度：${difficultyLabel}</span>
            <span>配置：${room.config.width} x ${room.config.height} / ${room.config.mines} 雷</span>
            <span>模式：${room.config.mode === "competitive" ? "竞速" : "协作"}</span>
            <span>状态：${room.status === "waiting" ? "等待中" : room.status === "playing" ? "进行中" : "已结束"}</span>
          </div>
        `;

        const joinButton = item.querySelector("button");
        joinButton.disabled = room.status !== "waiting";
        joinButton.addEventListener("click", async () => {
          const playerName = playerNameInput.value.trim() || getPlayerName();
          if (!playerName) {
            showMessage("请先输入昵称");
            return;
          }
          localStorage.setItem(STORAGE_KEYS.playerName, playerName);
          const result = await withAck("join_room", { roomId: room.id, playerName });
          if (!result.ok) {
            showMessage(result.message || "加入房间失败");
            return;
          }
          navigateToRoom(room.id);
        });

        roomList.appendChild(item);
      });
  }

  saveProfileButton.addEventListener("click", saveProfile);
  refreshButton.addEventListener("click", () => socket.emit("lobby_sync"));
  difficultyInput.addEventListener("change", syncDifficultyFields);

  createRoomButton.addEventListener("click", async () => {
    const playerName = playerNameInput.value.trim();
    if (!playerName) {
      showMessage("请先输入昵称");
      return;
    }

    localStorage.setItem(STORAGE_KEYS.playerName, playerName);
    socket.auth.playerName = playerName;

    const result = await withAck("create_room", {
      roomName: roomNameInput.value.trim(),
      playerName,
      config: {
        difficulty: difficultyInput.value,
        width: Number(widthInput.value),
        height: Number(heightInput.value),
        mines: Number(minesInput.value),
        mode: modeInput.value,
      },
    });

    if (!result.ok) {
      showMessage(result.message || "创建房间失败");
      return;
    }

    navigateToRoom(result.roomId);
  });

  socket.on("connect", () => {
    sessionStatus.textContent = "已连接";
  });

  socket.on("disconnect", () => {
    sessionStatus.textContent = "连接断开";
  });

  socket.on("session", (session) => {
    localStorage.setItem(STORAGE_KEYS.playerId, session.id);
    if (!getPlayerName()) {
      playerNameInput.value = session.name;
      localStorage.setItem(STORAGE_KEYS.playerName, session.name);
    }
  });

  socket.on("room_list", renderRooms);

  syncDifficultyFields();
})();
