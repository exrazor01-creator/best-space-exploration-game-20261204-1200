// Kestrel Deep — the world: ship physics, the Veridia system, scanning,
// landing and mining, station services, the discovery log and scoring.
// Pure logic; rendering lives in render.js, input in input.js.

import { WORLD, SHIP, PLANETS, STATION, ANOMALIES, BELT, GOAL, SCORE } from './config.js';
import { makeRng, range, clamp, angleDiff, angleTo, dist2 } from './random.js';

export const PHASE = { TITLE: 'title', PLAY: 'play', PAUSE: 'pause', WIN: 'win', OVER: 'over' };

// Build a fresh system from a seed. Planets carry deterministic surface
// detail (craters, bands) drawn once from the seeded RNG.
export function createWorld(seed) {
  const rng = makeRng(seed);

  const planets = PLANETS.map((p) => ({
    ...p,
    angle: p.angle0,
    x: Math.cos(p.angle0) * p.orbit,
    y: Math.sin(p.angle0) * p.orbit,
    surveyed: false,
    spots: Array.from({ length: 9 }, () => ({
      a: rng() * Math.PI * 2, r: rng() * 0.62, s: range(rng, 0.05, 0.16), shade: rng(),
    })),
    bands: Array.from({ length: 5 }, () => ({
      y: range(rng, -0.8, 0.8), w: range(rng, 0.06, 0.2), tone: rng(),
    })),
  }));

  const station = {
    ...STATION,
    angle: STATION.angle0,
    x: Math.cos(STATION.angle0) * STATION.orbit,
    y: Math.sin(STATION.angle0) * STATION.orbit,
    surveyed: false,
  };

  const anomalies = ANOMALIES.map((a) => ({
    ...a, surveyed: false, pulse: rng() * Math.PI * 2,
  }));

  const asteroids = [];
  for (let i = 0; i < BELT.count; i++) {
    const a = rng() * Math.PI * 2;
    const r = BELT.orbit + range(rng, -BELT.width / 2, BELT.width / 2);
    asteroids.push({
      x: Math.cos(a) * r, y: Math.sin(a) * r,
      radius: range(rng, BELT.minR, BELT.maxR),
      angle: rng() * Math.PI * 2, spin: range(rng, -0.5, 0.5),
      vx: range(rng, -6, 6), vy: range(rng, -6, 6),
      verts: Array.from({ length: 8 }, () => range(rng, 0.7, 1.15)),
    });
  }

  // Parallax starfield: three layers of fixed world-space stars.
  const stars = [0.25, 0.5, 0.85].map((par, layer) => ({
    par,
    pts: Array.from({ length: 130 - layer * 30 }, () => ({
      x: range(rng, -WORLD.half, WORLD.half), y: range(rng, -WORLD.half, WORLD.half),
      s: range(rng, 0.6, 1.6 + layer * 0.5), tw: rng() * Math.PI * 2,
      warm: rng() < 0.25,
    })),
  }));

  const state = {
    seed,
    phase: PHASE.TITLE,
    time: 0, // game seconds since launch
    sol: 1,
    ship: {
      x: 2950, y: 2050, vx: 0, vy: 0, angle: -Math.PI * 0.75,
      fuel: SHIP.fuelMax, hull: SHIP.hullMax,
      thrusting: false, turning: 0, invuln: 0,
    },
    ore: 0, credits: 0, data: 0, score: 0,
    log: [],
    particles: [],
    rings: [], // expanding scan rings {x, y, r, max, alpha}
    popups: [], // floating text {x, y, text, life, color}
    waypoint: null, // {x, y, label, arrived} — the autopilot's target
    autopilot: false,
    landed: null, // planet id while parked on a surface
    landTimer: 0,
    docked: false, // slow and close to Bastion: its services are open
    flash: 0, // red damage flash, 0..1
    scanCooldown: 0,
    message: '',
    messageTimer: 0,
    planets, station, anomalies, asteroids, stars,
    stats: { scans: 0, landings: 0, hits: 0, distance: 0, sold: 0 },
  };
  log(state, 'Kestrel cleared the dock. The Veridia system is yours to chart.', 'info');
  log(state, 'Survey every world and anomaly — 10 discoveries — then come home rich.', 'info');
  return state;
}

export function log(state, text, kind = 'find') {
  state.log.push({ sol: state.sol, t: state.time, text, kind });
  if (state.log.length > 40) state.log.shift();
}

