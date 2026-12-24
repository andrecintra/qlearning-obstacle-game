/**
 * Controlador principal do Q-Learning Studio Web (GitHub Pages).
 * Modos: Q-Learning | Jogar (Humano) | Editor de Níveis interativo.
 */

import {
  ACTION_NAMES,
  Action,
  FPS,
  GROUND_Y,
  HEIGHT,
  ITEM_SIZES,
  ObstacleGameEngine,
  PLAYER_SIZE,
  WIDTH,
  cloneLevelData,
  createEmptyLevel,
  createPresetLevel,
  rectsOverlap,
} from "./engine.js?v=4";
import {
  ACTION_REPEAT,
  MAX_DECISION_STEPS,
  N_STATES,
  QLearningAgent,
  createDefaultConfig,
  createInitialClearedHazards,
  describeState,
  discretizeState,
} from "./qlearning.js?v=4";
import { GameCanvasRenderer, drawLearningChart } from "./renderer.js?v=4";

class QLearningWebApp {
  constructor() {
    this.gameCanvas = document.getElementById("game-canvas");
    this.chartCanvas = document.getElementById("chart-canvas");
    this.renderer = new GameCanvasRenderer(this.gameCanvas);

    // Nível ativo (serializável) + engine headless reutilizável
    this.currentPresetId = "level1";
    this.currentLevel = createPresetLevel("level1");
    this.engine = new ObstacleGameEngine(this.currentLevel);
    this.headlessEngine = new ObstacleGameEngine(this.currentLevel);

    this.config = createDefaultConfig();
    this.agent = new QLearningAgent(this.config);

    // Estado da interface
    this.appMode = "rl"; // "rl" | "human" | "editor"
    this.rlMode = "ready"; // "ready" | "training_fast" | "training_live" | "paused" | "demo" | "done"
    this.previousTrainingMode = null;
    this._liveInterrupted = false;
    this.watchEvery = 10;
    this.visualFps = 60;
    this.showPolicyOverlay = true;

    // Estado do editor de níveis
    this.editorTool = "obstacle"; // "obstacle" | "trap" | "pit" | "platform" | "flag" | "start" | "eraser"
    this.editorMouse = null; // { x, y } em coordenadas lógicas do canvas

    // Estado do bloco de decisão ao vivo (ACTION_REPEAT = 6)
    this.liveFramesLeft = 0;
    this.liveDecisionSteps = 0;
    this.liveBlockReward = 0;
    this.liveEpReward = 0;
    this.liveStartState = 0;
    this.liveBlockStartX = 0;
    this.liveAction = Action.IDLE;
    this.liveExplored = false;
    this.liveClearedHazards = new Set();
    this.liveTdSum = 0;
    this.liveTdCount = 0;
    this.liveEndPauseSec = 0;

    this.simAccumulator = 0;
    this.humanAccumulator = 0;
    this.lastTimestamp = null;

    this.currentState = discretizeState(this.engine);
    this.lastAction = Action.IDLE;
    this.lastExplored = false;

    // Dirty flags e cache de dimensões do gráfico (evita reflow / DOM thrash a 60–144 FPS)
    this._uiDirty = true;
    this._chartDirty = true;
    this._qBarsDirty = true;
    this._lastEpisodeRendered = -1;
    this._lastStateRendered = -1;
    this._lastActionRendered = -1;
    this.chartSize = { cssW: 480, cssH: 152 };

    // Teclado / touch (Modo Humano)
    this.keysDown = new Set();
    this.touchState = { left: false, right: false, jump: false };

    this._cacheElements();
    this._buildQBars();
    this._setupChartObserver();
    this._bindEvents();
    this._markDirty(true, true, true);
    this._syncUI();

    this.rafId = requestAnimationFrame((ts) => this._loop(ts));
  }

  _cacheElements() {
    this.tabRl = document.getElementById("tab-rl");
    this.tabHuman = document.getElementById("tab-human");
    this.tabEditor = document.getElementById("tab-editor");
    this.humanControls = document.getElementById("human-controls");
    this.editorControls = document.getElementById("editor-controls");

    this.toolButtons = Array.from(document.querySelectorAll(".tool-btn"));
    this.presetButtons = Array.from(document.querySelectorAll(".preset-btn[data-preset]"));
    this.btnClearLevel = document.getElementById("btn-clear-level");
    this.btnEditorTest = document.getElementById("btn-editor-test");
    this.btnEditorTrain = document.getElementById("btn-editor-train");

    this.panelLevelSub = document.getElementById("panel-level-sub");
    this.statusBadge = document.getElementById("status-badge");
    this.btnStart = document.getElementById("btn-start");
    this.btnDemo = document.getElementById("btn-demo");
    this.btnSkip = document.getElementById("btn-skip");
    this.btnReset = document.getElementById("btn-reset");

    this.slAlpha = document.getElementById("sl-alpha");
    this.slGamma = document.getElementById("sl-gamma");
    this.slEps0 = document.getElementById("sl-eps0");
    this.slDecay = document.getElementById("sl-decay");
    this.slTotal = document.getElementById("sl-total");
    this.slWatch = document.getElementById("sl-watch");
    this.slFps = document.getElementById("sl-fps");
    this.tgShaping = document.getElementById("tg-shaping");
    this.tgPolicy = document.getElementById("tg-policy");

    this.valAlpha = document.getElementById("val-alpha");
    this.valGamma = document.getElementById("val-gamma");
    this.valEps0 = document.getElementById("val-eps0");
    this.valDecay = document.getElementById("val-decay");
    this.valTotal = document.getElementById("val-total");
    this.valWatch = document.getElementById("val-watch");
    this.valFps = document.getElementById("val-fps");
    this.valShaping = document.getElementById("val-shaping");
    this.valPolicy = document.getElementById("val-policy");

    this.mEpisode = document.getElementById("m-episode");
    this.mEpsilon = document.getElementById("m-epsilon");
    this.mWinrate = document.getElementById("m-winrate");
    this.mStates = document.getElementById("m-states");

    this.chartMeta = document.getElementById("chart-meta");
    this.qStateLabel = document.getElementById("qstate-label");
    this.qBarsContainer = document.getElementById("qbars-container");
    this.qLastHint = document.getElementById("qlast-hint");

    this.diagMeta = document.getElementById("diag-meta");
    this.segWin = document.getElementById("seg-win");
    this.segHit = document.getElementById("seg-hit");
    this.segFall = document.getElementById("seg-fall");
    this.segTimeout = document.getElementById("seg-timeout");
    this.outWin = document.getElementById("out-win");
    this.outHit = document.getElementById("out-hit");
    this.outFall = document.getElementById("out-fall");
    this.outTimeout = document.getElementById("out-timeout");
    this.mTdError = document.getElementById("m-td-error");
    this.mAvgWinSteps = document.getElementById("m-avg-win-steps");
    this.mBestSteps = document.getElementById("m-best-steps");
  }

