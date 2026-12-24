/**
 * Renderizador 2D em HTML5 Canvas com suporte a buracos (abismos), armadilhas
 * de espinhos, múltiplos obstáculos, plataformas e overlay visual do Editor de Níveis.
 */

import { GROUND_Y, HEIGHT, WIDTH } from "./engine.js?v=4";
import { N_X_BINS, X_BIN_SIZE, mulberry32 } from "./qlearning.js?v=4";

const ACTION_ARROWS = ["•", "←", "→", "↑", "↖", "↗"];

const SKY_TOP = "#0f172a";
const SKY_BOTTOM = "#2d3a6c";
const MOON_COLOR = "#fef3c7";
const STAR_COLOR = "#e2e8f0";
const CLOUD_COLOR = "#475582";
const MOUNTAIN_FAR = "#1e294e";
const MOUNTAIN_NEAR = "#182240";

const GRASS_TOP = "#34d399";
const GRASS_DARK = "#10b981";
const SOIL_TOP = "#43322a";
const SOIL_BOTTOM = "#261c18";
const SOIL_GRID = "#543f35";

const PLAYER_BODY = "#38bdf8";
const PLAYER_BORDER = "#bae6fd";
const PLAYER_HIGHLIGHT = "#7dd3fc";
const PLAYER_WON = "#4ade80";
const PLAYER_LOST = "#f87171";

const OBS_BODY = "#ef4444";
const OBS_STRIPE = "#facc15";
const OBS_BORDER = "#991b1b";
const SPIKE_COLOR = "#fee2e2";

const PLAT_BODY = "#334155";
const PLAT_TOP = "#38bdf8";
const PLAT_BORDER = "#94a3b8";

const FLAG_POLE = "#e2e8f0";
const FLAG_PEDESTAL = "#f59e0b";
const FLAG_CLOTH = "#22c55e";
const FLAG_ACCENT = "#facc15";

