/**
 * Agente tabular de Q-Learning 100% em JavaScript (roda no navegador sem servidor).
 * Generalizado para múltiplos perigos, buracos, plataformas elevadas e bandeira em qualquer direção.
 */

import { ACTION_NAMES, GROUND_Y, PLAYER_SIZE } from "./engine.js?v=4";

export const ACTION_REPEAT = 6;
export const MAX_DECISION_STEPS = 60;
export const X_BIN_SIZE = 30;
export const N_X_BINS = 30;
export const N_AIR_STATES = 4;                  // 0=chão, 1=plataforma, 2=subindo, 3=descendo
export const N_STATES = N_X_BINS * N_AIR_STATES; // 120 estados
export const N_ACTIONS = ACTION_NAMES.length;   // 6 ações
export const SHAPING_WEIGHT = 0.15;
export const CLEAR_HAZARD_BONUS = 25.0;

export function createDefaultConfig() {
  return {
    alpha: 0.25,
    gamma: 0.95,
    epsilonStart: 1.0,
    epsilonMin: 0.02,
    epsilonDecay: 0.985,
    totalEpisodes: 400,
    useShaping: true,
    seed: 42,
  };
}

/** PRNG determinístico simples (mulberry32) para reprodutibilidade. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function discretizeState(engine) {
  const px = Number.isFinite(engine.playerX) ? engine.playerX : 0;
  const xBin = Math.min(N_X_BINS - 1, Math.max(0, Math.floor(px / X_BIN_SIZE)));
  let airState = 0;
  if (engine.onGround) {
    airState = engine.playerY < GROUND_Y - PLAYER_SIZE - 5 ? 1 : 0;
  } else {
    airState = engine.velY < 0 ? 2 : 3;
  }
  return xBin * N_AIR_STATES + airState;
}

export function describeState(stateIdx) {
  const xBin = Math.floor(stateIdx / N_AIR_STATES);
  const airState = stateIdx % N_AIR_STATES;
  const airLabel = ["chão", "plataforma", "subindo", "descendo"][airState];
  const xStart = xBin * X_BIN_SIZE;
  const xEnd = xStart + X_BIN_SIZE - 1;
  return `x:[${xStart}–${xEnd}] · ${airLabel}`;
}

/** Cria o conjunto inicial de perigos já ultrapassados antes do startX. */
export function createInitialClearedHazards(engine) {
  const cleared = new Set();
  const goingRight = engine.flag.x >= engine.startX;
  for (const h of engine.getHazards()) {
    if (goingRight && h.right <= engine.startX) {
      cleared.add(h.id);
    } else if (!goingRight && h.x >= engine.startX + engine.playerSize) {
      cleared.add(h.id);
    }
  }
  return cleared;
}

export class QLearningAgent {
  constructor(config = createDefaultConfig()) {
    this.config = { ...config };
    this.qTable = new Float64Array(N_STATES * N_ACTIONS);
    this.rng = mulberry32(this.config.seed);

    this.epsilon = this.config.epsilonStart;
    this.episode = 0;
    this.bestWinSteps = null;

    this.rewardHistory = [];
    this.winHistory = [];
    this.stepsHistory = [];
    this.epsilonHistory = [];
    this.outcomeHistory = [];
    this.tdErrorHistory = [];
    this.winStepsHistory = [];
  }

  getQ(stateIdx, action) {
    return this.qTable[stateIdx * N_ACTIONS + action];
  }

  setQ(stateIdx, action, value) {
    this.qTable[stateIdx * N_ACTIONS + action] = value;
  }

  getQRow(stateIdx) {
    const start = stateIdx * N_ACTIONS;
    return this.qTable.subarray(start, start + N_ACTIONS);
  }

  maxQ(stateIdx) {
    const row = this.getQRow(stateIdx);
    let m = row[0];
    for (let i = 1; i < N_ACTIONS; i++) {
      if (row[i] > m) m = row[i];
    }
    return m;
  }

  resetTraining() {
    this.qTable.fill(0);
    this.rng = mulberry32(this.config.seed);
    this.epsilon = this.config.epsilonStart;
    this.episode = 0;
    this.bestWinSteps = null;
    this.rewardHistory.length = 0;
    this.winHistory.length = 0;
    this.stepsHistory.length = 0;
    this.epsilonHistory.length = 0;
    this.outcomeHistory.length = 0;
    this.tdErrorHistory.length = 0;
    this.winStepsHistory.length = 0;
  }

