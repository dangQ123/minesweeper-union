const GAME_STATUS = {
  WAITING: "waiting",
  PLAYING: "playing",
  FINISHED: "finished",
};

function createCell() {
  return {
    isMine: false,
    adjacentMines: 0,
    revealed: false,
    flagged: false,
    revealedBy: null,
    exploded: false,
  };
}

function clampConfig(config = {}) {
  const difficulty = String(config.difficulty || "beginner");
  const presets = {
    beginner: { width: 9, height: 9, mines: 10 },
    intermediate: { width: 16, height: 16, mines: 40 },
    expert: { width: 30, height: 16, mines: 99 },
  };
  const preset = presets[difficulty];
  const widthSource = preset ? preset.width : Number(config.width) || 9;
  const heightSource = preset ? preset.height : Number(config.height) || 9;
  const minesSource = preset ? preset.mines : Number(config.mines) || 10;
  const width = Math.min(30, Math.max(8, widthSource));
  const height = Math.min(24, Math.max(8, heightSource));
  const maxMines = Math.max(10, Math.floor(width * height * 0.35));
  const mines = Math.min(maxMines, Math.max(10, minesSource));
  const mode = config.mode === "competitive" ? "competitive" : "cooperative";

  return {
    difficulty: preset ? difficulty : "custom",
    width,
    height,
    mines,
    mode,
  };
}

function createBoard(width, height) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => createCell()),
  );
}

function getNeighbors(x, y, width, height) {
  const positions = [];

  for (let deltaY = -1; deltaY <= 1; deltaY += 1) {
    for (let deltaX = -1; deltaX <= 1; deltaX += 1) {
      if (deltaX === 0 && deltaY === 0) {
        continue;
      }

      const nextX = x + deltaX;
      const nextY = y + deltaY;
      if (nextX >= 0 && nextX < width && nextY >= 0 && nextY < height) {
        positions.push({ x: nextX, y: nextY });
      }
    }
  }

  return positions;
}

function randomizeMines(board, safeX, safeY, mineCount) {
  const height = board.length;
  const width = board[0].length;
  const forbidden = new Set(
    [{ x: safeX, y: safeY }, ...getNeighbors(safeX, safeY, width, height)].map(
      ({ x, y }) => `${x}:${y}`,
    ),
  );

  const available = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!forbidden.has(`${x}:${y}`)) {
        available.push({ x, y });
      }
    }
  }

  for (let index = available.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [available[index], available[swapIndex]] = [available[swapIndex], available[index]];
  }

  const placementCount = Math.min(mineCount, available.length);
  for (let index = 0; index < placementCount; index += 1) {
    const { x, y } = available[index];
    board[y][x].isMine = true;
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (board[y][x].isMine) {
        continue;
      }

      board[y][x].adjacentMines = getNeighbors(x, y, width, height).filter(
        ({ x: nextX, y: nextY }) => board[nextY][nextX].isMine,
      ).length;
    }
  }
}

function serializeBoard(board, revealMines = false) {
  return board.map((row) =>
    row.map((cell) => ({
      revealed: cell.revealed,
      flagged: cell.flagged,
      adjacentMines: cell.revealed || revealMines ? cell.adjacentMines : null,
      isMine: revealMines && cell.isMine,
      exploded: cell.exploded,
      revealedBy: cell.revealedBy,
    })),
  );
}

function createGameState(config) {
  const normalizedConfig = clampConfig(config);

  return {
    status: GAME_STATUS.WAITING,
    config: normalizedConfig,
    board: createBoard(normalizedConfig.width, normalizedConfig.height),
    minesPlaced: false,
    startTime: null,
    endTime: null,
    winnerId: null,
    loserIds: [],
    safeCellsTotal: normalizedConfig.width * normalizedConfig.height - normalizedConfig.mines,
    revealedSafeCells: 0,
    remainingFlags: normalizedConfig.mines,
    lastAction: null,
  };
}

function floodReveal(state, startX, startY, playerId) {
  const queue = [{ x: startX, y: startY }];
  const touched = [];

  while (queue.length > 0) {
    const { x, y } = queue.shift();
    const cell = state.board[y][x];

    if (cell.revealed || cell.flagged) {
      continue;
    }

    cell.revealed = true;
    cell.revealedBy = playerId;
    touched.push({ x, y, adjacentMines: cell.adjacentMines });

    if (!cell.isMine) {
      state.revealedSafeCells += 1;
    }

    if (cell.adjacentMines !== 0) {
      continue;
    }

    for (const neighbor of getNeighbors(x, y, state.config.width, state.config.height)) {
      const target = state.board[neighbor.y][neighbor.x];
      if (!target.revealed && !target.flagged && !target.isMine) {
        queue.push(neighbor);
      }
    }
  }

  return touched;
}

function revealSingleCell(state, cell, x, y, player) {
  if (cell.isMine) {
    cell.revealed = true;
    cell.exploded = true;
    cell.revealedBy = player.id;
    return {
      ok: true,
      hitMine: true,
      exploded: { x, y },
      revealed: [],
    };
  }

  return {
    ok: true,
    revealed: floodReveal(state, x, y, player.id),
  };
}