export function setMessage(state, text) {
  state.message = text;
  state.messageTimer = 3.5;
}

export function popup(state, x, y, text, color) {
  state.popups.push({ x, y, text, life: 1.6, color });
}

export function burst(state, x, y, n, color, speed = 120) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = range(Math.random, 20, speed);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: range(Math.random, 0.4, 1.1), max: 1.1,
      color, size: range(Math.random, 1.5, 3.5),
    });
  }
}

// Where a body is right now: planets and the station orbit the star,
// anomalies sit still except the comet, which drifts.
export function bodyPosition(body, time) {
  if (body.orbit !== undefined) {
    const a = body.angle0 + body.orbitSpeed * time;
    return { x: Math.cos(a) * body.orbit, y: Math.sin(a) * body.orbit };
  }
  return { x: body.x + (body.driftX || 0) * time, y: body.y + (body.driftY || 0) * time };
}

export function allTargets(state) {
  return [...state.planets, state.station, ...state.anomalies];
}

export function surveyedCount(state) {
  return state.planets.filter((p) => p.surveyed).length
    + (state.station.surveyed ? 1 : 0)
    + state.anomalies.filter((a) => a.surveyed).length;
}

// The nearest surveyable body inside the scanner's reach, or null.
export function nearestTarget(state, maxDist) {
  let best = null, bestD = maxDist * maxDist;
  for (const t of allTargets(state)) {
    const pos = bodyPosition(t, state.time);
    const d = dist2(state.ship.x, state.ship.y, pos.x, pos.y);
    const reach = (t.radius + SHIP.scanRange) ** 2;
    if (d < Math.min(bestD, reach)) {
      best = { target: t, pos, d: Math.sqrt(d) };
      bestD = d;
    }
  }
  return best;
}

// The nearest landable planet whose surface is within landing range.
export function nearestLandable(state) {
  let best = null, bestD = Infinity;
  for (const p of state.planets.filter((p) => p.landable)) {
    const pos = bodyPosition(p, state.time);
    const d = Math.sqrt(dist2(state.ship.x, state.ship.y, pos.x, pos.y)) - p.radius;
    if (d < SHIP.landRange && d < bestD) {
      best = { planet: p, pos, gap: d };
      bestD = d;
    }
  }
  return best;
}

export function nearStation(state) {
  const pos = bodyPosition(state.station, state.time);
  return Math.sqrt(dist2(state.ship.x, state.ship.y, pos.x, pos.y)) < state.station.radius + 90;
}

function addScore(state, n) { state.score += n; }

function finishSurvey(state, target, pos, gap) {
  target.surveyed = true;
  state.data += 1;
  state.stats.scans += 1;
  state.rings.push({ x: pos.x, y: pos.y, r: 10, max: target.radius + 130, alpha: 1 });
  const isAnomaly = state.anomalies.includes(target);
  let pts = isAnomaly ? SCORE.anomaly : SCORE.survey;
  let extra = '';
  // Flying in close earns the close-survey bonus: risk for reward.
  if (!isAnomaly && gap < SHIP.closeScanGap) {
    pts += SCORE.closeSurvey;
    extra = ` Close survey +${SCORE.closeSurvey}.`;
  }
  addScore(state, pts);
  if (isAnomaly) {
    state.credits += target.salvage;
    addScore(state, target.salvage);
    log(state, `Anomaly charted: ${target.name} — salvage +${target.salvage} cr. ${target.blurb}`, 'anomaly');
    popup(state, pos.x, pos.y - target.radius - 14, `SALVAGE +${target.salvage} CR`, '#6ee7ff');
  } else {
    log(state, `Surveyed ${target.name} — ${target.blurb || 'Bastion Station: fuel, repairs and ore buyers.'}${extra}`, 'find');
    popup(state, pos.x, pos.y - target.radius - 14, `CHARTED +${pts}`, '#7dffa8');
  }
  if (surveyedCount(state) >= GOAL.total) winGame(state);
}

export function scan(state) {
  if (state.phase !== PHASE.PLAY || state.scanCooldown > 0 || state.landed) return false;
  const hit = nearestTarget(state, Infinity);
  if (!hit) { setMessage(state, 'No survey target in scanner range. Fly closer.'); return false; }
  if (hit.target.surveyed) { setMessage(state, `${hit.target.name} is already charted.`); return false; }
  if (state.ship.fuel < SHIP.scanCost) { setMessage(state, 'Not enough fuel to run the scanner.'); return false; }
  state.ship.fuel -= SHIP.scanCost;
  state.scanCooldown = 0.8;
  const gap = hit.d - hit.target.radius;
  finishSurvey(state, hit.target, hit.pos, gap);
  return true;
}

