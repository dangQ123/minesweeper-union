(function () {
  const { STORAGE_KEYS, createSocket, getAuthToken, getAuthUser, setAuthSession, clearAuthSession } =
    window.MinesweeperSocket;

  const authPanel = document.getElementById("authPanel");
  const accountPanel = document.getElementById("accountPanel");
  const appPanel = document.getElementById("appPanel");
  const authStatus = document.getElementById("authStatus");
  const sessionStatus = document.getElementById("sessionStatus");
  const usernameInput = document.getElementById("usernameInput");
  const passwordInput = document.getElementById("passwordInput");
  const registerButton = document.getElementById("registerButton");
  const loginButton = document.getElementById("loginButton");
  const logoutButton = document.getElementById("logoutButton");
  const currentUsername = document.getElementById("currentUsername");
  const loginExpiry = document.getElementById("loginExpiry");
  const appVersion = document.getElementById("appVersion");
  const roomNameInput = document.getElementById("roomName");
  const difficultyInput = document.getElementById("difficulty");
  const widthInput = document.getElementById("width");
  const heightInput = document.getElementById("height");
  const minesInput = document.getElementById("mines");
  const modeInput = document.getElementById("mode");
  const roomList = document.getElementById("roomList");
  const createRoomButton = document.getElementById("createRoomButton");
  const refreshButton = document.getElementById("refreshButton");

  const difficultyPresets = {
    beginner: { width: 9, height: 9, mines: 10 },
    intermediate: { width: 16, height: 16, mines: 40 },
    expert: { width: 30, height: 16, mines: 99 },
  };

  let socket = null;
  let loginExpiresAt = 0;
  let expiryTimerId = null;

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
        appVersion.textContent = `版本：${result.version}`;
      }
    } catch (error) {
      appVersion.textContent = "版本：--";
    }
  }

  function setAuthVisible(isLoggedIn) {
    authPanel.classList.toggle("hidden", isLoggedIn);
    accountPanel.classList.toggle("hidden", !isLoggedIn);
    appPanel.classList.toggle("hidden", !isLoggedIn);
  }

  function setAuthButtonsDisabled(disabled) {
    registerButton.disabled = disabled;
    loginButton.disabled = disabled;
  }

  function formatRemainingTime(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes} 分 ${String(seconds).padStart(2, "0")} 秒`;
  }

  function updateExpiryLabel() {
    if (!loginExpiresAt) {
      loginExpiry.textContent = "-";
      return;
    }

    const remaining = loginExpiresAt - Date.now();
    if (remaining <= 0) {
      handleExpiredSession();
      return;
    }

    loginExpiry.textContent = `剩余 ${formatRemainingTime(remaining)}`;
  }

  function startExpiryTimer() {
    window.clearInterval(expiryTimerId);
    updateExpiryLabel();
    expiryTimerId = window.setInterval(updateExpiryLabel, 1000);
  }

  function stopExpiryTimer() {
    window.clearInterval(expiryTimerId);
    expiryTimerId = null;
  }

  function disconnectSocket() {
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
  }

  function resetLobby() {
    roomList.innerHTML = '<div class="empty-state">登录后可查看房间列表。</div>';
    sessionStatus.textContent = "未连接";
  }

  function handleExpiredSession() {
    stopExpiryTimer();
    disconnectSocket();
    clearAuthSession();
    loginExpiresAt = 0;
    currentUsername.textContent = "-";
    loginExpiry.textContent = "登录已过期";
    authStatus.textContent = "登录已过期";
    setAuthVisible(false);
    resetLobby();
    showMessage("登录已过期，请重新登录。");
  }

  async function apiRequest(url, options = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };

    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const data = await response.json().catch(() => ({ ok: false, message: "请求失败" }));
    if (!response.ok) {
      throw new Error(data.message || "请求失败");
    }
    return data;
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

  function navigateToRoom(roomId) {
    localStorage.setItem(STORAGE_KEYS.currentRoomId, roomId);
    window.location.href = `/game.html?room=${encodeURIComponent(roomId)}`;
  }

  function withAck(event, payload) {
    return new Promise((resolve) => {
      socket.emit(event, payload, resolve);
    });
  }

  function renderRooms(rooms) {
    if (!rooms.length) {
      roomList.innerHTML = '<div class="empty-state">当前没有房间，创建一个开始游戏吧。</div>';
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

        const statusLabel =
          room.status === "waiting" ? "等待中" : room.status === "playing" ? "进行中" : "已结束";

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
            <span>状态：${statusLabel}</span>
          </div>
        `;

        const joinButton = item.querySelector("button");
        joinButton.disabled = room.status !== "waiting";
        joinButton.addEventListener("click", async () => {
          const result = await withAck("join_room", { roomId: room.id });
          if (!result.ok) {
            showMessage(result.message || "加入房间失败");
            return;
          }
          navigateToRoom(room.id);
        });

        roomList.appendChild(item);
      });
  }

  function connectSocket() {
    disconnectSocket();
    socket = createSocket();

    socket.on("connect", () => {
      sessionStatus.textContent = "已连接";
    });

    socket.on("disconnect", () => {
      sessionStatus.textContent = "连接断开";
    });

    socket.on("connect_error", (error) => {
      if (isAuthErrorMessage(error?.message)) {
        handleExpiredSession();
        return;
      }

      sessionStatus.textContent = "连接失败";
      showMessage(error?.message || "连接服务器失败，请稍后重试。");
    });

    socket.on("session", (session) => {
      localStorage.setItem(STORAGE_KEYS.playerId, session.id);
    });

    socket.on("room_list", renderRooms);
  }

  async function loadCurrentUser() {
    const token = getAuthToken();
    if (!token) {
      setAuthVisible(false);
      authStatus.textContent = "未登录";
      resetLobby();
      return;
    }

    try {
      const result = await apiRequest("/api/me", { method: "GET" });
      currentUsername.textContent = result.user.username;
      usernameInput.value = result.user.username;
      loginExpiresAt = result.expiresAt;
      authStatus.textContent = "已登录";
      setAuthVisible(true);
      startExpiryTimer();
      connectSocket();
    } catch (error) {
      clearAuthSession();
      setAuthVisible(false);
      authStatus.textContent = "未登录";
      resetLobby();
    }
  }

  async function submitAuth(url) {
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!username || !password) {
      showMessage("请输入用户名和密码。");
      return;
    }

    try {
      setAuthButtonsDisabled(true);
      const result = await apiRequest(url, {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });

      setAuthSession({ token: result.token, username: result.user.username });
      passwordInput.value = "";
      loginExpiresAt = Date.now() + result.expiresInMs;
      currentUsername.textContent = result.user.username;
      authStatus.textContent = "已登录";
      setAuthVisible(true);
      startExpiryTimer();
      connectSocket();
      showMessage(url.includes("register") ? "注册成功，已自动登录。" : "登录成功。");
    } catch (error) {
      showMessage(error.message || "操作失败");
    } finally {
      setAuthButtonsDisabled(false);
    }
  }

  registerButton.addEventListener("click", () => submitAuth("/api/register"));
  loginButton.addEventListener("click", () => submitAuth("/api/login"));

  logoutButton.addEventListener("click", () => {
    stopExpiryTimer();
    disconnectSocket();
    clearAuthSession();
    loginExpiresAt = 0;
    currentUsername.textContent = "-";
    authStatus.textContent = "未登录";
    setAuthVisible(false);
    resetLobby();
  });

  refreshButton.addEventListener("click", () => {
    if (socket?.connected) {
      socket.emit("lobby_sync");
    }
  });

  difficultyInput.addEventListener("change", syncDifficultyFields);

  createRoomButton.addEventListener("click", async () => {
    if (!socket?.connected) {
      showMessage("当前未连接到服务器，请稍后重试。");
      return;
    }

    const result = await withAck("create_room", {
      roomName: roomNameInput.value.trim(),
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

  syncDifficultyFields();
  resetLobby();
  currentUsername.textContent = getAuthUser() || "-";
  loadAppVersion();
  loadCurrentUser();
})();
