// Kestrel Deep — boot, the fixed-timestep loop, click handling (HUD
// buttons, the system map, title / end screens) and the debug handle the
// headless play-test drives (window.__game).

import { WORLD, SHIP } from './config.js';
import {
  createWorld, update, startGame, scan, tryLand, buyFuel, buyRepair,
  dockServices, cameraFor, PHASE, bodyPosition,
} from './world.js';
import { draw, hudButtons, MAP } from './render.js';
import { createInput, attachInput, pollKeys } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1) || 1;
const shot = params.get('shot');

const state = createWorld(seed);
const input = createInput();
const audio = createAudio();
attachInput(input, canvas, onKeyPress);
if (shot) stageShot(state, shot);

let last = performance.now();
let acc = 0;
const STEP = 1 / 60;
let shotReadyAt = 0;

// Fresh run, keeping the same world object so the __game handle stays live.
function restartRun() {
  const fresh = createWorld(state.seed);
  Object.assign(state, fresh);
  state.phase = PHASE.PLAY;
}

function onKeyPress(key) {
  audio.unlock();
  if (key === 'Enter' || key === ' ') {
    if (state.phase === PHASE.TITLE || state.phase === PHASE.WIN || state.phase === PHASE.OVER) {
      const wasOver = state.phase !== PHASE.TITLE;
      startGame(state);
      if (wasOver) audio.win();
    }
    return;
  }
  if (key === 'p' || key === 'P' || key === 'Escape') {
    if (state.phase === PHASE.PLAY) { state.phase = PHASE.PAUSE; audio.stopEngine(); }
    else if (state.phase === PHASE.PAUSE) state.phase = PHASE.PLAY;
    return;
  }
  if (key === 'm' || key === 'M') { audio.toggleMute(); return; }
  if (key === 'r' || key === 'R') {
    if (state.phase !== PHASE.TITLE) restartRun();
    return;
  }
  if (state.phase !== PHASE.PLAY) return;
  if (key === 'e' || key === 'E') { if (scan(state)) audio.scan(); else audio.click(); }
  if (key === 'l' || key === 'L') { if (tryLand(state)) audio.land(); else audio.click(); }
  if (key === 'f' || key === 'F') { if (state.docked && buyFuel(state, 10) > 0) audio.pickup(); }
}

function screenToWorld(sx, sy) {
  return { x: sx - WORLD.viewW / 2 + state.camera.x, y: sy - WORLD.viewH / 2 + state.camera.y };
}

function clickMap(cx, cy) {
  // The minimap: click a body to fly to it, empty space for a waypoint.
  const scale = MAP.w / (WORLD.size + 400);
  const wx = (cx - (MAP.x + MAP.w / 2)) / scale;
  const wy = (cy - (MAP.y + MAP.h / 2)) / scale;
  let best = null, bestD = 30 / scale;
  for (const t of [...state.planets, state.station, ...state.anomalies]) {
    const pos = bodyPosition(t, state.time);
    const d = Math.hypot(pos.x - wx, pos.y - wy);
    if (d < bestD) { best = { target: t, pos }; bestD = d; }
  }
  if (best) {
    state.waypoint = { x: best.pos.x, y: best.pos.y, label: best.target.name.toUpperCase(), arrived: `Arrived at ${best.target.name}.` };
  } else {
    state.waypoint = {
      x: Math.max(-3600, Math.min(3600, wx)),
      y: Math.max(-3600, Math.min(3600, wy)),
      label: 'NAV', arrived: 'Waypoint reached.',
    };
  }
  state.autopilot = true;
  audio.click();
}

function handleClick(cx, cy) {
  audio.unlock();
  // Title / end screens: any click launches (or restarts).
  if (state.phase === PHASE.TITLE || state.phase === PHASE.WIN || state.phase === PHASE.OVER) {
    startGame(state);
    return;
  }
  if (state.phase === PHASE.PAUSE) { state.phase = PHASE.PLAY; return; }
  if (state.phase !== PHASE.PLAY) return;

  // HUD buttons first.
  for (const b of hudButtons(state)) {
    if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
      if (!b.enabled) { audio.click(); return; }
      if (b.id === 'scan' && scan(state)) audio.scan();
      else if (b.id === 'land' && tryLand(state)) audio.land();
      else if (b.id === 'fuel' && buyFuel(state, 10) > 0) audio.pickup();
      else if (b.id === 'repair' && buyRepair(state, 10) > 0) audio.pickup();
      else if (b.id === 'sell' && dockServices(state)) audio.pickup();
      return;
    }
  }

  // The system map.
  if (cx >= MAP.x && cx <= MAP.x + MAP.w && cy >= MAP.y && cy <= MAP.y + MAP.h) {
    clickMap(cx, cy);
    return;
  }

  // The play field: set a manual waypoint there and let the autopilot fly it.
  if (cy < 620 && cx > 320) {
    const w = screenToWorld(cx, cy);
    state.waypoint = { x: w.x, y: w.y, label: 'NAV', arrived: 'Waypoint reached.' };
    state.autopilot = true;
    audio.click();
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    pollKeys(input);
    // Mouse steering: the cursor's angle from the ship, in world space.
    if (input.mouseSteer) {
      const sx = state.ship.x - state.camera.x + WORLD.viewW / 2;
      const sy = state.ship.y - state.camera.y + WORLD.viewH / 2;
      input.mouseAngle = Math.atan2(input.mouseY - sy, input.mouseX - sx);
    } else {
      input.mouseAngle = null;
    }
    if (input.clicked) { handleClick(input.clicked.x, input.clicked.y); input.clicked = null; }
    update(state, input, STEP);
    input.pressed.clear();
    acc -= STEP;
    steps++;
  }
  state.camera = cameraFor(state);
  draw(ctx, state, input);
  // The engine hum follows thrust.
  if (state.phase === PHASE.PLAY && state.ship.thrusting) {
    audio.startEngine();
    audio.setEngine(true, Math.hypot(state.ship.vx, state.ship.vy) / SHIP.maxSpeed);
  } else {
    audio.setEngine(false, 0);
  }
  if (shot && !window.__shotReady) {
    shotReadyAt += dt;
    if (shotReadyAt > 0.6) window.__shotReady = true;
  }
}

function resize() {
  // Fixed internal resolution; CSS scales the canvas to the window.
  canvas.width = WORLD.viewW;
  canvas.height = WORLD.viewH;
}
resize();
state.camera = cameraFor(state);

// Debug / play-test handle: the live state, plus the helpers tests call.
window.__game = {
  state,
  input,
  start: () => startGame(state),
  scan: () => scan(state),
  land: () => tryLand(state),
  buyFuel: (n) => buyFuel(state, n),
  buyRepair: (n) => buyRepair(state, n),
  sellOre: () => dockServices(state),
  setWaypoint: (x, y, label) => {
    state.waypoint = { x, y, label: label || 'NAV', arrived: 'Waypoint reached.' };
    state.autopilot = true;
  },
  teleport: (x, y) => {
    state.ship.x = x; state.ship.y = y;
    state.ship.vx = 0; state.ship.vy = 0;
  },
  restart: () => restartRun(),
  version: 'kestrel-deep-2.0',
};

requestAnimationFrame(frame);