export function tryLand(state) {
  if (state.phase !== PHASE.PLAY || state.landed) return false;
  const near = nearestLandable(state);
  if (!near) { setMessage(state, 'No landable world in range. Ease up to a planet and slow down.'); return false; }
  const speed = Math.hypot(state.ship.vx, state.ship.vy);
  if (speed > SHIP.landMaxSpeed) {
    setMessage(state, `Too fast to land on ${near.planet.name} — brake below ${SHIP.landMaxSpeed} m/s.`);
    return false;
  }
  if (state.ship.fuel < SHIP.landCost) { setMessage(state, 'Not enough fuel for a landing burn.'); return false; }
  state.ship.fuel -= SHIP.landCost;
  state.landed = near.planet.id;
  state.landTimer = 2.2;
  state.ship.vx = 0; state.ship.vy = 0;
  state.autopilot = false; state.waypoint = null;
  if (!near.planet.surveyed) {
    near.planet.surveyed = true;
    state.data += 1;
    addScore(state, SCORE.survey);
  }
  return true;
}

function finishLanding(state, planet) {
  const ore = planet.ore;
  state.ore += ore;
  addScore(state, ore * SCORE.oreUnit);
  state.stats.landings += 1;
  let extra = '';
  if (planet.refuel) {
    const top = Math.min(planet.refuel, SHIP.fuelMax - state.ship.fuel);
    state.ship.fuel += top;
    extra = ` The ice rigs topped the tanks +${top} fuel.`;
  }
  log(state, `Landed on ${planet.name} — mined ${ore} ore.${extra} ${planet.blurb}`, 'land');
  popup(state, state.ship.x, state.ship.y - 30, `ORE +${ore}`, '#ffd166');
  if (surveyedCount(state) >= GOAL.total) winGame(state);
}

// Selling ore at Bastion: every unit of ore is one credit.
export function dockServices(state) {
  if (state.ore <= 0) return false;
  state.credits += state.ore;
  addScore(state, state.ore * SCORE.creditUnit);
  state.stats.sold += state.ore;
  log(state, `Sold ${state.ore} ore at Bastion Station (+${state.ore} cr).`, 'trade');
  state.ore = 0;
  return true;
}

export function buyFuel(state, units) {
  const s = state.ship;
  const n = Math.min(units, SHIP.fuelMax - s.fuel, Math.floor(state.credits));
  if (n <= 0) return 0;
  s.fuel += n; state.credits -= n;
  return n;
}

export function buyRepair(state, units) {
  const s = state.ship;
  const n = Math.min(units, SHIP.hullMax - s.hull, Math.floor(state.credits));
  if (n <= 0) return 0;
  s.hull += n; state.credits -= n;
  return n;
}

function winGame(state) {
  if (state.phase !== PHASE.PLAY) return;
  state.phase = PHASE.WIN;
  addScore(state, SCORE.victoryBonus);
  log(state, `SYSTEM FULLY CHARTED — ${GOAL.total}/${GOAL.total} discoveries. Kestrel, you did it.`, 'win');
}

function loseGame(state, why) {
  if (state.phase !== PHASE.PLAY) return;
  state.phase = PHASE.OVER;
  log(state, `Mission lost: ${why}`, 'bad');
}

export function damage(state, amount, what) {
  const s = state.ship;
  if (s.invuln > 0 || state.phase !== PHASE.PLAY) return;
  s.hull -= amount;
  s.invuln = 1.0;
  state.flash = 1;
  state.stats.hits += 1;
  burst(state, s.x, s.y, 18, '#ff9f43', 200);
  log(state, `Hull hit — ${what}. Hull ${Math.max(0, Math.round(s.hull))}%.`, 'bad');
  if (s.hull <= 0) { s.hull = 0; loseGame(state, 'hull breached'); }
}

