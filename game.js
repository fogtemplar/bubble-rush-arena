const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const startBtn = document.getElementById("startBtn");
const touchControls = document.querySelector(".touch-controls");

const hud = {
  stage: document.getElementById("stage"),
  time: document.getElementById("time"),
  score: document.getElementById("score"),
  power: document.getElementById("power"),
  balloons: document.getElementById("balloons"),
  needles: document.getElementById("needles"),
  status: document.getElementById("status")
};

const TILE = 48;
const COLS = 13;
const ROWS = 11;
const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 }
];

const state = {
  running: false,
  stage: 1,
  score: 0,
  timeLeft: 120,
  lastTime: 0,
  suddenDeathTimer: 0,
  floodLayer: 0,
  player: null,
  enemies: [],
  bombs: [],
  blasts: [],
  items: [],
  danger: [],
  floaters: [],
  grid: [],
  keys: new Set(),
  message: ""
};

function makeGrid() {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill("floor"));
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 || (x % 2 === 0 && y % 2 === 0)) {
        grid[y][x] = "wall";
      } else if (!isSafeStart(x, y) && Math.random() < 0.62) {
        grid[y][x] = "crate";
      }
    }
  }
  return grid;
}

function isSafeStart(x, y) {
  const safe = [
    [1, 1], [1, 2], [2, 1],
    [11, 9], [10, 9], [11, 8],
    [11, 1], [10, 1], [11, 2]
  ];
  return safe.some(([sx, sy]) => sx === x && sy === y);
}

function reset(stage = 1, keepScore = false) {
  state.running = true;
  state.stage = stage;
  state.timeLeft = Math.max(70, 125 - stage * 5);
  state.score = keepScore ? state.score : 0;
  state.grid = makeGrid();
  state.bombs = [];
  state.blasts = [];
  state.items = [];
  state.danger = [];
  state.floaters = [];
  state.suddenDeathTimer = 0;
  state.floodLayer = 0;
  state.message = "";
  state.player = {
    x: TILE * 1.5,
    y: TILE * 1.5,
    r: 17,
    speed: 154,
    power: Math.min(5, 1 + stage),
    maxBombs: 1,
    needles: 0,
    canKick: false,
    facing: { x: 1, y: 0 },
    alive: true,
    trappedTimer: 0,
    shield: 0,
    status: "Ready"
  };
  state.enemies = [
    enemyAt(11, 9, "#7d5fff"),
    enemyAt(11, 1, "#ff8c42"),
    ...(stage > 1 ? [enemyAt(1, 9, "#28a745")] : [])
  ];
  overlay.classList.add("hidden");
  updateHud();
}

function enemyAt(tx, ty, color) {
  return {
    x: (tx + 0.5) * TILE,
    y: (ty + 0.5) * TILE,
    r: 16,
    speed: 80 + state.stage * 8,
    dir: DIRS[Math.floor(Math.random() * DIRS.length)],
    turnTimer: 0,
    bombTimer: 1.2 + Math.random() * 1.2,
    power: Math.min(3, 1 + Math.floor(state.stage / 2)),
    maxBombs: 1,
    canKick: state.stage > 1,
    trappedTimer: 0,
    color,
    alive: true
  };
}

function tileAt(px, py) {
  return {
    x: Math.floor(px / TILE),
    y: Math.floor(py / TILE)
  };
}

function entityOverlapsTile(entity, tx, ty, cx = entity.x, cy = entity.y) {
  const left = cx - entity.r;
  const right = cx + entity.r;
  const top = cy - entity.r;
  const bottom = cy + entity.r;
  const tileLeft = tx * TILE;
  const tileRight = tileLeft + TILE;
  const tileTop = ty * TILE;
  const tileBottom = tileTop + TILE;
  return right > tileLeft && left < tileRight && bottom > tileTop && top < tileBottom;
}

function cellBlocked(tx, ty, entity, cx, cy) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
  if (state.grid[ty][tx] !== "floor") return true;
  return state.bombs.some((bomb) => {
    if (bomb.tx !== tx || bomb.ty !== ty) return false;
    if (bomb.owner === entity && entityOverlapsTile(entity, bomb.tx, bomb.ty, cx, cy)) return false;
    return bomb.solid;
  });
}