const CONFETTI_COLORS = ["#facc15", "#4ade80", "#38bdf8", "#f472b6", "#fb923c"];

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export class GameCanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.dpr = 1;
    this._setupHiDpi();

    this.bgCanvas = this._buildSkyBackground();
    this.soilGrad = this.ctx.createLinearGradient(0, GROUND_Y, 0, HEIGHT);
    this.soilGrad.addColorStop(0, SOIL_TOP);
    this.soilGrad.addColorStop(1, SOIL_BOTTOM);
    this.abyssGlowGrad = this.ctx.createLinearGradient(0, HEIGHT - 32, 0, HEIGHT);
    this.abyssGlowGrad.addColorStop(0, "rgba(239, 68, 68, 0)");
    this.abyssGlowGrad.addColorStop(1, "rgba(239, 68, 68, 0.35)");

    this.clouds = [
      { x: 110, y: 92, w: 74, h: 24, speed: 0.18 },
      { x: 430, y: 72, w: 96, h: 28, speed: 0.12 },
      { x: 740, y: 118, w: 68, h: 22, speed: 0.15 },
    ];
    this.particles = [];
    this.animTime = 0;
    this.lastStatus = "playing";
  }

  _setupHiDpi() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(WIDTH * this.dpr);
    this.canvas.height = Math.round(HEIGHT * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  _buildSkyBackground() {
    const off = document.createElement("canvas");
    off.width = WIDTH;
    off.height = HEIGHT;
    const ctx = off.getContext("2d");

    // Céu em degradê (até o topo do solo)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    skyGrad.addColorStop(0, SKY_TOP);
    skyGrad.addColorStop(1, SKY_BOTTOM);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, WIDTH, GROUND_Y);

    // Fundo escuro abaixo de GROUND_Y (visível nos buracos/abismos)
    const abyssGrad = ctx.createLinearGradient(0, GROUND_Y, 0, HEIGHT);
    abyssGrad.addColorStop(0, "#0b1020");
    abyssGrad.addColorStop(0.75, "#080b14");
    abyssGrad.addColorStop(1, "#3b0a14");
    ctx.fillStyle = abyssGrad;
    ctx.fillRect(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y);

    // Estrelas sutis determinísticas (reusa mulberry32 de qlearning.js)
    const rand = mulberry32(7);
    ctx.fillStyle = STAR_COLOR;
    for (let i = 0; i < 42; i++) {
      const sx = 12 + rand() * (WIDTH - 24);
      const sy = 12 + rand() * (GROUND_Y - 132);
      const r = rand() < 0.33 ? 2 : 1;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lua com halo suave
    const moonX = WIDTH - 110;
    const moonY = 87;
    ctx.fillStyle = "rgba(254, 243, 199, 0.11)";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(254, 243, 199, 0.2)";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = MOON_COLOR;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 24, 0, Math.PI * 2);
    ctx.fill();

    // Montanhas ao fundo
    const drawPoly = (pts, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
    };

    drawPoly(
      [
        [0, GROUND_Y], [0, 265], [130, 200], [280, 258],
        [450, 185], [630, 248], [790, 198], [WIDTH, 245], [WIDTH, GROUND_Y],
      ],
      MOUNTAIN_FAR
    );
    drawPoly(
      [
        [0, GROUND_Y], [0, 298], [190, 244], [360, 292],
        [540, 236], [710, 288], [WIDTH, 254], [WIDTH, GROUND_Y],
      ],
      MOUNTAIN_NEAR
    );

    return off;
  }

  _getGroundSegments(pits) {
    if (!pits || pits.length === 0) return [{ x: 0, width: WIDTH }];
    const sorted = [...pits].sort((a, b) => a.x - b.x);
    const segs = [];
    let cursor = 0;
    for (const pit of sorted) {
      const start = Math.max(0, pit.x);
      const end = Math.min(WIDTH, pit.x + pit.width);
      if (start > cursor) {
        segs.push({ x: cursor, width: start - cursor });
      }
      cursor = Math.max(cursor, end);
    }
    if (cursor < WIDTH) {
      segs.push({ x: cursor, width: WIDTH - cursor });
    }
    return segs;
  }

  _drawGround(ctx, engine) {
    const soilGrad = this.soilGrad;

    const segments = this._getGroundSegments(engine.pits);
    for (const seg of segments) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(seg.x, GROUND_Y, seg.width, HEIGHT - GROUND_Y);
      ctx.clip();

      ctx.fillStyle = soilGrad;
      ctx.fillRect(seg.x, GROUND_Y, seg.width, HEIGHT - GROUND_Y);

      // Grade sutil no solo
      ctx.strokeStyle = SOIL_GRID;
      ctx.lineWidth = 1;
      const firstGx = Math.floor(seg.x / 50) * 50;
      for (let gx = firstGx; gx <= seg.x + seg.width; gx += 50) {
        ctx.beginPath();
        ctx.moveTo(gx, GROUND_Y + 14);
        ctx.lineTo(gx, HEIGHT);
        ctx.stroke();
      }
      for (let gy = GROUND_Y + 34; gy < HEIGHT; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(seg.x, gy);
        ctx.lineTo(seg.x + seg.width, gy);
        ctx.stroke();
      }

      // Grama vibrante
      ctx.fillStyle = GRASS_DARK;
      ctx.fillRect(seg.x, GROUND_Y, seg.width, 14);
      ctx.fillStyle = GRASS_TOP;
      ctx.fillRect(seg.x, GROUND_Y, seg.width, 7);
      const firstBx = Math.floor(seg.x / 22) * 22;
      for (let bx = firstBx; bx < seg.x + seg.width; bx += 22) {
        ctx.beginPath();
        ctx.moveTo(bx, GROUND_Y + 7);
        ctx.lineTo(bx + 11, GROUND_Y + 13);
        ctx.lineTo(bx + 22, GROUND_Y + 7);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();

      // Bordas laterais de pedra onde há abismo
      ctx.strokeStyle = "#1f1714";
      ctx.lineWidth = 2;
      if (seg.x > 0) {
        ctx.beginPath();
        ctx.moveTo(seg.x, GROUND_Y);
        ctx.lineTo(seg.x, HEIGHT);
        ctx.stroke();
      }
      if (seg.x + seg.width < WIDTH) {
        ctx.beginPath();
        ctx.moveTo(seg.x + seg.width, GROUND_Y);
        ctx.lineTo(seg.x + seg.width, HEIGHT);
        ctx.stroke();
      }
    }

    // Sinais sutis de perigo dentro de cada abismo
    for (const pit of engine.pits) {
      ctx.fillStyle = this.abyssGlowGrad;
      ctx.fillRect(pit.x, HEIGHT - 32, pit.width, 32);

      // Pequena marcação de queda
      ctx.fillStyle = "rgba(248, 113, 113, 0.55)";
      ctx.font = "bold 11px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("ABISMO", pit.x + pit.width / 2, GROUND_Y + 26);
      ctx.textAlign = "left";
    }
  }

  spawnEventParticles(engine, event) {
    if (!event) return;
    const cx = engine.playerX + engine.playerSize / 2;
    const bottom = engine.playerY + engine.playerSize;

    if (event === "jump") {
      for (let i = 0; i < 8; i++) {
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 24,
          y: bottom - 2,
          vx: (Math.random() - 0.5) * 4,
          vy: -0.5 - Math.random() * 1.7,
          size: 3 + Math.random() * 2,
          color: "#cbd5e1",
          life: 18,
          maxLife: 18,
          gravity: 0.1,
        });
      }
    } else if (event === "land") {
      for (let i = 0; i < 10; i++) {
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 32,
          y: bottom - 1,
          vx: (Math.random() - 0.5) * 5.6,
          vy: -0.4 - Math.random() * 1.6,
          size: 2.5 + Math.random() * 2.5,
          color: "#a7f3d0",
          life: 16,
          maxLife: 16,
          gravity: 0.12,
        });
      }
    } else if (event === "hit") {
      const palette = [PLAYER_LOST, OBS_STRIPE, "#ffffff"];
      for (let i = 0; i < 22; i++) {
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 20,
          y: engine.playerY + engine.playerSize / 2,
          vx: (Math.random() - 0.5) * 11,
          vy: -1 - Math.random() * 5.5,
          size: 4 + Math.random() * 3,
          color: palette[Math.floor(Math.random() * palette.length)],
          life: 32,
          maxLife: 32,
          gravity: 0.25,
        });
      }
    } else if (event === "fall") {
      for (let i = 0; i < 18; i++) {
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 30,
          y: HEIGHT - 8,
          vx: (Math.random() - 0.5) * 6,
          vy: -2.5 - Math.random() * 6,
          size: 3 + Math.random() * 4,
          color: i % 2 === 0 ? "#ef4444" : "#fb923c",
          life: 34,
          maxLife: 34,
          gravity: 0.2,
        });
      }
    } else if (event === "win") {
      const fx = engine.flag.x + 12;
      const fy = engine.flag.top + 30;
      for (let i = 0; i < 42; i++) {
        this.particles.push({
          x: fx + (Math.random() - 0.5) * 36,
          y: fy + (Math.random() - 0.3) * 30,
          vx: (Math.random() - 0.5) * 9,
          vy: -2 - Math.random() * 6,
          size: 4 + Math.random() * 3,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          life: 65,
          maxLife: 65,
          gravity: 0.18,
        });
      }
    }
  }

  _updateEffects(engine, dt = 1 / 60) {
    const scale60 = Math.max(0.1, Math.min(3.0, dt * 60));
    this.animTime += dt;

    for (const c of this.clouds) {
      c.x -= c.speed * scale60;
      if (c.x + c.w < -20) c.x = WIDTH + 30;
    }

    if (engine.status === "playing" && this.lastStatus !== "playing") {
      this.particles.length = 0;
    } else if (engine.status === "won" && this.lastStatus !== "won") {
      this.spawnEventParticles(engine, "win");
    } else if (engine.status === "lost" && this.lastStatus !== "lost") {
      this.spawnEventParticles(engine, engine.deathReason === "fall" ? "fall" : "hit");
    }
    this.lastStatus = engine.status;

    const alive = [];
    for (const p of this.particles) {
      p.x += p.vx * scale60;
      p.y += p.vy * scale60;
      p.vy += p.gravity * scale60;
      p.life -= scale60;
      if (p.life > 0) alive.push(p);
    }
    this.particles = alive;
  }

  _drawClouds(ctx) {
    ctx.fillStyle = CLOUD_COLOR;
    for (const c of this.clouds) {
      ctx.beginPath();
      ctx.ellipse(c.x + c.w / 2, c.y + c.h / 2, c.w / 2, c.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(c.x + c.w * 0.475, c.y, c.w * 0.275, c.h * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawPlatforms(ctx, engine) {
    for (const plat of engine.platforms) {
      // Sombra suave abaixo da plataforma
      ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
      roundRectPath(ctx, plat.x + 3, plat.y + 5, plat.width, plat.height, 5);
      ctx.fill();

      roundRectPath(ctx, plat.x, plat.y, plat.width, plat.height, 5);
      ctx.fillStyle = PLAT_BODY;
      ctx.fill();

      // Topo luminoso ciano indicando superfície pisável
      roundRectPath(ctx, plat.x, plat.y, plat.width, 6, 4);
      ctx.fillStyle = PLAT_TOP;
      ctx.fill();

      roundRectPath(ctx, plat.x, plat.y, plat.width, plat.height, 5);
      ctx.strokeStyle = PLAT_BORDER;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  _drawObstacles(ctx, engine) {
    for (const obs of engine.obstacles) {
      // Sombra
      ctx.fillStyle = "rgba(0, 0, 0, 0.37)";
      ctx.beginPath();
      ctx.ellipse(obs.x + obs.width / 2, obs.y + obs.height + 2, obs.width / 2 + 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Espinhos no topo
      const spikeCount = 3;
      const spikeW = obs.width / spikeCount;
      for (let i = 0; i < spikeCount; i++) {
        const sx = obs.x + i * spikeW;
        ctx.beginPath();
        ctx.moveTo(sx + 2, obs.y + 2);
        ctx.lineTo(sx + spikeW / 2, obs.y - 11);
        ctx.lineTo(sx + spikeW - 2, obs.y + 2);
        ctx.closePath();
        ctx.fillStyle = SPIKE_COLOR;
        ctx.fill();
        ctx.strokeStyle = OBS_BORDER;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Corpo listrado
      ctx.save();
      roundRectPath(ctx, obs.x, obs.y, obs.width, obs.height, 6);
      ctx.clip();
      ctx.fillStyle = OBS_BODY;
      ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
      ctx.fillStyle = OBS_STRIPE;
      for (let offset = -obs.height; offset < obs.width + obs.height; offset += 18) {
        ctx.beginPath();
        ctx.moveTo(obs.x + offset, obs.y + obs.height);
        ctx.lineTo(obs.x + offset + 8, obs.y + obs.height);
        ctx.lineTo(obs.x + offset + 28, obs.y);
        ctx.lineTo(obs.x + offset + 20, obs.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      roundRectPath(ctx, obs.x, obs.y, obs.width, obs.height, 6);
      ctx.strokeStyle = OBS_BORDER;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  _drawTraps(ctx, engine) {
    for (const trap of engine.traps) {
      // Base metálica
      roundRectPath(ctx, trap.x, trap.y + trap.height - 7, trap.width, 7, 2);
      ctx.fillStyle = "#334155";
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Fileira de espinhos vermelhos/brancos
      const count = Math.max(3, Math.floor(trap.width / 16));
      const sw = trap.width / count;
      for (let i = 0; i < count; i++) {
        const sx = trap.x + i * sw;
        ctx.beginPath();
        ctx.moveTo(sx + 1, trap.y + trap.height - 6);
        ctx.lineTo(sx + sw / 2, trap.y);
        ctx.lineTo(sx + sw - 1, trap.y + trap.height - 6);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? "#f87171" : "#fee2e2";
        ctx.fill();
        ctx.strokeStyle = OBS_BORDER;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  _drawFlag(ctx, engine) {
    const flag = engine.flag;
    const poleX = flag.x + 8;
    const poleTop = flag.top;
    const poleBottom = flag.bottom;

    roundRectPath(ctx, poleX - 14, poleBottom - 12, 32, 12, 3);
    ctx.fillStyle = FLAG_PEDESTAL;
    ctx.fill();
    ctx.strokeStyle = "#92400e";
    ctx.lineWidth = 2;
    ctx.stroke();

    const wave1 = Math.sin(this.animTime * 7.2) * 5;
    const wave2 = Math.sin(this.animTime * 7.2 + 1.2) * 7;
    ctx.beginPath();
    ctx.moveTo(poleX + 3, poleTop + 6);
    ctx.lineTo(poleX + 32, poleTop + 12 + wave1);
    ctx.lineTo(poleX + 60, poleTop + 22 + wave2);
    ctx.lineTo(poleX + 32, poleTop + 38 + wave1);
    ctx.lineTo(poleX + 3, poleTop + 46);
    ctx.closePath();
    ctx.fillStyle = FLAG_CLOTH;
    ctx.fill();
    ctx.strokeStyle = "#15803d";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(poleX + 22, poleTop + 18 + wave1 * 0.4);
    ctx.lineTo(poleX + 30, poleTop + 25 + wave1 * 0.5);
    ctx.lineTo(poleX + 22, poleTop + 33 + wave1 * 0.4);
    ctx.lineTo(poleX + 14, poleTop + 25 + wave1 * 0.3);
    ctx.closePath();
    ctx.fillStyle = FLAG_ACCENT;
    ctx.fill();

    ctx.fillStyle = FLAG_POLE;
    ctx.fillRect(poleX - 2, poleTop, 5, poleBottom - poleTop - 10);
    ctx.beginPath();
    ctx.arc(poleX, poleTop, 6, 0, Math.PI * 2);
    ctx.fillStyle = FLAG_ACCENT;
    ctx.fill();
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = "bold 12px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = FLAG_ACCENT;
    ctx.textAlign = "center";
    const metaY = poleBottom < GROUND_Y - 10 ? poleTop - 12 : poleBottom + 18;
    ctx.fillText("META", poleX + 2, metaY);
    ctx.textAlign = "left";
  }

  _getSurfaceBelowPlayer(engine) {
    const px = engine.playerX;
    const pr = px + engine.playerSize;
    const pb = engine.playerY + engine.playerSize;
    let bestY = null;

    for (const plat of engine.platforms) {
      if (pr > plat.x + 4 && px < plat.x + plat.width - 4 && plat.y >= pb - 4) {
        if (bestY === null || plat.y < bestY) bestY = plat.y;
      }
    }
    const overPit = engine._isOverPit(px, pr);
    if (!overPit && GROUND_Y >= pb - 4) {
      if (bestY === null || GROUND_Y < bestY) bestY = GROUND_Y;
    }
    return bestY;
  }

  _drawPlayer(ctx, engine) {
    const size = engine.playerSize;
    const px = engine.playerX;
    const py = engine.playerY;

    // Sombra dinâmica sobre a superfície abaixo (some quando está sobre abismo)
    const surfY = this._getSurfaceBelowPlayer(engine);
    if (surfY !== null) {
      const heightAbove = Math.max(0, surfY - (py + size));
      const scale = Math.max(0.35, 1.0 - heightAbove / 190.0);
      const sw = (size + 8) * scale;
      const sh = 10 * scale;
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.43 * scale).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px + size / 2, surfY + 1, sw / 2, sh / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    let bodyColor = PLAYER_BODY;
    if (engine.status === "won") bodyColor = PLAYER_WON;
    else if (engine.status === "lost") bodyColor = PLAYER_LOST;

    roundRectPath(ctx, px, py, size, size, 8);
    ctx.fillStyle = bodyColor;
    ctx.fill();

    roundRectPath(ctx, px + 5, py + 4, size - 10, 7, 4);
    ctx.fillStyle = engine.status === "playing" ? PLAYER_HIGHLIGHT : bodyColor;
    ctx.fill();

    roundRectPath(ctx, px, py, size, size, 8);
    ctx.strokeStyle = PLAYER_BORDER;
    ctx.lineWidth = 2;
    ctx.stroke();

    const look = 4 * engine.facing;
    const eyeY = py + 16;
    const lx = px + 13 + look;
    const rx = px + 27 + look;

    if (engine.status === "lost") {
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(ex - 4, eyeY - 4);
        ctx.lineTo(ex + 4, eyeY + 4);
        ctx.moveTo(ex + 4, eyeY - 4);
        ctx.lineTo(ex - 4, eyeY + 4);
        ctx.stroke();
      }
    } else {
      for (const ex of [lx, rx]) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(ex, eyeY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(ex + engine.facing, engine.onGround ? eyeY : eyeY - 1, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (engine.status === "won") {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px + 20, py + 24, 8, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    }
  }

  _drawEditorOverlay(ctx, editorState) {
    if (!editorState) return;

    // Grade sutil na área editável
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= WIDTH; x += 30) {
      ctx.beginPath();
      ctx.moveTo(x, 48);
      ctx.lineTo(x, GROUND_Y);
      ctx.stroke();
    }
    for (let y = 60; y <= GROUND_Y; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }

    // Linha guia do solo
    ctx.strokeStyle = "rgba(52, 211, 153, 0.4)";
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(WIDTH, GROUND_Y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Prévia de apagar (borracha)
    if (editorState.eraseTarget) {
      const t = editorState.eraseTarget;
      ctx.strokeStyle = "#f87171";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(t.x - 3, t.y - 3, t.width + 6, t.height + 6);
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
      ctx.fillRect(t.x, t.y, t.width, t.height);
    }

    // Prévia fantasma da ferramenta ativa
    if (editorState.preview) {
      const pv = editorState.preview;
      const fill = pv.valid ? "rgba(74, 222, 128, 0.25)" : "rgba(248, 113, 113, 0.28)";
      const stroke = pv.valid ? "#4ade80" : "#f87171";
      roundRectPath(ctx, pv.x, pv.y, pv.width, pv.height, 6);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  _drawParticles(ctx) {
    if (this.particles.length === 0) return;
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, p.size), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawHud(ctx, engine, extraHud) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
    ctx.fillRect(0, 0, WIDTH, 48);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 48);
    ctx.lineTo(WIDTH, 48);
    ctx.stroke();

    ctx.font = "bold 15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#facc15";
    ctx.textBaseline = "middle";
    const levelTitle = (engine.levelName || "NÍVEL 1").toUpperCase();
    ctx.fillText(levelTitle, 18, 24);

    const bestStr = engine.bestSteps !== null ? `${engine.bestSteps}` : "—";
    const stats = [
      ["Tentativas", `${engine.attempts}`],
      ["Vitórias", `${engine.wins}`],
      ["Passos", `${engine.steps}`],
      ["Recorde", bestStr],
    ];
    let cursorX = WIDTH - 20;
    for (let i = stats.length - 1; i >= 0; i--) {
      const [label, value] = stats[i];
      ctx.font = "bold 14px 'Segoe UI', system-ui, sans-serif";
      const valW = ctx.measureText(value).width;
      cursorX -= valW;
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(value, cursorX, 24);

      ctx.font = "14px 'Segoe UI', system-ui, sans-serif";
      const lblText = `${label}: `;
      const lblW = ctx.measureText(lblText).width;
      cursorX -= lblW;
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(lblText, cursorX, 24);
      cursorX -= 18;
    }

    if (extraHud) {
      ctx.font = "bold 15px 'Segoe UI', system-ui, sans-serif";
      const titleW = ctx.measureText(levelTitle).width;
      const startX = Math.max(230, 32 + titleW);
      const maxHudW = Math.max(0, cursorX - startX - 8);
      if (maxHudW > 60) {
        ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = PLAYER_HIGHLIGHT;
        ctx.fillText(extraHud, startX, 24, maxHudW);
      }
    }
    ctx.textBaseline = "alphabetic";
  }

  _drawOverlay(ctx, engine, isHuman) {
    if (engine.status === "playing") return;

    const accent = engine.status === "won" ? "#4ade80" : "#f87171";
    let headline = "";
    if (engine.status === "won") {
      headline = `BANDEIRA ALCANÇADA! (${engine.steps} passos)`;
    } else if (engine.deathReason === "fall") {
      headline = "CAIU NO ABISMO!";
    } else {
      headline = "OPS! BATEU NA ARMADILHA";
    }
    const sub = isHuman
      ? "Pressione R ou Espaço para jogar novamente"
      : "Avançando automaticamente para a próxima época...";

    ctx.font = "bold 26px 'Segoe UI', system-ui, sans-serif";
    const hW = ctx.measureText(headline).width;
    ctx.font = "15px 'Segoe UI', system-ui, sans-serif";
    const sW = ctx.measureText(sub).width;

    const cardW = Math.max(460, hW + 64, sW + 64);
    const cardH = 128;
    const cardX = WIDTH / 2 - cardW / 2;
    const cardY = 124;

    roundRectPath(ctx, cardX, cardY, cardW, cardH, 14);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = "bold 26px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = accent;
    ctx.fillText(headline, WIDTH / 2, cardY + 54);

    ctx.font = "15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "#f1f5f9";
    ctx.fillText(sub, WIDTH / 2, cardY + 92);
    ctx.textAlign = "left";
  }

  _drawPolicyMarker(ctx, cx, cy, policy) {
    if (!policy.learned) return;
    const isJump = policy.action >= 3;
    const q = policy.maxQ;

    let fg = "#e2e8f0";
    let bg = "rgba(15, 23, 42, 0.72)";
    let border = "rgba(148, 163, 184, 0.35)";

    if (isJump) {
      fg = "#fef08a";
      bg = "rgba(202, 138, 4, 0.34)";
      border = "rgba(250, 204, 21, 0.85)";
    } else if (q >= 40) {
      fg = "#86efac";
      bg = "rgba(22, 163, 74, 0.28)";
      border = "rgba(74, 222, 128, 0.72)";
    } else if (q > 0) {
      fg = "#bae6fd";
      bg = "rgba(14, 165, 233, 0.22)";
      border = "rgba(56, 189, 248, 0.55)";
    } else if (q < -5) {
      fg = "#fca5a5";
      bg = "rgba(220, 38, 38, 0.25)";
      border = "rgba(248, 113, 113, 0.65)";
    }

    const r = 9;
    roundRectPath(ctx, cx - r, cy - r, r * 2, r * 2, 5);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = "bold 12px 'Segoe UI Symbol', 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ACTION_ARROWS[policy.action] || "•", cx, cy + 0.5);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  _drawPolicyOverlay(ctx, engine, agent) {
    if (!agent) return;
    ctx.save();

    for (let xBin = 0; xBin < N_X_BINS; xBin++) {
      const cx = xBin * X_BIN_SIZE + X_BIN_SIZE / 2;
      if (cx > WIDTH - 10) continue;

      // 1) Política no chão (omite dentro de buracos)
      const inPit = engine.pits.some((p) => cx >= p.x + 6 && cx <= p.x + p.width - 6);
      if (!inPit) {
        const polGround = agent.getPolicyForBin(xBin, 0);
        this._drawPolicyMarker(ctx, cx, GROUND_Y - 14, polGround);
      }

      // 2) Política em plataformas elevadas
      for (const plat of engine.platforms) {
        if (cx >= plat.x + 6 && cx <= plat.x + plat.width - 6) {
          const polPlat = agent.getPolicyForBin(xBin, 1);
          this._drawPolicyMarker(ctx, cx, plat.y - 14, polPlat);
          break;
        }
      }
    }

    ctx.restore();
  }

  render(engine, { extraHud = null, isHuman = false, editorState = null, policyAgent = null, dt = 1 / 60 } = {}) {
    this._updateEffects(engine, dt);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.bgCanvas, 0, 0);
    this._drawClouds(ctx);
    this._drawGround(ctx, engine);
    this._drawPlatforms(ctx, engine);
    this._drawTraps(ctx, engine);
    this._drawObstacles(ctx, engine);
    this._drawFlag(ctx, engine);
    if (!editorState && policyAgent) {
      this._drawPolicyOverlay(ctx, engine, policyAgent);
    }
    this._drawPlayer(ctx, engine);
    this._drawEditorOverlay(ctx, editorState);
    this._drawParticles(ctx);
    this._drawHud(ctx, engine, extraHud);
    if (!editorState) {
      this._drawOverlay(ctx, engine, isHuman);
    }
  }
}

/**
 * Desenha a curva de aprendizado (recompensa por época + média móvel de 20) em alta nitidez.
 */
export function drawLearningChart(canvas, rewards, epsilons = [], size = null) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let cssW = size?.cssW;
  let cssH = size?.cssH;
  if (!cssW || !cssH) {
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(240, Math.floor(rect.width || 480));
    cssH = Math.max(120, Math.floor(rect.height || 148));
  }
  const targetW = Math.floor(cssW * dpr);
  const targetH = Math.floor(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const padL = cssW < 380 ? 34 : 42;
  const padR = 10;
  const padT = 10;
  const padB = 18;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;

  roundRectPath(ctx, padL, padT, plotW, plotH, 6);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1;
  ctx.stroke();

  if (rewards.length < 2) {
    const fontSize = cssW < 380 ? 11 : 12;
    ctx.font = `${fontSize}px 'Segoe UI', system-ui, sans-serif`;
    ctx.fillStyle = "#64748b";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cx = padL + plotW / 2;
    const cy = padT + plotH / 2;
    ctx.fillText("Clique em 'Iniciar' ou '+100 Épocas'", cx, cy - fontSize * 0.75);
    ctx.fillText("para acompanhar a curva de aprendizado.", cx, cy + fontSize * 0.75);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    return;
  }

  let yMin = -110;
  let yMax = 210;
  for (const r of rewards) {
    if (r < yMin) yMin = r;
    if (r > yMax) yMax = r;
  }
  const spanY = Math.max(1, yMax - yMin);
  const n = rewards.length;

  const toX = (i) => padL + 6 + (i / Math.max(1, n - 1)) * (plotW - 12);
  const toY = (v) => padT + plotH - 6 - ((v - yMin) / spanY) * (plotH - 12);

  ctx.font = "10px 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const ref of [yMin, 0, yMax]) {
    const gy = toY(ref);
    ctx.strokeStyle = "#243046";
    ctx.beginPath();
    ctx.moveTo(padL + 1, gy);
    ctx.lineTo(padL + plotW - 1, gy);
    ctx.stroke();
    ctx.fillStyle = "#64748b";
    ctx.fillText(ref.toFixed(0), padL - 6, gy);
  }

  ctx.strokeStyle = "rgba(96, 165, 250, 0.72)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = toX(i);
    const y = toY(rewards[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const windowSize = 20;
  let running = 0;
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    running += rewards[i];
    if (i >= windowSize) running -= rewards[i - windowSize];
    const ma = running / Math.min(windowSize, i + 1);
    const x = toX(i);
    const y = toY(ma);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Linha pontilhada de ε (exploração 0..1)
  if (epsilons && epsilons.length >= 2) {
    const en = epsilons.length;
    ctx.save();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.78)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let i = 0; i < en; i++) {
      const x = padL + 6 + (i / Math.max(1, n - 1)) * (plotW - 12);
      const y = padT + plotH - 6 - Math.max(0, Math.min(1, epsilons[i])) * (plotH - 12);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "9px 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = "rgba(245, 158, 11, 0.78)";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText("ε 100%", padL + plotW - 5, padT + 4);
    ctx.textBaseline = "bottom";
    ctx.fillText("0%", padL + plotW - 5, padT + plotH - 3);
    ctx.restore();
  }

  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#64748b";
  ctx.fillText(`Épocas: 1 → ${n}`, padL + plotW, padT + plotH + 4);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}