// Launch from the title screen, or restart from an end screen. From pause
// it simply resumes; from play it does nothing.
export function startGame(state) {
  if (state.phase === PHASE.PAUSE) { state.phase = PHASE.PLAY; return; }
  if (state.phase === PHASE.TITLE || state.phase === PHASE.WIN || state.phase === PHASE.OVER) {
    const fresh = createWorld(state.seed);
    Object.assign(state, fresh);
    state.phase = PHASE.PLAY;
  }
}

// --- the per-frame step ------------------------------------------------

function steerAutopilot(state, input) {
  const s = state.ship;
  const wp = state.waypoint;
  const d = Math.sqrt(dist2(s.x, s.y, wp.x, wp.y));
  const want = angleTo(s.x, s.y, wp.x, wp.y);
  const diff = angleDiff(s.angle, want);
  const speed = Math.hypot(s.vx, s.vy);
  if (d < 60 || (d < 160 && speed < 25)) {
    state.autopilot = false; state.waypoint = null;
    setMessage(state, wp.arrived || 'Waypoint reached.');
    s.vx *= 0.3; s.vy *= 0.3;
    return { thrust: false, turn: 0 };
  }
  let thrust = Math.abs(diff) < 1.1 && d > 90;
  if (d < 260 && speed > 120) thrust = false; // coast in, don't overshoot
  return { thrust, turn: clamp(diff * 2.2, -1, 1) };
}

function applyThrust(state, dt) {
  const s = state.ship;
  s.vx += Math.cos(s.angle) * SHIP.thrust * dt;
  s.vy += Math.sin(s.angle) * SHIP.thrust * dt;
  s.fuel = Math.max(0, s.fuel - SHIP.fuelBurn * dt);
  s.thrusting = true;
  const bx = s.x - Math.cos(s.angle) * 16, by = s.y - Math.sin(s.angle) * 16;
  state.particles.push({
    x: bx + range(Math.random, -3, 3), y: by + range(Math.random, -3, 3),
    vx: -Math.cos(s.angle) * 90 + range(Math.random, -20, 20),
    vy: -Math.sin(s.angle) * 90 + range(Math.random, -20, 20),
    life: 0.5, max: 0.5, color: Math.random() < 0.5 ? '#ffb347' : '#6ee7ff',
    size: range(Math.random, 1.5, 3),
  });
  if (s.fuel <= 0) setMessage(state, 'Fuel empty! Drift to Bastion Station or a Thalassa ice rig.');
}

function collideWithBodies(state) {
  const s = state.ship;
  for (const t of [...state.planets, state.station]) {
    const pos = bodyPosition(t, state.time);
    const d = Math.sqrt(dist2(s.x, s.y, pos.x, pos.y));
    if (d >= t.radius + SHIP.radius) continue;
    // Soft bounce: push the ship out and reflect the inward velocity.
    const a = angleTo(pos.x, pos.y, s.x, s.y);
    s.x = pos.x + Math.cos(a) * (t.radius + SHIP.radius);
    s.y = pos.y + Math.sin(a) * (t.radius + SHIP.radius);
    const into = s.vx * Math.cos(a) + s.vy * Math.sin(a);
    if (into < 0) {
      s.vx -= 1.8 * into * Math.cos(a);
      s.vy -= 1.8 * into * Math.sin(a);
      if (Math.abs(into) > 90) damage(state, 8, `grazed ${t.name}`);
    }
  }
}

function tickAsteroids(state, dt) {
  const s = state.ship;
  for (const a of state.asteroids) {
    a.x += a.vx * dt; a.y += a.vy * dt; a.angle += a.spin * dt;
    // Keep the belt populated: recycle rocks that drift out of the ring.
    const r = Math.sqrt(a.x * a.x + a.y * a.y);
    if (r < BELT.orbit - BELT.width || r > BELT.orbit + BELT.width) {
      const ang = Math.atan2(a.y, a.x);
      const nr = BELT.orbit + range(Math.random, -BELT.width / 2, BELT.width / 2);
      a.x = Math.cos(ang) * nr; a.y = Math.sin(ang) * nr;
    }
    if (Math.sqrt(dist2(s.x, s.y, a.x, a.y)) < a.radius + SHIP.radius) {
      damage(state, 12, 'asteroid impact in the Kargath belt');
    }
  }
}

function tickFx(state, dt) {
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const r of state.rings) { r.r += (r.max - r.r) * dt * 2.4 + 40 * dt; r.alpha -= dt * 0.8; }
  state.rings = state.rings.filter((r) => r.alpha > 0 && r.r < r.max + 40);
  for (const p of state.popups) { p.y -= 24 * dt; p.life -= dt; }
  state.popups = state.popups.filter((p) => p.life > 0);
}

