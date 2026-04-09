(function () {
  const STORAGE_KEYS = {
    authToken: "ms-auth-token",
    authUser: "ms-auth-user",
    playerId: "ms-player-id",
    playerName: "ms-player-name",
    currentRoomId: "ms-current-room-id",
  };

  function getAuthToken() {
    return localStorage.getItem(STORAGE_KEYS.authToken) || "";
  }

  function setAuthSession({ token, username }) {
    localStorage.setItem(STORAGE_KEYS.authToken, token);
    localStorage.setItem(STORAGE_KEYS.authUser, username);
    localStorage.setItem(STORAGE_KEYS.playerName, username);
  }

  function clearAuthSession() {
    localStorage.removeItem(STORAGE_KEYS.authToken);
    localStorage.removeItem(STORAGE_KEYS.authUser);
    localStorage.removeItem(STORAGE_KEYS.playerId);
    localStorage.removeItem(STORAGE_KEYS.playerName);
    localStorage.removeItem(STORAGE_KEYS.currentRoomId);
  }

  function getAuthUser() {
    return localStorage.getItem(STORAGE_KEYS.authUser) || "";
  }

  function createSocket() {
    return io({
      autoConnect: true,
      auth: {
        authToken: getAuthToken(),
      },
    });
  }

  window.MinesweeperSocket = {
    STORAGE_KEYS,
    createSocket,
    getAuthToken,
    getAuthUser,
    setAuthSession,
    clearAuthSession,
  };
})();
