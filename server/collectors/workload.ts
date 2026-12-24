import { clamp } from "../safe.js";

export interface WorkloadSample {
  cpuPct: number;
  memPct: number;
  tempC: number;
  rxMbps: number;
  txMbps: number;
  gpuUtilPct: number;
}

interface Profile {
  cpuMin: number;
  cpuMax: number;
  cpuBase: number;
  cpuVol: number;
  revert: number;
  burstEvery: number;
  burstLen: number;
  burstMin: number;
  burstMax: number;
  memMin: number;
  memMax: number;
  memBase: number;
  memVol: number;
  tempBase: number;
  rxBase: number;
  txBase: number;
  gpu: boolean;
}

const PROFILES: Record<string, Profile> = {
  omen: {
    cpuMin: 6,
    cpuMax: 92,
    cpuBase: 16,
    cpuVol: 4.2,
    revert: 0.18,
    burstEvery: 28,
    burstLen: 7,
    burstMin: 48,
    burstMax: 86,
    memMin: 38,
    memMax: 68,
    memBase: 47,
    memVol: 0.7,
    tempBase: 54,
    rxBase: 1.6,
    txBase: 0.7,
    gpu: true,
  },
  oracle: {
    cpuMin: 16,
    cpuMax: 38,
    cpuBase: 24,
    cpuVol: 1.6,
    revert: 0.28,
    burstEvery: 46,
    burstLen: 4,
    burstMin: 30,
    burstMax: 37,
    memMin: 36,
    memMax: 52,
    memBase: 42,
    memVol: 0.35,
    tempBase: 46,
    rxBase: 2.4,
    txBase: 1.1,
    gpu: false,
  },
  aws: {
    cpuMin: 8,
    cpuMax: 62,
    cpuBase: 18,
    cpuVol: 2.4,
    revert: 0.22,
    burstEvery: 34,
    burstLen: 5,
    burstMin: 34,
    burstMax: 58,
    memMin: 44,
    memMax: 70,
    memBase: 53,
    memVol: 0.5,
    tempBase: 43,
    rxBase: 0.9,
    txBase: 0.4,
    gpu: false,
  },
  rpi: {
    cpuMin: 3.5,
    cpuMax: 18,
    cpuBase: 6.4,
    cpuVol: 0.7,
    revert: 0.34,
    burstEvery: 52,
    burstLen: 3,
    burstMin: 10,
    burstMax: 16,
    memMin: 34,
    memMax: 58,
    memBase: 41,
    memVol: 0.4,
    tempBase: 48,
    rxBase: 0.18,
    txBase: 0.08,
    gpu: false,
  },
};

const STEP_MS = 15_000;
const EPOCH = Date.UTC(2026, 0, 1);

interface WalkState {
  bucket: number;
  cpu: number;
  mem: number;
  burstLeft: number;
  burstTarget: number;
}

const states = new Map<string, WalkState>();

function hash32(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function profileOf(id: string): Profile {
  return PROFILES[id] ?? PROFILES.oracle;
}

function step(id: string, state: WalkState, bucket: number): WalkState {
  const p = profileOf(id);
  const seed = seedOf(id);
  const r1 = hash32(seed ^ bucket * 374761393);
  const r2 = hash32(seed ^ bucket * 668265263 ^ 0x9e3779b9);
  const r3 = hash32(seed + bucket * 1274126177);

  let burstLeft = state.burstLeft;
  let burstTarget = state.burstTarget;
  if (burstLeft <= 0 && bucket % p.burstEvery === Math.floor(r3 * 5) && r1 > 0.42) {
    burstLeft = p.burstLen;
    burstTarget = p.burstMin + r2 * (p.burstMax - p.burstMin);
  }

  let cpu = state.cpu;
  if (burstLeft > 0) {
    cpu += (burstTarget - cpu) * 0.45 + (r1 - 0.5) * p.cpuVol;
    burstLeft -= 1;
  } else {
    cpu += (p.cpuBase - cpu) * p.revert + (r1 - 0.5) * p.cpuVol * 2;
  }

  const mem = state.mem + (p.memBase - state.mem) * 0.08 + (r2 - 0.5) * p.memVol * 2 + (cpu - p.cpuBase) * 0.015;

  return {
    bucket,
    cpu: clamp(cpu, p.cpuMin, p.cpuMax),
    mem: clamp(mem, p.memMin, p.memMax),
    burstLeft,
    burstTarget,
  };
}

function stateAt(id: string, tMs: number): WalkState {
  const p = profileOf(id);
  const bucket = Math.floor((tMs - EPOCH) / STEP_MS);
  let state = states.get(id);
  if (!state || state.bucket > bucket) {
    state = {
      bucket: bucket - 240,
      cpu: p.cpuBase,
      mem: p.memBase,
      burstLeft: 0,
      burstTarget: p.cpuBase,
    };
  }
  while (state.bucket < bucket) {
    state = step(id, state, state.bucket + 1);
  }
  states.set(id, state);
  return state;
}

export function workloadAt(id: string, tMs: number): WorkloadSample {
  const p = profileOf(id);
  const state = stateAt(id, tMs);
  const frac = ((tMs - EPOCH) % STEP_MS) / STEP_MS;
  const next = step(id, state, state.bucket + 1);
  const cpu = state.cpu + (next.cpu - state.cpu) * frac;
  const mem = state.mem + (next.mem - state.mem) * frac;
  const gpu = p.gpu ? clamp(8 + cpu * 0.55 + (hash32(seedOf(id) ^ Math.floor(tMs / 8000)) - 0.5) * 8, 0, 99) : 0;
  return {
    cpuPct: clamp(cpu, p.cpuMin, p.cpuMax),
    memPct: clamp(mem, p.memMin, p.memMax),
    tempC: p.tempBase + cpu * 0.09 + mem * 0.02,
    rxMbps: clamp(p.rxBase + cpu / 28 + hash32(Math.floor(tMs / 5000) + seedOf(id)) * 0.4, 0.02, 80),
    txMbps: clamp(p.txBase + cpu / 50 + hash32(Math.floor(tMs / 7000) + seedOf(id) * 3) * 0.25, 0.01, 40),
    gpuUtilPct: gpu,
  };
}

export function resetWorkloadCache(): void {
  states.clear();
}

export function seriesLooksPeriodic(values: number[], minLag = 4, maxLag = 40): boolean {
  if (values.length < maxLag * 3) return false;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const centered = values.map((v) => v - mean);
  const energy = centered.reduce((a, b) => a + b * b, 0);
  if (energy < 1e-6) return true;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let corr = 0;
    for (let i = 0; i < centered.length - lag; i += 1) corr += centered[i] * centered[i + lag];
    if (corr / energy > 0.92) return true;
  }
  return false;
}
