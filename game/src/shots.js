// Kestrel Deep — deterministic screenshot staging (?shot=start|play|end).
// Staging only rearranges real game state (positions, log, resources) and
// lets the normal renderer draw it; nothing here draws a fake frame.
// ?seed= picks the RNG seed (default 1). After staging and one frame,
// main.js sets window.__shotReady.

import { GOAL } from './config.js';
import { PHASE, bodyPosition, log } from './world.js';

function markSurveyed(state, id) {
  const t = [...state.planets, state.station, ...state.anomalies].find((b) => b.id === id);
  if (t && !t.surveyed) { t.surveyed = true; state.data += 1; }
}

export function stageShot(state, shot) {
  if (shot === 'start') {
    // Title over the system: the camera sits on the star in TITLE phase,
    // the ship parked near the inner system.
    state.phase = PHASE.TITLE;
    return;
  }
  if (shot === 'play') {
    state.phase = PHASE.PLAY;
    state.time = 318; // sol 8
    state.sol = 8;
    // Three discoveries already made: two planets, one anomaly.
    markSurveyed(state, 'pyrrha');
    markSurveyed(state, 'thalassa');
    markSurveyed(state, 'meridian');
    state.credits = 25;
    state.ore = 40;
    state.score = 2 * 100 + 150 + 25 + 40 * 2;
    state.stats.scans = 3;
    state.stats.landings = 1;
    state.stats.sold = 0;
    state.stats.distance = 48200;
    // The ship holds near Thalassa, nose toward Verdania, autopilot on.
    const th = bodyPosition(state.planets.find((p) => p.id === 'thalassa'), state.time);
    const ve = bodyPosition(state.planets.find((p) => p.id === 'verdania'), state.time);
    state.ship.x = th.x + 190; state.ship.y = th.y - 120;
    state.ship.vx = 40; state.ship.vy = -18;
    state.ship.angle = Math.atan2(ve.y - state.ship.y, ve.x - state.ship.x);
    state.ship.fuel = 64; state.ship.hull = 88;
    state.ship.thrusting = true;
    state.waypoint = { x: ve.x, y: ve.y, label: 'VERDANIA', arrived: 'Arrived at Verdania.' };
    state.autopilot = true;
    state.rings.push({ x: th.x, y: th.y, r: 60, max: 190, alpha: 0.9 });
    log(state, 'Surveyed Pyrrha — Rivers of basalt glass, ore veins exposed by the heat.', 'find');
    log(state, 'Landed on Pyrrha — mined 40 ore. Scorching, but the veins are rich.', 'land');
    log(state, 'Surveyed Thalassa — Ocean world. Ice-mining rigs on the poles crack water into fuel.', 'find');
    log(state, 'Anomaly charted: Derelict Freighter SS Meridian — salvage +25 cr. A colony freighter, dark for forty years.', 'anomaly');
    return;
  }
  if (shot === 'end') {
    state.phase = PHASE.WIN;
    state.time = 1420; // sol 32
    state.sol = 32;
    for (const p of state.planets) markSurveyed(state, p.id);
    markSurveyed(state, 'bastion');
    for (const a of state.anomalies) markSurveyed(state, a.id);
    state.ore = 135; state.credits = 210;
    state.score = 7 * 100 + 3 * 150 + 500 + 135 * 2 + 210;
    state.stats.scans = 10; state.stats.landings = 5; state.stats.sold = 185;
    state.stats.distance = 412000;
    const au = bodyPosition(state.planets.find((p) => p.id === 'aurelia'), state.time);
    state.ship.x = au.x + 150; state.ship.y = au.y - 90;
    state.ship.vx = 0; state.ship.vy = 0;
    state.ship.angle = Math.atan2(au.y - state.ship.y, au.x - state.ship.x);
    state.ship.fuel = 41; state.ship.hull = 76;
    log(state, 'Surveyed Aurelia — Crystal desert. Singing spires of quartz; the farthest, richest claim.', 'find');
    log(state, 'Landed on Aurelia — mined 60 ore. The spires sing when the wind rises.', 'land');
    log(state, `SYSTEM FULLY CHARTED — ${GOAL.total}/${GOAL.total} discoveries. Kestrel, you did it.`, 'win');
    return;
  }
}