function canMoveTo(entity, nx, ny) {
  const points = [
    [nx - entity.r, ny - entity.r],
    [nx + entity.r, ny - entity.r],
    [nx - entity.r, ny + entity.r],
    [nx + entity.r, ny + entity.r]
  ];
  return points.every(([px, py]) => {
    const t = tileAt(px, py);
    return !cellBlocked(t.x, t.y, entity, nx, ny);
  });
}

function moveEntity(entity, dx, dy, dt) {
  const len = Math.hypot(dx, dy);
  if (!len) return;
  const step = entity.speed * dt;
  const mx = (dx / len) * step;
  const my = (dy / len) * step;
  if (canMoveTo(entity, entity.x + mx, entity.y)) entity.x += mx;
  if (canMoveTo(entity, entity.x, entity.y + my)) entity.y += my;
}

function placeBomb(owner = state.player) {
  if (!state.running || !owner?.alive || owner.trappedTimer > 0) return false;
  const { x: tx, y: ty } = tileAt(owner.x, owner.y);
  const active = state.bombs.filter((bomb) => bomb.owner === owner).length;
  if (active >= owner.maxBombs || state.bombs.some((bomb) => bomb.tx === tx && bomb.ty === ty)) return false;
  state.bombs.push({
    tx,
    ty,
    x: (tx + 0.5) * TILE,
    y: (ty + 0.5) * TILE,
    timer: 2.25,
    power: owner.power,
    owner,
    solid: false,
    pulse: 0,
    moving: null
  });
  return true;
}

function explode(bomb) {
  state.bombs = state.bombs.filter((b) => b !== bomb);
  const cells = [{ x: bomb.tx, y: bomb.ty }];
  for (const dir of DIRS) {
    for (let i = 1; i <= bomb.power; i++) {
      const x = bomb.tx + dir.x * i;
      const y = bomb.ty + dir.y * i;
      if (state.grid[y]?.[x] === "wall") break;
      cells.push({ x, y });
      if (state.grid[y][x] === "crate") {
        state.grid[y][x] = "floor";
        state.score += 10;
        if (Math.random() < 0.42) {
          state.items.push({
            tx: x,
            ty: y,
            type: randomItemType(),
            bob: Math.random() * Math.PI * 2
          });
        }
        break;
      }
    }
  }
  state.blasts.push({ cells, timer: 0.46 });
  for (const other of [...state.bombs]) {
    if (cells.some((cell) => cell.x === other.tx && cell.y === other.ty)) explode(other);
  }
}

function randomItemType() {
  const roll = Math.random();
  if (roll < 0.34) return "power";
  if (roll < 0.58) return "bomb";
  if (roll < 0.74) return "speed";
  if (roll < 0.86) return "shield";
  if (roll < 0.94) return "needle";
  return "kick";
}

function useNeedle() {
  const player = state.player;
  if (!player || player.trappedTimer <= 0 || player.needles <= 0) return false;
  player.needles -= 1;
  player.trappedTimer = 0;
  player.status = "Ready";
  return true;
}

function struggleEscape() {
  const player = state.player;
  if (!player || player.trappedTimer <= 0) return false;
  player.trappedTimer = Math.max(0, player.trappedTimer - 0.18);
  addFloater(player.x, player.y - 26, "-");
  if (player.trappedTimer === 0) {
    player.status = "Ready";
    addFloater(player.x, player.y - 34, "Escape");
  }
  return true;
}

function hitByBlast(entity) {
  const t = tileAt(entity.x, entity.y);
  return state.blasts.some((blast) => blast.cells.some((cell) => cell.x === t.x && cell.y === t.y));
}