  _buildQBars() {
    this.qBarEls = ACTION_NAMES.map((name) => {
      const row = document.createElement("div");
      row.className = "qbar-row";

      const label = document.createElement("span");
      label.className = "qbar-name";
      label.textContent = name;

      const track = document.createElement("div");
      track.className = "qbar-track";
      const center = document.createElement("div");
      center.className = "qbar-center";
      const fill = document.createElement("div");
      fill.className = "qbar-fill pos";
      track.appendChild(center);
      track.appendChild(fill);

      const val = document.createElement("span");
      val.className = "qbar-val";
      val.textContent = "+0.0";

      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(val);
      this.qBarsContainer.appendChild(row);
      return { row, fill, val };
    });
  }

  _setupChartObserver() {
    const updateSize = (w, h) => {
      const cssW = Math.max(240, Math.floor(w || 480));
      const cssH = Math.max(120, Math.floor(h || 152));
      if (cssW !== this.chartSize.cssW || cssH !== this.chartSize.cssH) {
        this.chartSize = { cssW, cssH };
        this._chartDirty = true;
      }
    };
    const rect = this.chartCanvas.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    if (typeof ResizeObserver !== "undefined") {
      this._chartObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateSize(entry.contentRect.width, entry.contentRect.height);
        }
      });
      this._chartObserver.observe(this.chartCanvas.parentElement || this.chartCanvas);
    } else {
      window.addEventListener("resize", () => {
        const r = this.chartCanvas.getBoundingClientRect();
        updateSize(r.width, r.height);
      });
    }
  }

  _markDirty(ui = true, qBars = false, chart = false) {
    if (ui) this._uiDirty = true;
    if (qBars) this._qBarsDirty = true;
    if (chart) this._chartDirty = true;
  }

  _syncHudStatsFromHeadless() {
    this.engine.attempts = this.headlessEngine.attempts;
    this.engine.wins = this.headlessEngine.wins;
    this.engine.bestSteps = this.headlessEngine.bestSteps;
  }

  _syncHeadlessStatsFromEngine() {
    this.headlessEngine.attempts = this.engine.attempts;
    this.headlessEngine.wins = this.engine.wins;
    this.headlessEngine.bestSteps = this.engine.bestSteps;
  }

  _bindEvents() {
    this.tabRl.addEventListener("click", () => this.setAppMode("rl"));
    this.tabHuman.addEventListener("click", () => this.setAppMode("human"));
    this.tabEditor.addEventListener("click", () => this.setAppMode("editor"));

    // Ferramentas do Editor
    for (const btn of this.toolButtons) {
      btn.addEventListener("click", () => {
        this.editorTool = btn.dataset.tool;
        for (const b of this.toolButtons) {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        }
      });
    }

    // Presets
    for (const btn of this.presetButtons) {
      btn.addEventListener("click", () => {
        this.loadPreset(btn.dataset.preset);
      });
    }

    this.btnClearLevel.addEventListener("click", () => {
      this.currentPresetId = null;
      this._highlightPresetButton(null);
      this._applyLevelChange(createEmptyLevel());
    });

    this.btnEditorTest.addEventListener("click", () => {
      this.setAppMode("human");
    });

    this.btnEditorTrain.addEventListener("click", () => {
      this.setAppMode("rl");
      this.resetTraining();
      this.toggleStartPause();
    });

    // Interação de mouse no Canvas (Editor de Níveis)
    this.gameCanvas.addEventListener("mousemove", (e) => {
      if (this.appMode !== "editor") return;
      this.editorMouse = this._canvasCoords(e);
    });

    this.gameCanvas.addEventListener("mouseleave", () => {
      this.editorMouse = null;
    });

    this.gameCanvas.addEventListener("contextmenu", (e) => {
      if (this.appMode !== "editor") return;
      e.preventDefault();
      const pos = this._canvasCoords(e);
      this._eraseAt(pos.x, pos.y);
    });

    this.gameCanvas.addEventListener("mousedown", (e) => {
      if (this.appMode !== "editor") return;
      if (e.button !== 0) return;
      const pos = this._canvasCoords(e);
      this.editorMouse = pos;
      this._applyEditorClick(pos.x, pos.y);
    });

    // Botões do painel de treino
    this.btnStart.addEventListener("click", () => this.toggleStartPause());
    this.btnDemo.addEventListener("click", () => this.startDemo());
    this.btnSkip.addEventListener("click", () => this.skipEpisodes(100));
    this.btnReset.addEventListener("click", () => this.resetTraining());

    // Sliders
    this.slAlpha.addEventListener("input", () => {
      const v = parseFloat(this.slAlpha.value);
      this.agent.config.alpha = v;
      this.valAlpha.textContent = v.toFixed(2);
    });
    this.slGamma.addEventListener("input", () => {
      const v = parseFloat(this.slGamma.value);
      this.agent.config.gamma = v;
      this.valGamma.textContent = v.toFixed(2);
    });
    this.slEps0.addEventListener("input", () => {
      const v = parseFloat(this.slEps0.value);
      this.agent.config.epsilonStart = v;
      if (this.agent.episode === 0) this.agent.epsilon = v;
      this.valEps0.textContent = v.toFixed(2);
      this._markDirty(true, false, false);
    });
    this.slDecay.addEventListener("input", () => {
      const v = parseFloat(this.slDecay.value);
      this.agent.config.epsilonDecay = v;
      this.valDecay.textContent = v.toFixed(3);
    });
    this.slTotal.addEventListener("input", () => {
      const v = parseInt(this.slTotal.value, 10);
      this.agent.config.totalEpisodes = v;
      this.valTotal.textContent = `${v}`;
      if (this.rlMode === "done" && v > this.agent.episode) {
        this.rlMode = "paused";
      }
      this._markDirty(true, false, false);
    });
    this.slWatch.addEventListener("input", () => {
      const v = parseInt(this.slWatch.value, 10);
      this.watchEvery = v;
      this.valWatch.textContent = `${v}`;
    });
    this.slFps.addEventListener("input", () => {
      const v = parseInt(this.slFps.value, 10);
      this.visualFps = v;
      this.valFps.textContent = `${v}`;
    });
    this.tgShaping.addEventListener("change", () => {
      const checked = this.tgShaping.checked;
      this.agent.config.useShaping = checked;
      this.valShaping.textContent = checked ? "ON" : "OFF";
      this.valShaping.classList.toggle("on", checked);
    });
    this.tgPolicy.addEventListener("change", () => {
      const checked = this.tgPolicy.checked;
      this.showPolicyOverlay = checked;
      this.valPolicy.textContent = checked ? "ON" : "OFF";
      this.valPolicy.classList.toggle("on", checked);
    });

    // Teclado (protegido contra conflitos com modificadores e foco em elementos interativos)
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      const isInteractive =
        tag === "INPUT" ||
        tag === "BUTTON" ||
        tag === "SUMMARY" ||
        tag === "A" ||
        tag === "SELECT" ||
        tag === "TEXTAREA";

      if (this.appMode === "human") {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(e.code) && !isInteractive) {
          e.preventDefault();
        }
        this.keysDown.add(e.code);
        if (e.code === "KeyR" && !isInteractive) {
          this.engine.reset(true);
          this._markDirty(true, true, false);
        } else if (
          this.engine.status !== "playing" &&
          (e.code === "Space" || e.code === "Enter") &&
          !isInteractive
        ) {
          this.engine.reset(true);
          this._markDirty(true, true, false);
        }
      } else if (this.appMode === "rl" && !isInteractive) {
        if (e.code === "Space") {
          e.preventDefault();
          this.toggleStartPause();
        } else if (e.code === "KeyD") {
          this.startDemo();
        } else if (e.code === "KeyR") {
          this.resetTraining();
        }
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.keysDown.clear();
      this.touchState.left = false;
      this.touchState.right = false;
      this.touchState.jump = false;
    });

    // Controles touch (mobile / clique)
    const bindHold = (id, key) => {
      const btn = document.getElementById(id);
      const down = (ev) => {
        ev.preventDefault();
        this.touchState[key] = true;
      };
      const up = (ev) => {
        ev.preventDefault();
        this.touchState[key] = false;
      };
      btn.addEventListener("pointerdown", down);
      btn.addEventListener("pointerup", up);
      btn.addEventListener("pointerleave", up);
      btn.addEventListener("pointercancel", up);
    };
    bindHold("touch-left", "left");
    bindHold("touch-right", "right");
    bindHold("touch-jump", "jump");
    document.getElementById("touch-reset").addEventListener("click", () => {
      this.engine.reset(true);
      this._markDirty(true, true, false);
    });
  }

  _canvasCoords(event) {
    const rect = this.gameCanvas.getBoundingClientRect();
    const scaleX = WIDTH / Math.max(1, rect.width);
    const scaleY = HEIGHT / Math.max(1, rect.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  _highlightPresetButton(presetId) {
    for (const btn of this.presetButtons) {
      const active = btn.dataset.preset === presetId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  loadPreset(presetId) {
    this.currentPresetId = presetId;
    this._highlightPresetButton(presetId);
    this._applyLevelChange(createPresetLevel(presetId));
  }

  _applyLevelChange(levelData) {
    this.currentLevel = cloneLevelData(levelData);
    this.engine.loadLevel(this.currentLevel, true);
    this.headlessEngine.loadLevel(this.currentLevel, true);
    this.agent.resetTraining();
    this._currentStateReset();
    this.rlMode = "ready";
    this.previousTrainingMode = null;
    this._liveInterrupted = true;
    this._markDirty(true, true, true);
    this._syncUI();
  }

  _currentStateReset() {
    this.currentState = discretizeState(this.engine);
    this.lastAction = Action.IDLE;
    this.lastExplored = false;
    this.liveClearedHazards = createInitialClearedHazards(this.engine);
    this.liveFramesLeft = 0;
    this.liveDecisionSteps = 0;
    this.liveBlockReward = 0;
    this.liveEpReward = 0;
    this.liveTdSum = 0;
    this.liveTdCount = 0;
    this.liveEndPauseSec = 0;
  }

  _findSupportY(xCenter, width, clickY, ignorePlatformIndex = -1) {
    const left = xCenter - width / 2;
    const right = xCenter + width / 2;
    for (let i = 0; i < this.currentLevel.platforms.length; i++) {
      if (i === ignorePlatformIndex) continue;
      const plat = this.currentLevel.platforms[i];
      if (right > plat.x + 8 && left < plat.x + plat.width - 8) {
        if (Math.abs(clickY - plat.y) <= 55) {
          return { y: plat.y, isPlatform: true };
        }
      }
    }
    return { y: GROUND_Y, isPlatform: false };
  }

  _isSupportedByPlatform(item, plat) {
    const bottom = item.y + item.height;
    return (
      Math.abs(bottom - plat.y) <= 4 &&
      item.x + item.width > plat.x + 4 &&
      item.x < plat.x + plat.width - 4
    );
  }

  _overlapsAnyPit(x, width) {
    for (const pit of this.engine.pits) {
      if (x < pit.x + pit.width && x + width > pit.x) return true;
    }
    return false;
  }

  _isContainedInPit(x, width) {
    for (const pit of this.engine.pits) {
      if (x >= pit.x && x + width <= pit.x + pit.width) return true;
    }
    return false;
  }

  _computeEditorPreview(mx, my) {
    const startRect = {
      x: this.currentLevel.startX,
      y: this.currentLevel.startY,
      width: PLAYER_SIZE,
      height: PLAYER_SIZE,
    };
    const flagRect = this.currentLevel.flag;

    if (this.editorTool === "pit") {
      const size = ITEM_SIZES.pit;
      const x = Math.max(0, Math.min(WIDTH - size.width, Math.round((mx - size.width / 2) / 10) * 10));
      const rect = { x, y: GROUND_Y, width: size.width, height: size.height };
      const hitsStart =
        startRect.y + startRect.height >= GROUND_Y - 4 &&
        x < startRect.x + startRect.width + 10 &&
        x + size.width > startRect.x - 10;
      const hitsFlag =
        flagRect.y + flagRect.height >= GROUND_Y - 4 &&
        x < flagRect.x + flagRect.width + 10 &&
        x + size.width > flagRect.x - 10;
      const duplicate = this._isContainedInPit(x, size.width);
      const hitsGroundHazard =
        this.currentLevel.obstacles.some(
          (o) => o.y + o.height >= GROUND_Y - 4 && x < o.x + o.width && x + size.width > o.x
        ) ||
        this.currentLevel.traps.some(
          (t) => t.y + t.height >= GROUND_Y - 4 && x < t.x + t.width && x + size.width > t.x
        );
      return {
        ...rect,
        kind: "pit",
        valid: !hitsStart && !hitsFlag && !duplicate && !hitsGroundHazard,
      };
    }

    if (this.editorTool === "platform") {
      const size = ITEM_SIZES.platform;
      const x = Math.max(10, Math.min(WIDTH - size.width - 10, Math.round((mx - size.width / 2) / 10) * 10));
      const y = Math.max(245, Math.min(315, Math.round((my - size.height / 2) / 15) * 15));
      const rect = { x, y, width: size.width, height: size.height };
      const blocked =
        rectsOverlap(rect, startRect) ||
        rectsOverlap(rect, flagRect) ||
        this.currentLevel.obstacles.some((o) => rectsOverlap(rect, o)) ||
        this.currentLevel.traps.some((t) => rectsOverlap(rect, t)) ||
        this.currentLevel.platforms.some((pl) => rectsOverlap(rect, pl));
      return { ...rect, kind: "platform", valid: !blocked };
    }

    if (this.editorTool === "obstacle" || this.editorTool === "trap") {
      const size = ITEM_SIZES[this.editorTool];
      const x = Math.max(10, Math.min(WIDTH - size.width - 10, Math.round((mx - size.width / 2) / 10) * 10));
      const sup = this._findSupportY(x + size.width / 2, size.width, my);
      const y = sup.y - size.height;
      const rect = { x, y, width: size.width, height: size.height };
      const inPit = !sup.isPlatform && this._overlapsAnyPit(x, size.width);
      const blocked =
        inPit ||
        rectsOverlap(rect, startRect) ||
        rectsOverlap(rect, flagRect) ||
        this.currentLevel.obstacles.some((o) => rectsOverlap(rect, o)) ||
        this.currentLevel.traps.some((t) => rectsOverlap(rect, t));
      return { ...rect, kind: this.editorTool, valid: !blocked };
    }

    if (this.editorTool === "flag") {
      const size = ITEM_SIZES.flag;
      const x = Math.max(20, Math.min(WIDTH - size.width - 20, Math.round((mx - size.width / 2) / 10) * 10));
      const sup = this._findSupportY(x + size.width / 2, size.width, my);
      const y = sup.y - size.height;
      const rect = { x, y, width: size.width, height: size.height };
      const inPit = !sup.isPlatform && this._overlapsAnyPit(x, size.width);
      const blocked =
        inPit ||
        rectsOverlap(rect, startRect) ||
        this.currentLevel.obstacles.some((o) => rectsOverlap(rect, o)) ||
        this.currentLevel.traps.some((t) => rectsOverlap(rect, t));
      return { ...rect, kind: "flag", valid: !blocked };
    }

    if (this.editorTool === "start") {
      const x = Math.max(10, Math.min(WIDTH - PLAYER_SIZE - 10, Math.round((mx - PLAYER_SIZE / 2) / 10) * 10));
      const sup = this._findSupportY(x + PLAYER_SIZE / 2, PLAYER_SIZE, my);
      const y = sup.y - PLAYER_SIZE;
      const rect = { x, y, width: PLAYER_SIZE, height: PLAYER_SIZE };
      const inPit = !sup.isPlatform && this._overlapsAnyPit(x, PLAYER_SIZE);
      const blocked =
        inPit ||
        rectsOverlap(rect, flagRect) ||
        this.currentLevel.obstacles.some((o) => rectsOverlap(rect, o)) ||
        this.currentLevel.traps.some((t) => rectsOverlap(rect, t));
      return { ...rect, kind: "start", valid: !blocked };
    }

    return null;
  }

  _findErasableAt(mx, my) {
    for (let i = this.currentLevel.traps.length - 1; i >= 0; i--) {
      const t = this.currentLevel.traps[i];
      if (mx >= t.x - 4 && mx <= t.x + t.width + 4 && my >= t.y - 4 && my <= t.y + t.height + 4) {
        return { list: "traps", index: i, ...t };
      }
    }
    for (let i = this.currentLevel.obstacles.length - 1; i >= 0; i--) {
      const o = this.currentLevel.obstacles[i];
      if (mx >= o.x - 4 && mx <= o.x + o.width + 4 && my >= o.y - 12 && my <= o.y + o.height + 4) {
        return { list: "obstacles", index: i, ...o };
      }
    }
    for (let i = this.currentLevel.platforms.length - 1; i >= 0; i--) {
      const pl = this.currentLevel.platforms[i];
      if (mx >= pl.x - 4 && mx <= pl.x + pl.width + 4 && my >= pl.y - 4 && my <= pl.y + pl.height + 4) {
        return { list: "platforms", index: i, ...pl };
      }
    }
    for (let i = this.currentLevel.pits.length - 1; i >= 0; i--) {
      const p = this.currentLevel.pits[i];
      if (mx >= p.x && mx <= p.x + p.width && my >= GROUND_Y - 24 && my <= HEIGHT) {
        return { list: "pits", index: i, x: p.x, y: GROUND_Y, width: p.width, height: HEIGHT - GROUND_Y };
      }
    }
    return null;
  }

  _eraseAt(mx, my) {
    const target = this._findErasableAt(mx, my);
    if (!target) return false;

    if (target.list === "platforms") {
      const plat = this.currentLevel.platforms[target.index];
      // Remove perigos apoiados na plataforma apagada e recoloca início/bandeira no solo
      this.currentLevel.obstacles = this.currentLevel.obstacles.filter(
        (o) => !this._isSupportedByPlatform(o, plat)
      );
      this.currentLevel.traps = this.currentLevel.traps.filter(
        (t) => !this._isSupportedByPlatform(t, plat)
      );
      const startBox = {
        x: this.currentLevel.startX,
        y: this.currentLevel.startY,
        width: PLAYER_SIZE,
        height: PLAYER_SIZE,
      };
      if (this._isSupportedByPlatform(startBox, plat)) {
        this.currentLevel.startY = GROUND_Y - PLAYER_SIZE;
        if (this._overlapsAnyPit(this.currentLevel.startX, PLAYER_SIZE)) {
          this.currentLevel.startX = 70;
        }
      }
      if (this._isSupportedByPlatform(this.currentLevel.flag, plat)) {
        this.currentLevel.flag.y = GROUND_Y - this.currentLevel.flag.height;
        if (this._overlapsAnyPit(this.currentLevel.flag.x, this.currentLevel.flag.width)) {
          this.currentLevel.flag.x = 780;
        }
      }
    }

    this.currentLevel[target.list].splice(target.index, 1);
    this.currentLevel.name = "Nível Customizado";
    this.currentPresetId = null;
    this._highlightPresetButton(null);
    this._applyLevelChange(this.currentLevel);
    return true;
  }

  _applyEditorClick(mx, my) {
    if (this.editorTool === "eraser") {
      this._eraseAt(mx, my);
      return;
    }

    const preview = this._computeEditorPreview(mx, my);
    if (!preview || !preview.valid) return;

    if (preview.kind === "pit") {
      this.currentLevel.pits.push({ x: preview.x, width: preview.width });
    } else if (preview.kind === "platform") {
      this.currentLevel.platforms.push({
        x: preview.x,
        y: preview.y,
        width: preview.width,
        height: preview.height,
      });
    } else if (preview.kind === "obstacle") {
      this.currentLevel.obstacles.push({
        x: preview.x,
        y: preview.y,
        width: preview.width,
        height: preview.height,
      });
    } else if (preview.kind === "trap") {
      this.currentLevel.traps.push({
        x: preview.x,
        y: preview.y,
        width: preview.width,
        height: preview.height,
      });
    } else if (preview.kind === "flag") {
      this.currentLevel.flag = {
        x: preview.x,
        y: preview.y,
        width: preview.width,
        height: preview.height,
      };
    } else if (preview.kind === "start") {
      this.currentLevel.startX = preview.x;
      this.currentLevel.startY = preview.y;
    }

    this.currentLevel.name = "Nível Customizado";
    this.currentPresetId = null;
    this._highlightPresetButton(null);
    this._applyLevelChange(this.currentLevel);
  }

  _ensureTotalEpisodesCovers(target) {
    if (target > this.agent.config.totalEpisodes) {
      this.agent.config.totalEpisodes = target;
      if (target > parseInt(this.slTotal.max, 10)) {
        this.slTotal.max = `${target}`;
      }
      this.slTotal.value = `${target}`;
      this.valTotal.textContent = `${target}`;
    }
  }

  setAppMode(mode) {
    this.appMode = mode;
    const isRl = mode === "rl";
    const isHuman = mode === "human";
    const isEditor = mode === "editor";

    this.tabRl.classList.toggle("active", isRl);
    this.tabRl.setAttribute("aria-selected", String(isRl));
    this.tabHuman.classList.toggle("active", isHuman);
    this.tabHuman.setAttribute("aria-selected", String(isHuman));
    this.tabEditor.classList.toggle("active", isEditor);
    this.tabEditor.setAttribute("aria-selected", String(isEditor));

    this.humanControls.classList.toggle("hidden", !isHuman);
    this.editorControls.classList.toggle("hidden", !isEditor);
    this.gameCanvas.classList.toggle("editor-cursor", isEditor);

    if (isHuman || isEditor) {
      if (this.rlMode === "training_fast" || this.rlMode === "training_live" || this.rlMode === "demo") {
        this.previousTrainingMode = this.rlMode;
        this.rlMode = "paused";
      }
      this._liveInterrupted = true;
      this.engine.loadLevel(this.currentLevel, true);
      this.currentState = discretizeState(this.engine);
    } else {
      this.engine.loadLevel(this.currentLevel, false);
      this._syncHudStatsFromHeadless();
      this.currentState = discretizeState(this.engine);
    }
    this._markDirty(true, true, false);
    this._syncUI();
  }

  _shouldWatchEpisode(epNumber) {
    return epNumber === 1 || epNumber % this.watchEvery === 0;
  }

  _beginLiveEpisode(demo = false) {
    this.engine.reset(!demo);
    this._syncHeadlessStatsFromEngine();
    this.liveFramesLeft = 0;
    this.liveDecisionSteps = 0;
    this.liveBlockReward = 0;
    this.liveEpReward = 0;
    this.liveClearedHazards = createInitialClearedHazards(this.engine);
    this.liveTdSum = 0;
    this.liveTdCount = 0;
    this.liveEndPauseSec = 0;
    this.simAccumulator = 0;
    this._liveInterrupted = false;
    this.currentState = discretizeState(this.engine);
    this.rlMode = demo ? "demo" : "training_live";
    this._markDirty(true, true, false);
  }

  toggleStartPause() {
    if (this.appMode !== "rl") this.setAppMode("rl");

    if (this.rlMode === "training_fast" || this.rlMode === "training_live") {
      this.previousTrainingMode = this.rlMode;
      this.rlMode = "paused";
    } else if (this.rlMode === "demo") {
      this.previousTrainingMode = null;
      this.rlMode = "paused";
    } else if (this.rlMode === "paused") {
      if (this.agent.episode >= this.agent.config.totalEpisodes) {
        this.rlMode = "done";
      } else if (this._liveInterrupted || this.previousTrainingMode !== "training_live") {
        const nextEp = this.agent.episode + 1;
        if (this._shouldWatchEpisode(nextEp)) this._beginLiveEpisode(false);
        else this.rlMode = "training_fast";
      } else {
        this.rlMode = "training_live";
      }
    } else {
      if (this.agent.episode >= this.agent.config.totalEpisodes) {
        this._ensureTotalEpisodesCovers(this.agent.episode + 100);
      }
      const nextEp = this.agent.episode + 1;
      if (this._shouldWatchEpisode(nextEp)) this._beginLiveEpisode(false);
      else this.rlMode = "training_fast";
    }
    this._markDirty(true, false, false);
    this._syncUI();
  }

  startDemo() {
    if (this.appMode !== "rl") this.setAppMode("rl");
    this.previousTrainingMode = null;
    this._beginLiveEpisode(true);
    this._syncUI();
  }

  skipEpisodes(count = 100) {
    if (this.appMode !== "rl") this.setAppMode("rl");
    for (let i = 0; i < count; i++) {
      this.agent.runHeadlessEpisode(this.headlessEngine, false);
    }
    this._syncHudStatsFromHeadless();
    this._ensureTotalEpisodesCovers(this.agent.episode);
    this.engine.reset(false);
    this._liveInterrupted = true;
    this.currentState = discretizeState(this.engine);
    if (
      this.agent.episode >= this.agent.config.totalEpisodes &&
      (this.rlMode === "ready" || this.rlMode === "training_fast" || this.rlMode === "training_live")
    ) {
      this.rlMode = "done";
    } else if (this.rlMode === "training_live") {
      this._beginLiveEpisode(false);
    }
    this._markDirty(true, true, true);
    this._syncUI();
  }

  resetTraining() {
    this.agent.resetTraining();
    this.engine.loadLevel(this.currentLevel, true);
    this.headlessEngine.loadLevel(this.currentLevel, true);
    this._currentStateReset();
    this.previousTrainingMode = null;
    this._liveInterrupted = true;
    this.rlMode = "ready";
    this._markDirty(true, true, true);
    this._syncUI();
  }

  _readHumanAction() {
    const left = this.keysDown.has("ArrowLeft") || this.keysDown.has("KeyA") || this.touchState.left;
    const right = this.keysDown.has("ArrowRight") || this.keysDown.has("KeyD") || this.touchState.right;
    const jump =
      this.keysDown.has("ArrowUp") ||
      this.keysDown.has("Space") ||
      this.keysDown.has("KeyW") ||
      this.touchState.jump;

    if (right && !left) return jump ? Action.JUMP_RIGHT : Action.RIGHT;
    if (left && !right) return jump ? Action.JUMP_LEFT : Action.LEFT;
    if (jump) return Action.JUMP;
    return Action.IDLE;
  }

  _stepLivePhysicsFrame() {
    const demo = this.rlMode === "demo";

    if (this.liveFramesLeft === 0) {
      this.liveStartState = discretizeState(this.engine);
      this.liveBlockStartX = this.engine.playerX;
      const choice = this.agent.chooseAction(this.liveStartState, demo);
      this.liveAction = choice.action;
      this.liveExplored = choice.explored;
      this.liveFramesLeft = ACTION_REPEAT;
      this.liveBlockReward = 0;
      this.lastAction = this.liveAction;
      this.lastExplored = this.liveExplored;
      this.currentState = this.liveStartState;
      this._markDirty(true, true, false);
    }

    const oldX = this.engine.playerX;
    const res = this.engine.step(this.liveAction);
    this.renderer.spawnEventParticles(this.engine, res.info.event);

    const stepR = this.agent.applyShaping(
      this.engine,
      oldX,
      res.reward,
      res.done,
      this.liveClearedHazards
    );
    this.liveBlockReward += stepR;
    this.liveEpReward += stepR;
    this.liveFramesLeft -= 1;

    const nextState = discretizeState(this.engine);
    if (nextState !== this.currentState) {
      this.currentState = nextState;
      this._qBarsDirty = true;
    }

    if (res.done || this.liveFramesLeft === 0) {
      const pot = this.agent.applyDecisionPotential(this.engine, this.liveBlockStartX, res.done);
      this.liveBlockReward += pot;
      this.liveEpReward += pot;
      if (!demo) {
        const td = this.agent.update(
          this.liveStartState,
          this.liveAction,
          this.liveBlockReward,
          nextState,
          res.done
        );
        this.liveTdSum += Math.abs(td);
        this.liveTdCount += 1;
        this._qBarsDirty = true;
      }
      this.liveDecisionSteps += 1;
      this.liveFramesLeft = 0;
    }

    if (res.done || this.liveDecisionSteps >= MAX_DECISION_STEPS) {
      this._syncHeadlessStatsFromEngine();
      if (!demo) {
        const won = this.engine.status === "won";
        const outcome = won
          ? "win"
          : res.done
          ? this.engine.deathReason === "fall"
            ? "fall"
            : "hit"
          : "timeout";
        const meanAbsTd = this.liveTdCount > 0 ? this.liveTdSum / this.liveTdCount : 0;
        this.agent.recordEpisode(
          this.liveEpReward,
          won,
          this.engine.steps,
          true,
          outcome,
          meanAbsTd
        );
        this._markDirty(true, true, true);
      }
      this.liveEndPauseSec = demo ? 0.55 : 0.35;
    }
  }

  _updateSimulation(dt) {
    if (this.appMode === "editor") {
      return;
    }

    if (this.appMode === "human") {
      this.humanAccumulator += dt * FPS;
      const steps = Math.min(4, Math.floor(this.humanAccumulator));
      if (steps > 0) {
        this.humanAccumulator -= steps;
        for (let i = 0; i < steps; i++) {
          if (this.engine.status === "playing") {
            const act = this._readHumanAction();
            const res = this.engine.step(act);
            this.renderer.spawnEventParticles(this.engine, res.info.event);
          }
        }
        const st = discretizeState(this.engine);
        if (st !== this.currentState) {
          this.currentState = st;
          this._qBarsDirty = true;
        }
      }
      return;
    }

    if (this.rlMode === "training_fast") {
      let ran = 0;
      for (let i = 0; i < 5; i++) {
        if (this.agent.episode >= this.agent.config.totalEpisodes) {
          this.rlMode = "done";
          break;
        }
        const nextEp = this.agent.episode + 1;
        if (this._shouldWatchEpisode(nextEp)) {
          this._beginLiveEpisode(false);
          break;
        }
        this.agent.runHeadlessEpisode(this.headlessEngine, false);
        ran += 1;
      }
      if (ran > 0) {
        this._syncHudStatsFromHeadless();
        this._markDirty(true, true, true);
      } else {
        this._uiDirty = true;
      }
    } else if (this.rlMode === "training_live" || this.rlMode === "demo") {
      // Pausa entre episódios medida em segundos reais (independe do slider FPS)
      if (this.liveEndPauseSec > 0) {
        this.liveEndPauseSec = Math.max(0, this.liveEndPauseSec - dt);
        if (this.liveEndPauseSec === 0) {
          if (this.rlMode === "demo") {
            this._beginLiveEpisode(true);
          } else if (this.agent.episode >= this.agent.config.totalEpisodes) {
            this.rlMode = "done";
            this._markDirty(true, false, false);
          } else {
            const nextEp = this.agent.episode + 1;
            if (this._shouldWatchEpisode(nextEp)) {
              this._beginLiveEpisode(false);
            } else {
              this.rlMode = "training_fast";
              this._markDirty(true, false, false);
            }
          }
        }
        return;
      }

      this.simAccumulator += dt * this.visualFps;
      const steps = Math.min(8, Math.floor(this.simAccumulator));
      if (steps > 0) {
        this.simAccumulator -= steps;
        for (let i = 0; i < steps; i++) {
          this._stepLivePhysicsFrame();
          if (this.liveEndPauseSec > 0 || (this.rlMode !== "training_live" && this.rlMode !== "demo")) {
            break;
          }
        }
      }
    }
  }

  _syncUI() {
    if (this._uiDirty) {
      this._uiDirty = false;
      this.panelLevelSub.textContent = `Hiperparâmetros · ${this.currentLevel.name}`;

      if (this.appMode === "editor") {
        this.statusBadge.textContent = "MODO EDITOR DE NÍVEIS";
        this.statusBadge.className = "status-badge editing";
      } else if (this.appMode === "human") {
        this.statusBadge.textContent = "MODO JOGAR (HUMANO)";
        this.statusBadge.className = "status-badge fast";
      } else {
        const badgeMap = {
          ready: ["PRONTO PARA INICIAR", "ready"],
          training_fast: [`TREINANDO RÁPIDO · EP ${this.agent.episode + 1}`, "fast"],
          training_live: [`ASSISTINDO ÉPOCA ${this.agent.episode + 1}`, "live"],
          demo: ["DEMO · POLÍTICA ÓTIMA (ε=0)", "demo"],
          paused: ["PAUSADO", "paused"],
          done: ["TREINO CONCLUÍDO", "done"],
        };
        const [badgeText, badgeCls] = badgeMap[this.rlMode] || badgeMap.ready;
        this.statusBadge.textContent = badgeText;
        this.statusBadge.className = `status-badge ${badgeCls}`;
      }

      const isActive =
        this.appMode === "rl" &&
        (this.rlMode === "training_fast" ||
          this.rlMode === "training_live" ||
          this.rlMode === "demo");
      this.btnStart.textContent = isActive ? "Pausar" : "Iniciar";
      this.btnStart.classList.toggle("paused-action", isActive);

      const wr = this.agent.recentWinRate(20);
      const statesCount = this.agent.learnedStatesCount();
      const bestStr = this.agent.bestWinSteps !== null ? `${this.agent.bestWinSteps}f` : "—";

      this.mEpisode.textContent = `${this.agent.episode} / ${this.agent.config.totalEpisodes}`;
      this.mEpsilon.textContent = this.agent.epsilon.toFixed(3);
      this.mWinrate.textContent = `${wr.toFixed(0)}%`;
      this.mStates.textContent = `${statesCount} / ${N_STATES}`;
      this.chartMeta.textContent = `Vitórias (últ. 20): ${wr.toFixed(0)}% · Recorde: ${bestStr}`;

      const out = this.agent.recentOutcomes(30);
      this.segWin.style.width = `${out.win.toFixed(1)}%`;
      this.segHit.style.width = `${out.hit.toFixed(1)}%`;
      this.segFall.style.width = `${out.fall.toFixed(1)}%`;
      this.segTimeout.style.width = `${out.timeout.toFixed(1)}%`;
      this.outWin.textContent = `${out.win.toFixed(0)}%`;
      this.outHit.textContent = `${out.hit.toFixed(0)}%`;
      this.outFall.textContent = `${out.fall.toFixed(0)}%`;
      this.outTimeout.textContent = `${out.timeout.toFixed(0)}%`;
      this.diagMeta.textContent =
        out.total > 0 ? `Base: últimas ${out.total} épocas` : "Aguardando épocas...";

      const tdErr = this.agent.recentMeanTdError(20);
      this.mTdError.textContent = tdErr !== null ? tdErr.toFixed(2) : "—";
      const avgWinSteps = this.agent.recentAvgWinSteps(20);
      this.mAvgWinSteps.textContent = avgWinSteps !== null ? `${avgWinSteps.toFixed(0)}f` : "—";
      this.mBestSteps.textContent =
        this.agent.bestWinSteps !== null ? `${this.agent.bestWinSteps}f` : "—";
    }

    if (
      this._qBarsDirty ||
      this._lastStateRendered !== this.currentState ||
      this._lastActionRendered !== this.lastAction
    ) {
      this._qBarsDirty = false;
      this._lastStateRendered = this.currentState;
      this._lastActionRendered = this.lastAction;

      this.qStateLabel.textContent = `Estado #${this.currentState}: ${describeState(this.currentState)}`;
      const row = this.agent.getQRow(this.currentState);
      let maxAbs = 10;
      for (let i = 0; i < row.length; i++) {
        if (Math.abs(row[i]) > maxAbs) maxAbs = Math.abs(row[i]);
      }
      const highlightChoice =
        this.appMode === "rl" && (this.rlMode === "training_live" || this.rlMode === "demo");
      for (let i = 0; i < row.length; i++) {
        const val = row[i];
        const el = this.qBarEls[i];
        const isChosen = highlightChoice && i === this.lastAction;
        el.row.classList.toggle("chosen", isChosen);

        const pct = Math.min(50, (Math.abs(val) / maxAbs) * 50);
        if (val >= 0) {
          el.fill.className = "qbar-fill pos";
          el.fill.style.left = "50%";
          el.fill.style.width = `${pct.toFixed(2)}%`;
        } else {
          el.fill.className = "qbar-fill neg";
          el.fill.style.left = `${(50 - pct).toFixed(2)}%`;
          el.fill.style.width = `${pct.toFixed(2)}%`;
        }
        el.val.textContent = `${val >= 0 ? "+" : ""}${val.toFixed(1)}`;
      }

      if (this.rlMode === "ready") {
        this.qLastHint.textContent = `Estados aprendidos: ${this.agent.learnedStatesCount()} / ${N_STATES}`;
      } else if (this.lastExplored) {
        this.qLastHint.textContent = "Última decisão: EXPLORAÇÃO (aleatória)";
      } else {
        this.qLastHint.textContent = "Última decisão: EXPLOITAÇÃO (melhor Q)";
      }
    }

    if (this._chartDirty || this._lastEpisodeRendered !== this.agent.episode) {
      this._chartDirty = false;
      this._lastEpisodeRendered = this.agent.episode;
      drawLearningChart(
        this.chartCanvas,
        this.agent.rewardHistory,
        this.agent.epsilonHistory,
        this.chartSize
      );
    }
  }

  _loop(timestamp) {
    if (this.lastTimestamp === null) this.lastTimestamp = timestamp;
    const dt = Math.min(0.05, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;

    this._updateSimulation(dt);

    let extraHud = null;
    let editorState = null;

    if (this.appMode === "editor") {
      extraHud = "EDITOR";
      editorState = {
        preview:
          this.editorMouse && this.editorTool !== "eraser"
            ? this._computeEditorPreview(this.editorMouse.x, this.editorMouse.y)
            : null,
        eraseTarget:
          this.editorMouse && this.editorTool === "eraser"
            ? this._findErasableAt(this.editorMouse.x, this.editorMouse.y)
            : null,
      };
    } else if (this.appMode === "human") {
      extraHud = "MODO HUMANO";
    } else if (this.rlMode === "training_live") {
      const tag = this.lastExplored ? "EXPL" : "Q";
      extraHud = `Ep ${this.agent.episode + 1} · ε=${this.agent.epsilon.toFixed(2)} · ${ACTION_NAMES[this.lastAction]}(${tag})`;
    } else if (this.rlMode === "demo") {
      extraHud = `DEMO ε=0 · ${ACTION_NAMES[this.lastAction]}`;
    }

    this.renderer.render(this.engine, {
      extraHud,
      isHuman: this.appMode === "human",
      editorState,
      policyAgent: this.appMode === "rl" && this.showPolicyOverlay ? this.agent : null,
      dt,
    });
    this._syncUI();

    this.rafId = requestAnimationFrame((ts) => this._loop(ts));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.__qlearningApp = new QLearningWebApp();
});