  chooseAction(stateIdx, greedy = false) {
    if (!greedy && this.rng() < this.epsilon) {
      return {
        action: Math.floor(this.rng() * N_ACTIONS),
        explored: true,
      };
    }

    const row = this.getQRow(stateIdx);
    if (greedy) {
      let bestIdx = 0;
      let bestVal = row[0];
      for (let i = 1; i < N_ACTIONS; i++) {
        if (row[i] > bestVal) {
          bestVal = row[i];
          bestIdx = i;
        }
      }
      return { action: bestIdx, explored: false };
    }

    const maxVal = this.maxQ(stateIdx);
    const best = [];
    for (let i = 0; i < N_ACTIONS; i++) {
      if (Math.abs(row[i] - maxVal) <= 1e-9) {
        best.push(i);
      }
    }
    const chosen = best[Math.floor(this.rng() * best.length)];
    return { action: chosen, explored: false };
  }

  update(s, a, reward, sNext, done) {
    const target = done ? reward : reward + this.config.gamma * this.maxQ(sNext);
    const current = this.getQ(s, a);
    const tdError = target - current;
    this.setQ(s, a, current + this.config.alpha * tdError);
    return tdError;
  }

  decayEpsilon() {
    this.epsilon = Math.max(this.config.epsilonMin, this.epsilon * this.config.epsilonDecay);
  }

  /**
   * Aplica apenas o bônus único por perigo superado durante um frame físico.
   * O potencial descontado (Ng, Harada & Russell, 1999) é aplicado UMA única vez
   * ao final do bloco de decisão em ``applyDecisionPotential``.
   */
  applyShaping(engine, _oldX, rawReward, done, clearedHazards) {
    let stepReward = rawReward;
    if (this.config.useShaping && clearedHazards && !done) {
      const goingRight = engine.flag.x >= engine.startX;
      for (const h of engine.getHazards()) {
        if (clearedHazards.has(h.id)) continue;
        const passed = goingRight
          ? engine.playerX > h.right
          : engine.playerX + engine.playerSize < h.x;
        if (passed) {
          clearedHazards.add(h.id);
          stepReward += CLEAR_HAZARD_BONUS;
        }
      }
    }
    return stepReward;
  }

  /**
   * Potential-Based Reward Shaping exato (Ng, Harada & Russell, 1999):
   *   F(s, s') = SHAPING_WEIGHT * (gamma * Phi(s') - Phi(s))
   * Aplicado UMA vez por passo de decisão (bloco ACTION_REPEAT), com
   * Phi(x) >= 0 crescendo na direção da bandeira — garante invariância
   * de política e retorno de ciclo <= 0 para qualquer gamma in [0, 1].
   */
  applyDecisionPotential(engine, startXOfBlock, done) {
    if (!this.config.useShaping || done) return 0.0;
    const goingRight = engine.flag.x >= engine.startX;
    const sign = goingRight ? 1 : -1;
    const phiOld = Math.max(0, (startXOfBlock - engine.startX) * sign);
    const phiNew = Math.max(0, (engine.playerX - engine.startX) * sign);
    return SHAPING_WEIGHT * (this.config.gamma * phiNew - phiOld);
  }

  stepEnvDecision(engine, action, stateFlags = null) {
    let totalReward = 0;
    let done = false;
    const events = [];
    const clearedHazards = stateFlags ? stateFlags.clearedHazards : null;
    const blockStartX = engine.playerX;

    for (let i = 0; i < ACTION_REPEAT; i++) {
      const oldX = engine.playerX;
      const res = engine.step(action);
      totalReward += this.applyShaping(engine, oldX, res.reward, res.done, clearedHazards);
      done = res.done;
      if (res.info.event) events.push(res.info.event);
      if (done) break;
    }

    totalReward += this.applyDecisionPotential(engine, blockStartX, done);
    return { totalReward, done, events };
  }

