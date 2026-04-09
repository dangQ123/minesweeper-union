(function () {
  const STORAGE_KEYS = {
    playerId: "ms-player-id",
    playerName: "ms-player-name",
    currentRoomId: "ms-current-room-id",
  };

  function getPlayerName() {
    return localStorage.getItem(STORAGE_KEYS.playerName) || "";
  }

  function createSocket() {
    return io({
      autoConnect: true,
      auth: {
        playerId: localStorage.getItem(STORAGE_KEYS.playerId) || "",
        playerName: getPlayerName(),
      },
    });
  }

  window.MinesweeperSocket = {
    STORAGE_KEYS,
    createSocket,
    getPlayerName,
  };
})();