export function update(state, input, dt) {
  if (state.phase === PHASE.PAUSE || state.phase === PHASE.TITLE) return;
  if (state.phase === PHASE.WIN || state.phase === PHASE.OVER) {
    tickFx(state, dt); // let particles settle behind the end screens
    return;
  }
  const s = state.ship;
  state.time += dt;
  state.sol = 1 + Math.floor(state.time / 45);
  if (s.invuln > 0) s.invuln -= dt;
  if (state.flash > 0) state.flash = Math.max(0, state.flash - dt * 1.6);
  if (state.scanCooldown > 0) state.scanCooldown -= dt;
  if (state.messageTimer > 0) state.messageTimer -= dt;

  // Parked on a planet: ride it around its orbit, then collect the ore.
  if (state.landed) {
    state.landTimer -= dt;
    const planet = state.planets.find((p) => p.id === state.landed);
    const pos = bodyPosition(planet, state.time);
    s.x = pos.x; s.y = pos.y - planet.radius - 16;
    if (state.landTimer <= 0) {
      state.landed = null;
      finishLanding(state, planet);
      s.vy = -40;
    }
    tickFx(state, dt);
    return;
  }

  // Steering: autopilot, mouse, or keys — in that order of precedence.
  let thrust = input.thrust;
  let turn = input.turn;
  if (state.autopilot && state.waypoint) {
    const ap = steerAutopilot(state, input);
    thrust = ap.thrust; turn = ap.turn;
  } else if (input.mouseSteer && !input.thrust && input.turn === 0
    && input.mouseAngle !== null && input.mouseAngle !== undefined) {
    // Mouse steering only when no thrust/turn key is held: the keys win.
    const want = input.mouseAngle;
    turn = clamp(angleDiff(s.angle, want) * 2.2, -1, 1);
    thrust = input.mouseDown && Math.abs(angleDiff(s.angle, want)) < 1.2;
  }

  s.angle += turn * SHIP.turnRate * dt;
  s.turning = turn;
  s.thrusting = false;
  if (thrust && s.fuel > 0) applyThrust(state, dt);
  if (input.brake) { s.vx *= Math.max(0, 1 - 2.2 * dt); s.vy *= Math.max(0, 1 - 2.2 * dt); }

  // Drag, speed cap, then move.
  const sp = Math.hypot(s.vx, s.vy);
  if (sp > SHIP.maxSpeed) { s.vx *= SHIP.maxSpeed / sp; s.vy *= SHIP.maxSpeed / sp; }
  s.vx *= Math.max(0, 1 - SHIP.drag * dt);
  s.vy *= Math.max(0, 1 - SHIP.drag * dt);
  const nx = s.x + s.vx * dt, ny = s.y + s.vy * dt;
  state.stats.distance += Math.hypot(s.vx, s.vy) * dt;
  s.x = clamp(nx, -WORLD.half, WORLD.half);
  s.y = clamp(ny, -WORLD.half, WORLD.half);
  if (s.x !== nx || s.y !== ny) { s.vx *= -0.3; s.vy *= -0.3; } // bounce off the edge

  // The corona burns: inside the heat radius the hull cooks.
  const starD = Math.sqrt(dist2(s.x, s.y, WORLD.starX, WORLD.starY));
  if (starD < WORLD.heatRadius) {
    s.hull -= 9 * dt;
    state.flash = Math.max(state.flash, 0.35);
    if (Math.random() < dt * 2) burst(state, s.x, s.y, 2, '#ff6b6b', 80);
    if (s.hull <= 0) { s.hull = 0; loseGame(state, 'burned up in the corona of Veridia'); }
  }

  collideWithBodies(state);
  tickAsteroids(state, dt);

  // Slow and close to Bastion: its services are open.
  state.docked = nearStation(state) && Math.hypot(s.vx, s.vy) < 80;

  tickFx(state, dt);
}

// Camera: follows the ship, clamped so the view never leaves the system.
export function cameraFor(state) {
  if (state.phase === PHASE.TITLE) return { x: 0, y: 0 };
  return {
    x: clamp(state.ship.x, -WORLD.half + 640, WORLD.half - 640),
    y: clamp(state.ship.y, -WORLD.half + 360, WORLD.half - 360),
  };
}