function updatePlayer(dt) {
  const player = state.player;
  if (!player.alive) return;
  if (player.shield > 0) player.shield -= dt;
  if (player.trappedTimer > 0) {
    player.trappedTimer -= dt;
    player.status = "Trapped";
    if (player.trappedTimer <= 0) endGame("물방울에서 빠져나오지 못했습니다");
    return;
  }
  player.status = player.shield > 0 ? "Shield" : "Ready";
  let dx = 0;
  let dy = 0;
  if (state.keys.has("arrowleft") || state.keys.has("a")) dx--;
  if (state.keys.has("arrowright") || state.keys.has("d")) dx++;
  if (state.keys.has("arrowup") || state.keys.has("w")) dy--;
  if (state.keys.has("arrowdown") || state.keys.has("s")) dy++;
  if (dx || dy) {
    if (Math.abs(dx) > Math.abs(dy)) player.facing = { x: Math.sign(dx), y: 0 };
    else player.facing = { x: 0, y: Math.sign(dy) };
  }
  tryKickBomb(player);
  moveEntity(player, dx, dy, dt);

  const pt = tileAt(player.x, player.y);
  state.items = state.items.filter((item) => {
    if (item.tx !== pt.x || item.ty !== pt.y) return true;
    if (item.type === "power") player.power = Math.min(7, player.power + 1);
    if (item.type === "bomb") player.maxBombs = Math.min(5, player.maxBombs + 1);
    if (item.type === "speed") player.speed = Math.min(230, player.speed + 18);
    if (item.type === "shield") player.shield = 8;
    if (item.type === "needle") player.needles = Math.min(3, player.needles + 1);
    if (item.type === "kick") player.canKick = true;
    state.score += 50;
    addFloater(player.x, player.y - 30, itemLabel(item.type));
    return false;
  });
  if (hitByBlast(player)) trapPlayer();
  if (hitByDanger(player)) trapPlayer();
  for (const enemy of state.enemies) {
    if (enemy.trappedTimer > 0 && dist(enemy, player) < enemy.r + player.r + 4) {
      enemy.alive = false;
      state.score += 400;
    }
  }
}

function tryKickBomb(entity) {
  if (!entity.canKick || entity.trappedTimer > 0 || !entity.facing) return false;
  const current = tileAt(entity.x, entity.y);
  const ahead = { x: current.x + entity.facing.x, y: current.y + entity.facing.y };
  const bomb = state.bombs.find((candidate) => candidate.tx === ahead.x && candidate.ty === ahead.y && candidate.solid && !candidate.moving);
  if (!bomb) return false;
  const nx = bomb.tx + entity.facing.x;
  const ny = bomb.ty + entity.facing.y;
  if (!canBombSlideTo(nx, ny)) return false;
  bomb.moving = { x: entity.facing.x, y: entity.facing.y, speed: 260 };
  return true;
}

function updateEnemies(dt) {
  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;
    if (enemy.trappedTimer > 0) {
      enemy.trappedTimer -= dt;
      if (enemy.trappedTimer <= 0) {
        enemy.alive = false;
        state.score += 300;
      }
      continue;
    }
    enemy.turnTimer -= dt;
    enemy.bombTimer -= dt;
    const beforeX = enemy.x;
    const beforeY = enemy.y;
    moveEntity(enemy, enemy.dir.x, enemy.dir.y, dt);
    const blocked = Math.abs(beforeX - enemy.x) + Math.abs(beforeY - enemy.y) < 0.1;
    if (blocked || enemy.turnTimer <= 0) {
      const options = DIRS.filter((dir) => canMoveTo(enemy, enemy.x + dir.x * 4, enemy.y + dir.y * 4));
      enemy.dir = options[Math.floor(Math.random() * options.length)] || enemy.dir;
      enemy.turnTimer = 0.35 + Math.random() * 1.1;
    }
    if (enemy.bombTimer <= 0) {
      const nearPlayer = dist(enemy, state.player) < TILE * (2.3 + state.stage * 0.25);
      const nearCrate = DIRS.some((dir) => state.grid[tileAt(enemy.x, enemy.y).y + dir.y]?.[tileAt(enemy.x, enemy.y).x + dir.x] === "crate");
      if (nearPlayer || nearCrate) placeBomb(enemy);
      enemy.bombTimer = 1.5 + Math.random() * 1.8;
    }
    if (hitByBlast(enemy)) {
      enemy.trappedTimer = 2.3;
    }
    if (hitByDanger(enemy)) {
      enemy.trappedTimer = 2.3;
    }
    if (dist(enemy, state.player) < enemy.r + state.player.r && state.player.trappedTimer <= 0) {
      trapPlayer();
    }
  }
  state.enemies = state.enemies.filter((enemy) => enemy.alive);
}

function trapPlayer() {
  if (state.player.shield > 0) {
    state.player.shield = 0;
    state.player.status = "Shield";
    return;
  }
  state.player.trappedTimer = Math.max(state.player.trappedTimer, 3.2);
  state.player.status = "Trapped";
}

