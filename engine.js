/**
 * Motor de física determinístico do mini-jogo de obstáculos com suporte a
 * níveis customizados (obstáculos, armadilhas de espinhos, buracos/abismos e plataformas).
 * Zero dependências externas.
 */

export const WIDTH = 900;
export const HEIGHT = 450;
export const GROUND_Y = 360;
export const FPS = 60;

export const PLAYER_SIZE = 40;
export const START_X = 70.0;
export const START_Y = GROUND_Y - PLAYER_SIZE;

export const MOVE_SPEED = 5.5;
export const JUMP_VELOCITY = -14.5;
export const GRAVITY = 0.85;

export const OBSTACLE_HITBOX_MARGIN = 4;

export const REWARD_STEP = -0.1;
export const REWARD_HIT_OBSTACLE = -100.0;
export const REWARD_REACH_FLAG = 100.0;

// Tamanhos padrão das peças do Editor de Níveis
export const ITEM_SIZES = Object.freeze({
  obstacle: { width: 48, height: 64 },
  trap: { width: 64, height: 24 },
  pit: { width: 90, height: HEIGHT - GROUND_Y },
  platform: { width: 110, height: 18 },
  flag: { width: 36, height: 110 },
});

export const Action = Object.freeze({
  IDLE: 0,
  LEFT: 1,
  RIGHT: 2,
  JUMP: 3,
  JUMP_LEFT: 4,
  JUMP_RIGHT: 5,
});

export const ACTION_NAMES = Object.freeze([
  "IDLE",
  "LEFT",
  "RIGHT",
  "JUMP",
  "JUMP_LEFT",
  "JUMP_RIGHT",
]);

/** Verifica sobreposição AABB entre dois retângulos `{x, y, width, height}`. */
export function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/** Funde intervalos de buracos adjacentes ou sobrepostos para evitar fendas invisíveis. */
export function mergePits(pits) {
  if (!Array.isArray(pits) || pits.length === 0) return [];
  const valid = pits
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.width) && p.width > 0)
    .map((p) => ({ x: Math.max(0, p.x), width: Math.min(WIDTH - Math.max(0, p.x), p.width) }))
    .filter((p) => p.width > 0)
    .sort((a, b) => a.x - b.x);

  const merged = [];
  for (const pit of valid) {
    const prev = merged[merged.length - 1];
    if (prev && pit.x <= prev.x + prev.width) {
      const end = Math.max(prev.x + prev.width, pit.x + pit.width);
      prev.width = end - prev.x;
    } else {
      merged.push({ x: pit.x, width: pit.width });
    }
  }
  return merged;
}

export class Box {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  get left() {
    return this.x;
  }

  get right() {
    return this.x + this.width;
  }

  get top() {
    return this.y;
  }

  get bottom() {
    return this.y + this.height;
  }

  shrink(margin) {
    return new Box(
      this.x + margin,
      this.y + margin,
      Math.max(0, this.width - 2 * margin),
      Math.max(0, this.height - margin)
    );
  }

  intersects(other) {
    return rectsOverlap(this, other);
  }
}