  recordEpisode(
    totalReward,
    won,
    steps,
    applyDecay = true,
    outcome = null,
    meanAbsTd = 0
  ) {
    const resolvedOutcome = outcome || (won ? "win" : "timeout");
    this.episode += 1;
    this.rewardHistory.push(totalReward);
    this.winHistory.push(won ? 1 : 0);
    this.stepsHistory.push(steps);
    this.epsilonHistory.push(this.epsilon);
    this.outcomeHistory.push(resolvedOutcome);
    this.tdErrorHistory.push(Number.isFinite(meanAbsTd) ? meanAbsTd : 0);
    if (won) {
      this.winStepsHistory.push(steps);
      if (this.bestWinSteps === null || steps < this.bestWinSteps) {
        this.bestWinSteps = steps;
      }
    }
    if (applyDecay) {
      this.decayEpsilon();
    }
  }

  runHeadlessEpisode(engine, greedy = false) {
    engine.reset(true);
    let totalReward = 0;
    let done = false;
    let tdSum = 0;
    let tdCount = 0;
    const stateFlags = { clearedHazards: createInitialClearedHazards(engine) };

    for (let i = 0; i < MAX_DECISION_STEPS; i++) {
      const s = discretizeState(engine);
      const { action } = this.chooseAction(s, greedy);
      const res = this.stepEnvDecision(engine, action, stateFlags);
      const sNext = discretizeState(engine);
      totalReward += res.totalReward;
      done = res.done;
      if (!greedy) {
        tdSum += Math.abs(this.update(s, action, res.totalReward, sNext, done));
        tdCount += 1;
      }
      if (done) break;
    }

    const won = engine.status === "won";
    const outcome = won
      ? "win"
      : done
      ? engine.deathReason === "fall"
        ? "fall"
        : "hit"
      : "timeout";
    const meanAbsTd = tdCount > 0 ? tdSum / tdCount : 0;

    if (!greedy) {
      this.recordEpisode(totalReward, won, engine.steps, true, outcome, meanAbsTd);
    }

    return {
      won,
      totalReward,
      steps: engine.steps,
      status: done ? engine.status : "timeout",
      outcome,
      meanAbsTd,
    };
  }

  recentOutcomes(window = 30) {
    const n = this.outcomeHistory.length;
    if (n === 0) {
      return { total: 0, win: 0, hit: 0, fall: 0, timeout: 0 };
    }
    const start = Math.max(0, n - window);
    const total = n - start;
    const counts = { win: 0, hit: 0, fall: 0, timeout: 0 };
    for (let i = start; i < n; i++) {
      const o = this.outcomeHistory[i];
      if (counts[o] !== undefined) counts[o] += 1;
      else counts.timeout += 1;
    }
    return {
      total,
      win: (100 * counts.win) / total,
      hit: (100 * counts.hit) / total,
      fall: (100 * counts.fall) / total,
      timeout: (100 * counts.timeout) / total,
    };
  }

  recentMeanTdError(window = 20) {
    const n = this.tdErrorHistory.length;
    if (n === 0) return null;
    const start = Math.max(0, n - window);
    let sum = 0;
    for (let i = start; i < n; i++) sum += this.tdErrorHistory[i];
    return sum / (n - start);
  }

  recentAvgWinSteps(window = 20) {
    const n = this.winStepsHistory.length;
    if (n === 0) return null;
    const start = Math.max(0, n - window);
    let sum = 0;
    for (let i = start; i < n; i++) sum += this.winStepsHistory[i];
    return sum / (n - start);
  }

  getPolicyForBin(xBin, airState = 0) {
    const safeBin = Math.min(N_X_BINS - 1, Math.max(0, xBin));
    const stateIdx = safeBin * N_AIR_STATES + airState;
    const row = this.getQRow(stateIdx);
    let learned = false;
    let bestAction = 0;
    let maxVal = row[0];
    for (let a = 0; a < N_ACTIONS; a++) {
      if (row[a] !== 0) learned = true;
      if (row[a] > maxVal) {
        maxVal = row[a];
        bestAction = a;
      }
    }
    return { action: bestAction, maxQ: maxVal, learned };
  }

  recentWinRate(window = 20) {
    const n = this.winHistory.length;
    if (n === 0) return 0;
    const start = Math.max(0, n - window);
    let wins = 0;
    for (let i = start; i < n; i++) wins += this.winHistory[i];
    return (100 * wins) / (n - start);
  }

  learnedStatesCount() {
    let count = 0;
    for (let s = 0; s < N_STATES; s++) {
      const row = this.getQRow(s);
      for (let a = 0; a < N_ACTIONS; a++) {
        if (row[a] !== 0) {
          count += 1;
          break;
        }
      }
    }
    return count;
  }
}