function addFloater(x, y, text) {
  state.floaters.push({ x, y, text, timer: 0.8 });
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function updateBombs(dt) {
  for (const bomb of state.bombs) {
    bomb.timer -= dt;
    bomb.pulse += dt * 6;
    if (bomb.owner && !entityOverlapsTile(bomb.owner, bomb.tx, bomb.ty)) bomb.solid = true;
    updateMovingBomb(bomb, dt);
  }
  for (const bomb of [...state.bombs]) {
    if (bomb.timer <= 0) explode(bomb);
  }
  for (const blast of state.blasts) blast.timer -= dt;
  state.blasts = state.blasts.filter((blast) => blast.timer > 0);
}

function updateDanger(dt) {
  if (state.timeLeft > 30) return;
  state.suddenDeathTimer -= dt;
  if (state.suddenDeathTimer > 0) return;
  state.suddenDeathTimer = 4.2;
  const maxLayer = Math.floor(Math.min(COLS, ROWS) / 2) - 1;
  if (state.floodLayer > maxLayer) return;
  const layer = state.floodLayer;
  for (let x = layer; x < COLS - layer; x++) {
    addDangerCell(x, layer);
    addDangerCell(x, ROWS - 1 - layer);
  }
  for (let y = layer + 1; y < ROWS - 1 - layer; y++) {
    addDangerCell(layer, y);
    addDangerCell(COLS - 1 - layer, y);
  }
  state.floodLayer += 1;
  addFloater(canvas.width / 2, 34 + state.floodLayer * 5, "Sudden");
}

function addDangerCell(x, y) {
  if (state.grid[y]?.[x] === "wall") return;
  if (!state.danger.some((cell) => cell.x === x && cell.y === y)) state.danger.push({ x, y });
}

function hitByDanger(entity) {
  const t = tileAt(entity.x, entity.y);
  return state.danger.some((cell) => cell.x === t.x && cell.y === t.y);
}

function updateFloaters(dt) {
  for (const floater of state.floaters) {
    floater.y -= 28 * dt;
    floater.timer -= dt;
  }
  state.floaters = state.floaters.filter((floater) => floater.timer > 0);
}

function canBombSlideTo(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return false;
  if (state.grid[ty][tx] !== "floor") return false;
  return !state.bombs.some((bomb) => bomb.tx === tx && bomb.ty === ty);
}

function updateMovingBomb(bomb, dt) {
  if (!bomb.moving) return;
  const nextX = bomb.x + bomb.moving.x * bomb.moving.speed * dt;
  const nextY = bomb.y + bomb.moving.y * bomb.moving.speed * dt;
  const nextTx = Math.floor(nextX / TILE);
  const nextTy = Math.floor(nextY / TILE);
  if ((nextTx !== bomb.tx || nextTy !== bomb.ty) && !canBombSlideTo(nextTx, nextTy)) {
    bomb.x = (bomb.tx + 0.5) * TILE;
    bomb.y = (bomb.ty + 0.5) * TILE;
    bomb.moving = null;
    return;
  }
  bomb.x = nextX;
  bomb.y = nextY;
  const centerTx = Math.floor(bomb.x / TILE);
  const centerTy = Math.floor(bomb.y / TILE);
  if (centerTx !== bomb.tx || centerTy !== bomb.ty) {
    bomb.tx = centerTx;
    bomb.ty = centerTy;
  }
  const targetX = (bomb.tx + 0.5) * TILE;
  const targetY = (bomb.ty + 0.5) * TILE;
  const nextCellTx = bomb.tx + bomb.moving.x;
  const nextCellTy = bomb.ty + bomb.moving.y;
  const closeToCenter = Math.abs(bomb.x - targetX) < 3 && Math.abs(bomb.y - targetY) < 3;
  if (closeToCenter && !canBombSlideTo(nextCellTx, nextCellTy)) {
    bomb.x = targetX;
    bomb.y = targetY;
    bomb.moving = null;
  }
}

function tick(now) {
  const dt = Math.min(0.033, (now - state.lastTime) / 1000 || 0);
  state.lastTime = now;
  if (state.running) {
    state.timeLeft -= dt;
    updatePlayer(dt);
    updateEnemies(dt);
    updateBombs(dt);
    updateDanger(dt);
    updateFloaters(dt);
    if (state.enemies.length === 0) {
      state.score += Math.floor(state.timeLeft) * 5;
      reset(state.stage + 1, true);
    }
    if (state.timeLeft <= 0) {
      endGame("시간 초과");
    }
    updateHud();
  }
  draw();
  requestAnimationFrame(tick);
}

function endGame(message) {
  state.running = false;
  state.message = message;
  overlay.querySelector("h1").textContent = "Game Over";
  overlay.querySelector("p").textContent = `${message} · 점수 ${state.score}`;
  startBtn.textContent = "다시 시작";
  overlay.classList.remove("hidden");
}

function startFreshGame() {
  overlay.querySelector("h1").textContent = "Bubble Rush Arena";
  overlay.querySelector("p").textContent = "물풍선을 놓고 블록을 터뜨려 상대를 모두 잡으세요.";
  startBtn.textContent = "시작";
  reset(1, false);
}

function updateHud() {
  hud.stage.textContent = state.stage;
  hud.time.textContent = Math.max(0, Math.ceil(state.timeLeft));
  hud.score.textContent = state.score;
  hud.power.textContent = state.player?.power ?? 2;
  hud.balloons.textContent = state.player?.maxBombs ?? 1;
  hud.needles.textContent = state.player?.needles ?? 0;
  hud.status.textContent = state.player?.status ?? "Ready";
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBoard();
  drawDanger();
  drawItems();
  drawBombs();
  drawBlasts();
  for (const enemy of state.enemies) drawEnemy(enemy);
  if (state.player) drawPlayer(state.player);
  drawFloaters();
}

function drawBoard() {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const px = x * TILE;
      const py = y * TILE;
      ctx.fillStyle = (x + y) % 2 ? "#6ccc82" : "#75d98c";
      roundedRect(px + 2, py + 2, TILE - 4, TILE - 4, 7, true);
      if (state.grid[y][x] === "wall") {
        ctx.fillStyle = "#4aa0c8";
        roundedRect(px + 5, py + 5, TILE - 10, TILE - 10, 8, true);
        ctx.fillStyle = "rgba(255,255,255,.35)";
        roundedRect(px + 10, py + 9, TILE - 20, 8, 4, true);
      }
      if (state.grid[y][x] === "crate") {
        ctx.fillStyle = "#f3b54a";
        roundedRect(px + 6, py + 7, TILE - 12, TILE - 13, 7, true);
        ctx.strokeStyle = "#c9812e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px + 11, py + 16);
        ctx.lineTo(px + TILE - 11, py + TILE - 14);
        ctx.moveTo(px + TILE - 11, py + 16);
        ctx.lineTo(px + 11, py + TILE - 14);
        ctx.stroke();
      }
    }
  }
}