function revealCell(state, x, y, player) {
  if (state.status !== GAME_STATUS.PLAYING) {
    return { ok: false, message: "游戏未开始" };
  }

  const cell = state.board[y]?.[x];
  if (!cell) {
    return { ok: false, message: "无效坐标" };
  }

  if (player.eliminated) {
    return { ok: false, message: "你已出局" };
  }

  if (cell.revealed || cell.flagged) {
    return { ok: false, message: "该格子不可翻开" };
  }

  if (!state.minesPlaced) {
    randomizeMines(state.board, x, y, state.config.mines);
    state.minesPlaced = true;
    state.startTime = Date.now();
  }

  const singleReveal = revealSingleCell(state, cell, x, y, player);
  const revealed = singleReveal.revealed;
  state.lastAction = { type: "reveal", playerId: player.id, x, y };

  if (singleReveal.hitMine) {
    if (state.config.mode === "cooperative") {
      state.status = GAME_STATUS.FINISHED;
      state.endTime = Date.now();
      return { ok: true, hitMine: true, gameOver: true, exploded: singleReveal.exploded };
    }

    player.eliminated = true;
    state.loserIds = Array.from(new Set([...state.loserIds, player.id]));
    return { ok: true, hitMine: true, playerOut: true, exploded: singleReveal.exploded };
  }

  if (state.revealedSafeCells >= state.safeCellsTotal) {
    state.status = GAME_STATUS.FINISHED;
    state.endTime = Date.now();
    state.winnerId = player.id;
    return { ok: true, revealed, victory: true };
  }

  return { ok: true, revealed };
}

function chordReveal(state, x, y, player) {
  if (state.status !== GAME_STATUS.PLAYING) {
    return { ok: false, message: "Game has not started" };
  }

  const cell = state.board[y]?.[x];
  if (!cell) {
    return { ok: false, message: "Invalid coordinates" };
  }

  if (player.eliminated) {
    return { ok: false, message: "Player already eliminated" };
  }

  if (!cell.revealed || cell.adjacentMines <= 0) {
    return { ok: false, message: "Cell cannot use chord reveal" };
  }

  const neighbors = getNeighbors(x, y, state.config.width, state.config.height);
  const flaggedCount = neighbors.filter(
    ({ x: nextX, y: nextY }) => state.board[nextY][nextX].flagged,
  ).length;
  if (flaggedCount !== cell.adjacentMines) {
    return { ok: false, message: "Flag count does not match the number" };
  }

  const candidates = neighbors.filter(({ x: nextX, y: nextY }) => {
    const target = state.board[nextY][nextX];
    return !target.revealed && !target.flagged;
  });

  if (!candidates.length) {
    return { ok: false, message: "No neighboring cells to reveal" };
  }

  const revealed = [];
  let exploded = null;

  for (const candidate of candidates) {
    const target = state.board[candidate.y][candidate.x];
    const result = revealSingleCell(state, target, candidate.x, candidate.y, player);

    if (Array.isArray(result.revealed) && result.revealed.length) {
      revealed.push(...result.revealed);
    }

    if (result.hitMine) {
      exploded = result.exploded;
      break;
    }
  }

  state.lastAction = { type: "chord", playerId: player.id, x, y };

  if (exploded) {
    if (state.config.mode === "cooperative") {
      state.status = GAME_STATUS.FINISHED;
      state.endTime = Date.now();
      return { ok: true, hitMine: true, gameOver: true, exploded, revealed };
    }

    player.eliminated = true;
    state.loserIds = Array.from(new Set([...state.loserIds, player.id]));
    return { ok: true, hitMine: true, playerOut: true, exploded, revealed };
  }

  if (state.revealedSafeCells >= state.safeCellsTotal) {
    state.status = GAME_STATUS.FINISHED;
    state.endTime = Date.now();
    state.winnerId = player.id;
    return { ok: true, revealed, victory: true };
  }

  return { ok: true, revealed };
}

function toggleFlag(state, x, y, player) {
  if (state.status !== GAME_STATUS.PLAYING) {
    return { ok: false, message: "游戏未开始" };
  }

  const cell = state.board[y]?.[x];
  if (!cell) {
    return { ok: false, message: "无效坐标" };
  }

  if (player.eliminated) {
    return { ok: false, message: "你已出局" };
  }

  if (cell.revealed) {
    return { ok: false, message: "已翻开的格子不能插旗" };
  }

  cell.flagged = !cell.flagged;
  state.remainingFlags += cell.flagged ? -1 : 1;
  state.lastAction = { type: "flag", playerId: player.id, x, y, flagged: cell.flagged };

  return { ok: true, flagged: cell.flagged };
}

function revealAllMines(state) {
  for (const row of state.board) {
    for (const cell of row) {
      if (cell.isMine) {
        cell.revealed = true;
      }
    }
  }
}

module.exports = {
  GAME_STATUS,
  clampConfig,
  chordReveal,
  createGameState,
  revealAllMines,
  revealCell,
  serializeBoard,
  toggleFlag,
};