export function cloneLevelData(level) {
  return {
    name: level?.name || "Nível Customizado",
    startX: Number.isFinite(level?.startX) ? level.startX : START_X,
    startY: Number.isFinite(level?.startY) ? level.startY : START_Y,
    flag: level?.flag
      ? { ...level.flag }
      : { x: 780, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: (level?.obstacles || []).map((o) => ({ ...o })),
    traps: (level?.traps || []).map((t) => ({ ...t })),
    pits: (level?.pits || []).map((p) => ({ ...p })),
    platforms: (level?.platforms || []).map((pl) => ({ ...pl })),
  };
}

export const LEVEL_PRESETS = Object.freeze({
  level1: {
    name: "Nível 1 · Clássico",
    startX: 70,
    startY: GROUND_Y - PLAYER_SIZE,
    flag: { x: 780, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: [{ x: 420, y: GROUND_Y - 64, width: 48, height: 64 }],
    traps: [],
    pits: [],
    platforms: [],
  },
  level2: {
    name: "Nível 2 · Abismo",
    startX: 70,
    startY: GROUND_Y - PLAYER_SIZE,
    flag: { x: 790, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: [],
    traps: [{ x: 590, y: GROUND_Y - 24, width: 64, height: 24 }],
    pits: [{ x: 360, width: 90 }],
    platforms: [],
  },
  level3: {
    name: "Nível 3 · Duplo Desafio",
    startX: 70,
    startY: GROUND_Y - PLAYER_SIZE,
    flag: { x: 790, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: [{ x: 290, y: GROUND_Y - 64, width: 48, height: 64 }],
    traps: [],
    pits: [{ x: 510, width: 90 }],
    platforms: [],
  },
  level4: {
    name: "Nível 4 · Plataforma",
    startX: 70,
    startY: GROUND_Y - PLAYER_SIZE,
    flag: { x: 790, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: [],
    traps: [],
    pits: [{ x: 330, width: 220 }],
    platforms: [{ x: 395, y: 285, width: 110, height: 18 }],
  },
});

export function createPresetLevel(id = "level1") {
  const preset = LEVEL_PRESETS[id] || LEVEL_PRESETS.level1;
  return cloneLevelData(preset);
}

export function createEmptyLevel() {
  return {
    name: "Nível Customizado",
    startX: 70,
    startY: GROUND_Y - PLAYER_SIZE,
    flag: { x: 780, y: GROUND_Y - 110, width: 36, height: 110 },
    obstacles: [],
    traps: [],
    pits: [],
    platforms: [],
  };
}

export class ObstacleGameEngine {
  constructor(levelData = null) {
    this.width = WIDTH;
    this.height = HEIGHT;
    this.groundY = GROUND_Y;
    this.playerSize = PLAYER_SIZE;

    this.levelName = "";
    this.startX = START_X;
    this.startY = START_Y;
    this.flag = new Box(780, GROUND_Y - 110, 36, 110);
    this.obstacles = [];
    this.traps = [];
    this.pits = [];
    this.platforms = [];
    this.hazards = [];
    this._obstacleHitboxes = [];
    this._trapHitboxes = [];

    this.playerX = START_X;
    this.playerY = START_Y;
    this.velX = 0;
    this.velY = 0;
    this.onGround = true;
    this.facing = 1;
    this.status = "playing"; // "playing" | "won" | "lost"
    this.deathReason = null; // "hit" | "fall" | null

    this.steps = 0;
    this.attempts = 0;
    this.wins = 0;
    this.bestSteps = null;

    this.loadLevel(levelData || createPresetLevel("level1"), true);
  }

  get obstacle() {
    return this.obstacles.length > 0 ? this.obstacles[0] : null;
  }

  loadLevel(levelData, resetStats = true) {
    const data = cloneLevelData(levelData);
    this.levelName = data.name;
    this.startX = data.startX;
    this.startY = data.startY;
    this.flag = new Box(data.flag.x, data.flag.y, data.flag.width, data.flag.height);
    this.obstacles = data.obstacles.map((o) => new Box(o.x, o.y, o.width, o.height));
    this.traps = data.traps.map((t) => new Box(t.x, t.y, t.width, t.height));
    this.pits = mergePits(data.pits);
    this.platforms = data.platforms
      .map((pl) => new Box(pl.x, pl.y, pl.width, pl.height))
      .sort((a, b) => a.y - b.y);

    // Cache de hitboxes e perigos (evita alocações e sort em todo frame físico)
    this._obstacleHitboxes = this.obstacles.map((o) => o.shrink(OBSTACLE_HITBOX_MARGIN));
    this._trapHitboxes = this.traps.map((t) => t.shrink(OBSTACLE_HITBOX_MARGIN));
    const list = [];
    this.obstacles.forEach((o, i) => list.push({ id: `obs_${i}`, kind: "obstacle", x: o.x, right: o.right }));
    this.traps.forEach((t, i) => list.push({ id: `trap_${i}`, kind: "trap", x: t.x, right: t.right }));
    this.pits.forEach((p, i) => list.push({ id: `pit_${i}`, kind: "pit", x: p.x, right: p.x + p.width }));
    list.sort((a, b) => a.x - b.x);
    this.hazards = list;

    if (resetStats) {
      this.attempts = 0;
      this.wins = 0;
      this.bestSteps = null;
    }
    this.reset(true);
  }

  getHazards() {
    return this.hazards;
  }

  playerBox() {
    return {
      x: this.playerX,
      y: this.playerY,
      width: this.playerSize,
      height: this.playerSize,
    };
  }

  _isOverPit(playerLeft, playerRight) {
    const footLeft = playerLeft + 8;
    const footRight = playerRight - 8;
    for (const pit of this.pits) {
      if (footLeft >= pit.x && footRight <= pit.x + pit.width) {
        return pit;
      }
    }
    return null;
  }

  _findPitContainingCenter(centerX) {
    for (const pit of this.pits) {
      if (centerX >= pit.x && centerX <= pit.x + pit.width) {
        return pit;
      }
    }
    return null;
  }

  _hasSupportBelow(px, py) {
    const pr = px + this.playerSize;
    const pb = py + this.playerSize;
    for (const plat of this.platforms) {
      if (Math.abs(pb - plat.y) <= 2 && pr > plat.x + 4 && px < plat.x + plat.width - 4) {
        return true;
      }
    }
    if (Math.abs(pb - this.groundY) <= 2 && !this._isOverPit(px, pr)) {
      return true;
    }
    return false;
  }

  reset(incrementAttempt = true) {
    this.playerX = this.startX;
    this.playerY = this.startY;
    this.velX = 0;
    this.velY = 0;
    this.onGround = this._hasSupportBelow(this.playerX, this.playerY);
    this.facing = this.flag.x >= this.startX ? 1 : -1;
    this.status = "playing";
    this.deathReason = null;
    this.steps = 0;
    if (incrementAttempt) {
      this.attempts += 1;
    }
    return this.getState();
  }

  step(action) {
    if (this.status !== "playing") {
      return { reward: 0.0, done: true, info: { status: this.status, event: null } };
    }

    let event = null;

    // Movimento horizontal
    if (action === Action.LEFT || action === Action.JUMP_LEFT) {
      this.velX = -MOVE_SPEED;
      this.facing = -1;
    } else if (action === Action.RIGHT || action === Action.JUMP_RIGHT) {
      this.velX = MOVE_SPEED;
      this.facing = 1;
    } else {
      this.velX = 0;
    }

    // Pulo apenas apoiado no chão ou em plataforma
    if (
      (action === Action.JUMP || action === Action.JUMP_LEFT || action === Action.JUMP_RIGHT) &&
      this.onGround
    ) {
      this.velY = JUMP_VELOCITY;
      this.onGround = false;
      event = "jump";
    }

    const wasOnGround = this.onGround;
    const prevBottom = this.playerY + this.playerSize;

    // Integração física (Euler discreto)
    this.velY += GRAVITY;
    this.playerX += this.velX;
    this.playerY += this.velY;

    // Limites horizontais da tela
    const maxX = this.width - this.playerSize;
    if (this.playerX < 0) this.playerX = 0;
    else if (this.playerX > maxX) this.playerX = maxX;

    // Se já caiu dentro de um buraco, trava paredes laterais da terra
    if (this.playerY + this.playerSize > this.groundY + 6) {
      const pit = this._findPitContainingCenter(this.playerX + this.playerSize / 2);
      if (pit) {
        if (this.playerX < pit.x) this.playerX = pit.x;
        if (this.playerX + this.playerSize > pit.x + pit.width) {
          this.playerX = pit.x + pit.width - this.playerSize;
        }
      }
    }

    const playerLeft = this.playerX;
    const playerRight = this.playerX + this.playerSize;
    const newBottom = this.playerY + this.playerSize;

    // Assume no ar até detectar pouso em plataforma ou solo
    let landed = false;

    // 1) Pouso em plataformas (one-way landing por cima, sem snap artificial para cima)
    if (this.velY >= 0) {
      for (const plat of this.platforms) {
        if (
          prevBottom <= plat.y + 1 &&
          newBottom >= plat.y &&
          playerRight > plat.x + 4 &&
          playerLeft < plat.x + plat.width - 4
        ) {
          this.playerY = plat.y - this.playerSize;
          this.velY = 0;
          landed = true;
          break;
        }
      }
    }

    // 2) Pouso no solo (apenas onde não há buraco)
    if (!landed) {
      const overPit = this._isOverPit(playerLeft, playerRight);
      if (!overPit && prevBottom <= this.groundY + 8 && newBottom >= this.groundY) {
        this.playerY = this.groundY - this.playerSize;
        this.velY = 0;
        landed = true;
      }
    }

    this.onGround = landed;
    if (landed && !wasOnGround) {
      event = "land";
    }

    this.steps += 1;

    // Queda no abismo
    if (this.playerY + this.playerSize > this.height + 10) {
      this.status = "lost";
      this.deathReason = "fall";
      this.velX = 0;
      return {
        reward: REWARD_HIT_OBSTACLE,
        done: true,
        info: { status: this.status, event: "fall" },
      };
    }

    const player = this.playerBox();

    // Colisão com obstáculos sólidos (hitboxes pré-calculadas)
    for (const hb of this._obstacleHitboxes) {
      if (rectsOverlap(player, hb)) {
        this.status = "lost";
        this.deathReason = "hit";
        this.velX = 0;
        return {
          reward: REWARD_HIT_OBSTACLE,
          done: true,
          info: { status: this.status, event: "hit" },
        };
      }
    }

    // Colisão com armadilhas de espinhos (hitboxes pré-calculadas)
    for (const hb of this._trapHitboxes) {
      if (rectsOverlap(player, hb)) {
        this.status = "lost";
        this.deathReason = "hit";
        this.velX = 0;
        return {
          reward: REWARD_HIT_OBSTACLE,
          done: true,
          info: { status: this.status, event: "hit" },
        };
      }
    }

    // Chegada na bandeira
    if (rectsOverlap(player, this.flag)) {
      this.status = "won";
      this.deathReason = null;
      this.velX = 0;
      this.wins += 1;
      if (this.bestSteps === null || this.steps < this.bestSteps) {
        this.bestSteps = this.steps;
      }
      return {
        reward: REWARD_REACH_FLAG,
        done: true,
        info: { status: this.status, event: "win" },
      };
    }

    return {
      reward: REWARD_STEP,
      done: false,
      info: { status: this.status, event },
    };
  }

  getState() {
    const playerRight = this.playerX + this.playerSize;
    const firstObs = this.obstacle;
    return {
      playerX: Math.round(this.playerX * 100) / 100,
      playerY: Math.round(this.playerY * 100) / 100,
      velX: Math.round(this.velX * 100) / 100,
      velY: Math.round(this.velY * 100) / 100,
      onGround: this.onGround,
      dxObstacle: firstObs ? Math.round((firstObs.x - playerRight) * 100) / 100 : null,
      dxFlag: Math.round((this.flag.x - playerRight) * 100) / 100,
      steps: this.steps,
      status: this.status,
      deathReason: this.deathReason,
    };
  }
}