function drawDanger() {
  for (const cell of state.danger) {
    const px = cell.x * TILE;
    const py = cell.y * TILE;
    ctx.fillStyle = "rgba(34, 164, 220, 0.72)";
    roundedRect(px + 3, py + 3, TILE - 6, TILE - 6, 8, true);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(px + 16, py + 17, 5, 0, Math.PI * 2);
    ctx.arc(px + 31, py + 27, 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawItems() {
  for (const item of state.items) {
    item.bob += 0.05;
    const x = (item.tx + 0.5) * TILE;
    const y = (item.ty + 0.5) * TILE + Math.sin(item.bob) * 3;
    ctx.fillStyle = item.type === "power" ? "#ff5678" : "#2d7ff9";
    if (item.type === "speed") ctx.fillStyle = "#35b86f";
    if (item.type === "shield") ctx.fillStyle = "#ffc83d";
    if (item.type === "needle") ctx.fillStyle = "#9b6cff";
    if (item.type === "kick") ctx.fillStyle = "#111f38";
    roundedRect(x - 14, y - 14, 28, 28, 8, true);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 18px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(itemLabel(item.type), x, y + 1);
  }
}

function itemLabel(type) {
  return { power: "+", bomb: "B", speed: "S", shield: "★", needle: "N", kick: "K" }[type] || "?";
}

function drawBombs() {
  for (const bomb of state.bombs) {
    const scale = 1 + Math.sin(bomb.pulse) * 0.08;
    ctx.save();
    ctx.translate(bomb.x, bomb.y);
    ctx.scale(scale, scale);
    const grad = ctx.createRadialGradient(-7, -10, 3, 0, 0, 21);
    grad.addColorStop(0, "#f7fdff");
    grad.addColorStop(0.45, "#52d6ff");
    grad.addColorStop(1, "#177ead");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 2, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.72)";
    ctx.beginPath();
    ctx.arc(-7, -6, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawBlasts() {
  for (const blast of state.blasts) {
    const alpha = Math.min(1, blast.timer / 0.2);
    for (const cell of blast.cells) {
      const x = cell.x * TILE + TILE / 2;
      const y = cell.y * TILE + TILE / 2;
      const left = blast.cells.some((other) => other.x === cell.x - 1 && other.y === cell.y);
      const right = blast.cells.some((other) => other.x === cell.x + 1 && other.y === cell.y);
      const up = blast.cells.some((other) => other.x === cell.x && other.y === cell.y - 1);
      const down = blast.cells.some((other) => other.x === cell.x && other.y === cell.y + 1);
      ctx.fillStyle = `rgba(65, 210, 255, ${0.78 * alpha})`;
      roundedRect(x - (left ? 24 : 20), y - (up ? 24 : 20), 40 + (left ? 4 : 0) + (right ? 4 : 0), 40 + (up ? 4 : 0) + (down ? 4 : 0), 14, true);
      ctx.fillStyle = `rgba(255,255,255,${0.75 * alpha})`;
      roundedRect(x - 10, y - 24, 20, 48, 9, true);
      roundedRect(x - 24, y - 10, 48, 20, 9, true);
    }
  }
}

function drawPlayer(player) {
  const trapped = player.trappedTimer > 0;
  ctx.save();
  ctx.translate(player.x, player.y);
  if (player.shield > 0 && !trapped) {
    ctx.fillStyle = "rgba(255, 214, 64, 0.45)";
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = trapped ? "rgba(89, 207, 255, 0.66)" : "#ff5f76";
  ctx.beginPath();
  ctx.arc(0, 0, trapped ? 23 : 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(-6, -4, 4, 0, Math.PI * 2);
  ctx.arc(7, -4, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#15334a";
  ctx.beginPath();
  ctx.arc(-5, -3, 2, 0, Math.PI * 2);
  ctx.arc(8, -3, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#15334a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(1, 5, 6, 0.15, Math.PI - 0.15);
  ctx.stroke();
  if (trapped) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 29, -Math.PI / 2, -Math.PI / 2 + (player.trappedTimer / 3.2) * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawEnemy(enemy) {
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  const trapped = enemy.trappedTimer > 0;
  ctx.fillStyle = trapped ? "rgba(89, 207, 255, 0.68)" : enemy.color;
  roundedRect(-17, -17, 34, 34, trapped ? 17 : 12, true);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(-6, -4, 4, 0, Math.PI * 2);
  ctx.arc(7, -4, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#13283a";
  ctx.fillRect(-8, -5, 4, 4);
  ctx.fillRect(5, -5, 4, 4);
  ctx.restore();
}

function drawFloaters() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 14px system-ui";
  for (const floater of state.floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, floater.timer / 0.8));
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(20, 50, 74, 0.55)";
    ctx.lineWidth = 3;
    ctx.strokeText(floater.text, floater.x, floater.y);
    ctx.fillText(floater.text, floater.x, floater.y);
  }
  ctx.restore();
}

function roundedRect(x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  if (fill) ctx.fill();
}

startBtn.addEventListener("click", startFreshGame);

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "w", "a", "s", "d", "r", "n"].includes(key)) {
    event.preventDefault();
  }
  if (state.player?.trappedTimer > 0 && ["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "w", "a", "s", "d"].includes(key)) {
    struggleEscape();
  }
  if (key === " ") placeBomb();
  else if (key === "n") useNeedle();
  else if (key === "r") startFreshGame();
  else state.keys.add(key);
});

window.addEventListener("keyup", (event) => {
  state.keys.delete(event.key.toLowerCase());
});

function releaseTouchKey(button) {
  const key = button.dataset.holdKey;
  if (key) state.keys.delete(key);
  button.classList.remove("active");
}

if (touchControls) {
  touchControls.addEventListener("pointerdown", (event) => {
    const button = event.target.closest("button");
    if (!button || button.classList.contains("empty")) return;
    event.preventDefault();
    button.setPointerCapture?.(event.pointerId);
    button.classList.add("active");
    if (button.dataset.holdKey) state.keys.add(button.dataset.holdKey);
    if (state.player?.trappedTimer > 0 && button.dataset.holdKey) struggleEscape();
    if (button.dataset.action === "bomb") placeBomb();
    if (button.dataset.action === "needle") useNeedle();
    if (button.dataset.action === "restart") startFreshGame();
  });

  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    touchControls.addEventListener(type, (event) => {
      const button = event.target.closest("button");
      if (button) releaseTouchKey(button);
    });
  }
}

state.grid = makeGrid();
draw();
requestAnimationFrame(tick);
