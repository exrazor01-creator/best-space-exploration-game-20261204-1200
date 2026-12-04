// Kestrel Deep — everything on the canvas: the nebula and starfield, the
// Veridia system, the ship, particles, the HUD, the system map, the
// discovery log and the title / pause / end overlays. Every visual is
// drawn procedurally from the world state; there are no images.

import { WORLD, SHIP, PALETTE, GOAL, BELT } from './config.js';
import { bodyPosition, surveyedCount, nearestTarget, nearestLandable, PHASE } from './world.js';
import { clamp } from './random.js';

// Layout constants shared with main.js (it reads clicks in these rects).
export const MAP = { x: 1066, y: 64, w: 200, h: 160 };
export const LOG = { x: 12, y: 64, w: 300 };
export const BUTTON_ROW = { y: 668, h: 36, x0: 1066 };

let nebula = null;

// A big soft nebula tile, painted once from a tiny local LCG and then
// drawn tiled with a slow parallax offset.
function makeNebula(seed) {
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 1000;
  const g = c.getContext('2d');
  g.fillStyle = '#04060f';
  g.fillRect(0, 0, 1600, 1000);
  let s = (seed * 2654435761) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const clouds = [
    ['rgba(88,60,180,0.20)', 0.16], ['rgba(20,120,160,0.18)', 0.22],
    ['rgba(180,60,120,0.14)', 0.13], ['rgba(40,80,200,0.16)', 0.2],
    ['rgba(16,140,120,0.12)', 0.15],
  ];
  for (const [color, a] of clouds) {
    for (let i = 0; i < 5; i++) {
      const x = rnd() * 1600, y = rnd() * 1000, r = 180 + rnd() * 320;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, color.replace(/[\d.]+\)$/, `${a})`));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return c;
}

function text(ctx, str, x, y, color, size, weight = '') {
  ctx.font = `${weight ? weight + ' ' : ''}${size}px system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(str, x, y);
}

export function draw(ctx, state, input) {
  const W = WORLD.viewW, H = WORLD.viewH;
  if (!nebula) nebula = makeNebula(state.seed || 1);
  const cam = state.camera;
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, W, H);

  // Nebula tile, drifting slowly against the camera.
  const nx = (((-cam.x * 0.12) % 1600) + 1600) % 1600;
  const ny = (((-cam.y * 0.12) % 1000) + 1000) % 1000;
  for (let ox = -1600; ox <= W; ox += 1600) {
    for (let oy = -1000; oy <= H; oy += 1000) ctx.drawImage(nebula, ox - nx, oy - ny);
  }

  // Parallax starfield, three layers, twinkling.
  for (const layer of state.stars) {
    const px = cam.x * layer.par, py = cam.y * layer.par;
    for (const st of layer.pts) {
      const sx = st.x - px + W / 2, sy = st.y - py + H / 2;
      if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(state.time * 1.5 + st.tw);
      ctx.fillStyle = st.warm ? '#ffd9a0' : '#cfe4ff';
      ctx.fillRect(sx, sy, st.s, st.s);
    }
  }
  ctx.globalAlpha = 1;

  // World space: orbits, bodies, ship, effects.
  ctx.save();
  ctx.translate(W / 2 - cam.x, H / 2 - cam.y);
  ctx.strokeStyle = 'rgba(140,180,255,0.10)';
  ctx.lineWidth = 1;
  for (const p of state.planets) { ctx.beginPath(); ctx.arc(0, 0, p.orbit, 0, Math.PI * 2); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(0, 0, state.station.orbit, 0, Math.PI * 2); ctx.stroke();

  paintStar(ctx, state);
  for (const a of state.asteroids) paintAsteroid(ctx, a);
  for (const an of state.anomalies) paintAnomaly(ctx, state, an);
  for (const p of state.planets) paintPlanet(ctx, state, p);
  paintStation(ctx, state);
  paintWaypoint(ctx, state);
  paintShip(ctx, state);
  paintParticles(ctx, state);
  paintRings(ctx, state);
  paintPopups(ctx, state);
  ctx.restore();

  // Vignette, then the red flash of a fresh hit.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (state.flash > 0) {
    ctx.fillStyle = `rgba(255,40,40,${state.flash * 0.22})`;
    ctx.fillRect(0, 0, W, H);
  }

  paintHud(ctx, state);
  paintMinimap(ctx, state);
  paintLog(ctx, state);
  paintButtons(ctx, state);
  paintHint(ctx, state);
  if (state.phase === PHASE.TITLE) paintTitle(ctx, state);
  if (state.phase === PHASE.PAUSE) paintPause(ctx, state);
  if (state.phase === PHASE.WIN) paintEnd(ctx, state, true);
  if (state.phase === PHASE.OVER) paintEnd(ctx, state, false);
}

// ---- bodies ----

function paintStar(ctx, state) {
  const { starX, starY, starRadius: R } = WORLD;
  const flick = 1 + Math.sin(state.time * 2.3) * 0.02;
  const glow = ctx.createRadialGradient(starX, starY, R * 0.4, starX, starY, R * 3.2);
  glow.addColorStop(0, 'rgba(255,190,80,0.55)');
  glow.addColorStop(0.35, 'rgba(255,120,40,0.18)');
  glow.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(starX, starY, R * 3.2, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createRadialGradient(starX - R * 0.3, starY - R * 0.3, R * 0.1, starX, starY, R * flick);
  body.addColorStop(0, '#fff6d8'); body.addColorStop(0.5, '#ffcf5e'); body.addColorStop(1, '#ff7a1a');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(starX, starY, R * flick, 0, Math.PI * 2); ctx.fill();
  // Corona arcs crawling around the limb.
  ctx.strokeStyle = 'rgba(255,200,90,0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const a0 = state.time * 0.4 + i * 1.35;
    ctx.beginPath(); ctx.arc(starX, starY, R * (1.12 + (i % 3) * 0.07), a0, a0 + 0.9); ctx.stroke();
  }
  text(ctx, 'VERIDIA', starX, starY + R + 22, '#ffd166', 13, 'bold');
  text(ctx, 'G-type star — stay clear of the corona', starX, starY + R + 38, '#8fa8c8', 11);
}

function surfaceShade(ctx, p, pos) {
  // Light falls from the star: the lit side faces the system centre.
  const lx = -pos.x * 0.0022 * p.radius * 0.4;
  const ly = -pos.y * 0.0022 * p.radius * 0.4;
  const g = ctx.createRadialGradient(pos.x + lx, pos.y + ly, p.radius * 0.1, pos.x, pos.y, p.radius * 1.05);
  g.addColorStop(0, p.light); g.addColorStop(0.45, p.base); g.addColorStop(1, p.dark);
  return { gradient: g, lx, ly };
}

function paintPlanet(ctx, state, p) {
  const pos = bodyPosition(p, state.time);
  const { gradient, lx, ly } = surfaceShade(ctx, p, pos);
  // Atmosphere halo.
  const atm = ctx.createRadialGradient(pos.x, pos.y, p.radius * 0.85, pos.x, pos.y, p.radius * 1.35);
  atm.addColorStop(0, p.kind === 'gas' ? 'rgba(240,200,140,0.20)' : 'rgba(120,200,255,0.16)');
  atm.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = atm;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, p.radius * 1.35, 0, Math.PI * 2); ctx.fill();
  // The body itself.
  ctx.fillStyle = gradient;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, p.radius, 0, Math.PI * 2); ctx.fill();
  // Clipped detail: bands, then craters, then the night side.
  ctx.save();
  ctx.beginPath(); ctx.arc(pos.x, pos.y, p.radius, 0, Math.PI * 2); ctx.clip();
  if (p.kind === 'gas' || p.kind === 'lava' || p.kind === 'crystal') {
    for (const b of p.bands) {
      ctx.fillStyle = b.tone < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(pos.x - p.radius, pos.y + b.y * p.radius - b.w * p.radius, p.radius * 2, b.w * p.radius * 2);
    }
  }
  for (const s of p.spots) {
    const sx = pos.x + Math.cos(s.a) * s.r * p.radius;
    const sy = pos.y + Math.sin(s.a) * s.r * p.radius;
    ctx.fillStyle = s.shade < 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.arc(sx, sy, s.s * p.radius, 0, Math.PI * 2); ctx.fill();
  }
  const night = ctx.createRadialGradient(
    pos.x - lx * 2.2, pos.y - ly * 2.2, p.radius * 0.2, pos.x, pos.y, p.radius * 1.25);
  night.addColorStop(0, 'rgba(2,4,12,0)');
  night.addColorStop(0.75, 'rgba(2,4,12,0.28)');
  night.addColorStop(1, 'rgba(2,4,12,0.55)');
  ctx.fillStyle = night;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, p.radius, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // The gas giant's rings.
  if (p.kind === 'gas') {
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(-0.42);
    ctx.strokeStyle = 'rgba(242,207,154,0.55)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(0, 0, p.radius * 1.7, p.radius * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(242,207,154,0.28)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 0, p.radius * 1.95, p.radius * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  text(ctx, p.name.toUpperCase(), pos.x, pos.y - p.radius - 10, p.surveyed ? '#7dffa8' : '#dfeaff', 12, 'bold');
  if (p.surveyed) {
    text(ctx, '✓ CHARTED', pos.x, pos.y - p.radius - 26, '#7dffa8', 11);
  } else if (p.landable) {
    text(ctx, `landable · ore ${p.ore}`, pos.x, pos.y + p.radius + 16, '#8fa8c8', 10);
  }
}

function paintStation(ctx, state) {
  const st = state.station;
  const pos = bodyPosition(st, state.time);
  // The rotating docking ring.
  ctx.strokeStyle = 'rgba(110,231,255,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(pos.x, pos.y, st.radius + 12, state.time * 0.3, state.time * 0.3 + Math.PI * 1.4); ctx.stroke();
  // Hub, spokes and docking pods.
  ctx.fillStyle = '#2a3b55';
  ctx.beginPath(); ctx.arc(pos.x, pos.y, st.radius, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#6ee7ff'; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = state.time * 0.15 + i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(pos.x + Math.cos(a) * st.radius * 0.4, pos.y + Math.sin(a) * st.radius * 0.4);
    ctx.lineTo(pos.x + Math.cos(a) * (st.radius + 16), pos.y + Math.sin(a) * (st.radius + 16));
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(pos.x + Math.cos(a) * (st.radius + 18), pos.y + Math.sin(a) * (st.radius + 18), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#9fd8ff';
  ctx.beginPath(); ctx.arc(pos.x, pos.y, 9, 0, Math.PI * 2); ctx.fill();
  // Blinking beacon on top.
  const blink = 0.5 + 0.5 * Math.sin(state.time * 4);
  ctx.fillStyle = `rgba(255,80,80,${0.4 + blink * 0.6})`;
  ctx.beginPath(); ctx.arc(pos.x, pos.y - st.radius - 18, 3.5, 0, Math.PI * 2); ctx.fill();
  text(ctx, 'BASTION STATION', pos.x, pos.y - st.radius - 30, st.surveyed ? '#7dffa8' : '#dfeaff', 12, 'bold');
  text(ctx, 'fuel · repairs · ore buyer', pos.x, pos.y + st.radius + 16, '#8fa8c8', 10);
}

function paintAnomaly(ctx, state, an) {
  const pos = bodyPosition(an, state.time);
  const pulse = 0.6 + 0.4 * Math.sin(state.time * 2 + an.pulse);
  // Pulsing dashed ring marks the site.
  ctx.strokeStyle = `rgba(110,231,255,${0.25 + pulse * 0.4})`;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.arc(pos.x, pos.y, an.radius + 14 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  if (an.id === 'meridian') {
    // Derelict freighter: hull, containers, one lit window.
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(0.5 + Math.sin(state.time * 0.05) * 0.05);
    ctx.fillStyle = '#5a6a7d'; ctx.fillRect(-26, -7, 52, 14);
    ctx.fillStyle = '#3a4a5d'; ctx.fillRect(-34, -4, 10, 8);
    ctx.fillStyle = '#8a9aad';
    for (let i = 0; i < 3; i++) ctx.fillRect(-20 + i * 16, -12, 12, 5);
    ctx.fillStyle = `rgba(255,200,80,${0.3 + pulse * 0.5})`;
    ctx.fillRect(18, -3, 6, 6);
    ctx.restore();
  } else if (an.id === 'monolith') {
    // A black slab, older than the system.
    ctx.save();
    ctx.translate(pos.x, pos.y); ctx.rotate(0.3);
    const g = ctx.createLinearGradient(-8, -22, 8, 22);
    g.addColorStop(0, '#1a1a24'); g.addColorStop(0.5, '#05050a'); g.addColorStop(1, '#23233a');
    ctx.fillStyle = g; ctx.fillRect(-9, -24, 18, 48);
    ctx.strokeStyle = `rgba(180,120,255,${0.4 + pulse * 0.5})`; ctx.lineWidth = 1.5;
    ctx.strokeRect(-9, -24, 18, 48);
    ctx.restore();
  } else {
    // Comet Ilya: glowing head, fading tail.
    const tx = pos.x - 46, ty = pos.y + 26;
    const tail = ctx.createLinearGradient(pos.x, pos.y, tx, ty);
    tail.addColorStop(0, 'rgba(140,220,255,0.5)'); tail.addColorStop(1, 'rgba(140,220,255,0)');
    ctx.strokeStyle = tail; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pos.x, pos.y); ctx.lineTo(tx, ty); ctx.stroke();
    const cg = ctx.createRadialGradient(pos.x, pos.y, 1, pos.x, pos.y, an.radius);
    cg.addColorStop(0, '#eaf6ff'); cg.addColorStop(0.5, '#9fc4e8'); cg.addColorStop(1, 'rgba(60,110,160,0.4)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(pos.x, pos.y, an.radius * 0.7, 0, Math.PI * 2); ctx.fill();
  }
  text(ctx, an.name.toUpperCase(), pos.x, pos.y - an.radius - 26, an.surveyed ? '#7dffa8' : '#6ee7ff', 11, 'bold');
  if (an.surveyed) {
    text(ctx, '✓ CHARTED', pos.x, pos.y - an.radius - 42, '#7dffa8', 11);
  } else {
    text(ctx, 'anomaly — scan it', pos.x, pos.y + an.radius + 16, '#8fa8c8', 10);
  }
}

function paintAsteroid(ctx, a) {
  ctx.save();
  ctx.translate(a.x, a.y); ctx.rotate(a.angle);
  ctx.fillStyle = '#6b5a48';
  ctx.beginPath();
  for (let i = 0; i < a.verts.length; i++) {
    const ang = (i / a.verts.length) * Math.PI * 2;
    const r = a.radius * a.verts[i];
    if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.arc(-a.radius * 0.2, -a.radius * 0.2, a.radius * 0.35, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function paintWaypoint(ctx, state) {
  if (!state.waypoint) return;
  const s = state.ship, wp = state.waypoint;
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.setLineDash([8, 8]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(wp.x, wp.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(wp.x, wp.y, 12, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(wp.x - 18, wp.y); ctx.lineTo(wp.x - 6, wp.y);
  ctx.moveTo(wp.x + 6, wp.y); ctx.lineTo(wp.x + 18, wp.y);
  ctx.moveTo(wp.x, wp.y - 18); ctx.lineTo(wp.x, wp.y - 6);
  ctx.moveTo(wp.x, wp.y + 6); ctx.lineTo(wp.x, wp.y + 18);
  ctx.stroke();
  text(ctx, wp.label || 'NAV', wp.x, wp.y - 24, '#ffd166', 11, 'bold');
}

function paintShip(ctx, state) {
  const s = state.ship;
  if (state.landed) return; // parked on a surface, out of sight
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  if (s.thrusting) {
    // Flickering engine flame.
    const fl = 16 + Math.sin(state.time * 40) * 5 + Math.random() * 4;
    const fg = ctx.createLinearGradient(-12, 0, -12 - fl, 0);
    fg.addColorStop(0, 'rgba(255,220,120,0.95)');
    fg.addColorStop(0.5, 'rgba(255,140,50,0.7)');
    fg.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-12, -5); ctx.lineTo(-12 - fl, 0); ctx.lineTo(-12, 5); ctx.closePath(); ctx.fill();
  }
  // The hull: a sleek survey dart.
  const hg = ctx.createLinearGradient(0, -10, 0, 10);
  hg.addColorStop(0, '#e8f2ff'); hg.addColorStop(0.5, '#8fb4d8'); hg.addColorStop(1, '#3d5a78');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.moveTo(20, 0); ctx.lineTo(-6, -11); ctx.lineTo(-14, -6);
  ctx.lineTo(-10, 0); ctx.lineTo(-14, 6); ctx.lineTo(-6, 11);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(220,240,255,0.8)'; ctx.lineWidth = 1; ctx.stroke();
  // Cockpit glass and wing lights.
  ctx.fillStyle = '#6ee7ff';
  ctx.beginPath(); ctx.arc(7, 0, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff5a5a';
  ctx.beginPath(); ctx.arc(-8, -10, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7dffa8';
  ctx.beginPath(); ctx.arc(-8, 10, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (s.invuln > 0 && Math.floor(state.time * 10) % 2 === 0) {
    // Brief blink ring after a hit.
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, 22, 0, Math.PI * 2); ctx.stroke();
  }
  if (state.autopilot) {
    ctx.strokeStyle = 'rgba(255,209,102,0.7)'; ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.arc(s.x, s.y, 24, state.time, state.time + Math.PI * 1.5); ctx.stroke();
    ctx.setLineDash([]);
  }
  text(ctx, 'KESTREL', s.x, s.y + 30, '#dfeaff', 11);
}

function paintParticles(ctx, state) {
  for (const p of state.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function paintRings(ctx, state) {
  for (const r of state.rings) {
    ctx.globalAlpha = clamp(r.alpha, 0, 1);
    ctx.strokeStyle = '#6ee7ff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = clamp(r.alpha * 0.5, 0, 1);
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * 0.82, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function paintPopups(ctx, state) {
  for (const p of state.popups) {
    ctx.globalAlpha = clamp(p.life, 0, 1);
    text(ctx, p.text, p.x, p.y, p.color, 15, 'bold');
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ----

function gauge(ctx, x, y, w, h, frac, fill, labelText, valueText) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(x + 1, y + 1, (w - 2) * clamp(frac, 0, 1), h - 2);
  ctx.strokeStyle = 'rgba(160,200,255,0.4)'; ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillStyle = '#dfeaff';
  ctx.textAlign = 'left';
  ctx.fillText(labelText, x, y - 4);
  ctx.textAlign = 'right';
  ctx.fillText(valueText, x + w, y - 4);
}

function paintHud(ctx, state) {
  const W = WORLD.viewW;
  ctx.fillStyle = PALETTE.hudBg;
  ctx.fillRect(0, 0, W, 54);
  ctx.strokeStyle = PALETTE.hudLine; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, 54.5); ctx.lineTo(W, 54.5); ctx.stroke();
  // Title block.
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillStyle = '#ffd166';
  ctx.fillText('KESTREL DEEP', 14, 22);
  ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = PALETTE.dim;
  ctx.fillText('Veridia system survey', 14, 38);
  // Fuel and hull gauges.
  gauge(ctx, 220, 30, 150, 10, state.ship.fuel / SHIP.fuelMax, '#ff9f43', 'FUEL', `${Math.round(state.ship.fuel)}%`);
  gauge(ctx, 390, 30, 150, 10, state.ship.hull / SHIP.hullMax, state.ship.hull > 30 ? '#7dffa8' : '#ff6b6b', 'HULL', `${Math.round(state.ship.hull)}%`);
  // Resource figures.
  ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'left';
  const figs = [
    [`ORE ${state.ore}`, '#ffd166'],
    [`CREDITS ${state.credits}`, '#6ee7ff'],
    [`DATA ${surveyedCount(state)}/${GOAL.total}`, '#7dffa8'],
    [`SOL ${state.sol}`, '#dfeaff'],
    [`SCORE ${state.score}`, '#dfeaff'],
  ];
  let fx = 580;
  for (const [t, c] of figs) {
    ctx.fillStyle = c;
    ctx.fillText(t, fx, 24);
    fx += ctx.measureText(t).width + 26;
  }
  ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = PALETTE.dim;
  ctx.fillText(`Objective: chart ${GOAL.total} discoveries — ${surveyedCount(state)} done`, 580, 42);
  // Speed readout, right-aligned.
  const sp = Math.hypot(state.ship.vx, state.ship.vy);
  ctx.textAlign = 'right'; ctx.fillStyle = '#8fa8c8'; ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`VEL ${Math.round(sp)} m/s`, W - 14, 42);
  // Warnings, blinking.
  if (state.phase === PHASE.PLAY && (state.ship.fuel < 20 || state.ship.hull < 30)) {
    const warn = state.ship.fuel < 20
      ? '⚠ LOW FUEL — reach Bastion Station or Thalassa'
      : '⚠ HULL CRITICAL — dock at Bastion to repair';
    ctx.textAlign = 'center'; ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = Math.floor(state.time * 3) % 2 ? '#ff6b6b' : '#ffb0b0';
    ctx.fillText(warn, W / 2, 72);
  }
  // Transient message bar.
  if (state.messageTimer > 0 && state.message) {
    ctx.textAlign = 'center'; ctx.font = '13px system-ui, sans-serif';
    const mw = ctx.measureText(state.message).width + 24;
    ctx.fillStyle = 'rgba(6,12,26,0.85)';
    ctx.fillRect(W / 2 - mw / 2, 84, mw, 26);
    ctx.strokeStyle = PALETTE.hudLine; ctx.strokeRect(W / 2 - mw / 2, 84, mw, 26);
    ctx.fillStyle = '#dfeaff';
    ctx.fillText(state.message, W / 2, 102);
  }
}

function paintMinimap(ctx, state) {
  const { x: x0, y: y0, w, h } = MAP;
  const scale = w / (WORLD.size + 400);
  const mx = (wx) => x0 + w / 2 + wx * scale;
  const my = (wy) => y0 + h / 2 + wy * scale;
  ctx.fillStyle = 'rgba(6,12,26,0.82)';
  ctx.fillRect(x0, y0, w, h);
  ctx.strokeStyle = PALETTE.hudLine; ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
  ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#dfeaff';
  ctx.fillText('SYSTEM MAP — click to set course', x0 + 8, y0 + 15);
  // The star.
  ctx.fillStyle = '#ffcf5e';
  ctx.beginPath(); ctx.arc(mx(0), my(0), 4, 0, Math.PI * 2); ctx.fill();
  for (const p of state.planets) {
    const pos = bodyPosition(p, state.time);
    ctx.fillStyle = p.surveyed ? '#7dffa8' : p.base;
    ctx.beginPath(); ctx.arc(mx(pos.x), my(pos.y), p.kind === 'gas' ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
  }
  const sp = bodyPosition(state.station, state.time);
  ctx.fillStyle = '#6ee7ff';
  ctx.fillRect(mx(sp.x) - 3, my(sp.y) - 3, 6, 6);
  for (const an of state.anomalies) {
    const pos = bodyPosition(an, state.time);
    ctx.fillStyle = an.surveyed ? '#7dffa8' : '#b47fff';
    ctx.beginPath(); ctx.arc(mx(pos.x), my(pos.y), 3, 0, Math.PI * 2); ctx.fill();
  }
  // The belt as a faint ring.
  ctx.strokeStyle = 'rgba(180,160,120,0.35)';
  ctx.beginPath(); ctx.arc(mx(0), my(0), BELT.orbit * scale, 0, Math.PI * 2); ctx.stroke();
  if (state.waypoint) {
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(mx(state.waypoint.x), my(state.waypoint.y), 4, 0, Math.PI * 2); ctx.stroke();
  }
  // The ship, ringed in white.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mx(state.ship.x), my(state.ship.y), 3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath(); ctx.arc(mx(state.ship.x), my(state.ship.y), 6, 0, Math.PI * 2); ctx.stroke();
  ctx.font = '10px system-ui, sans-serif'; ctx.fillStyle = '#8fa8c8'; ctx.textAlign = 'left';
  ctx.fillText('● planet   ◆ station   ● anomaly   ○ you', x0 + 8, y0 + h - 8);
}

// Word-wrap a log line to a width, returning [first line, rest].
function wrapTwo(ctx, line, maxW) {
  const words = line.split(' ');
  const take = (ws) => {
    let out = '';
    for (const word of ws) {
      if (ctx.measureText(`${out}${word} `).width > maxW) break;
      out += `${word} `;
    }
    return out.trim();
  };
  const first = take(words) || words[0];
  const rest = take(line.slice(first.length).trim().split(' ').filter(Boolean));
  return [first, rest];
}

function paintLog(ctx, state) {
  const { x: x0, y: y0, w } = LOG;
  const entries = state.log.slice(-7);
  const h = 30 + entries.length * 30;
  ctx.fillStyle = 'rgba(6,12,26,0.78)';
  ctx.fillRect(x0, y0, w, h);
  ctx.strokeStyle = PALETTE.hudLine; ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
  ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd166';
  ctx.fillText('▸ DISCOVERY LOG', x0 + 10, y0 + 18);
  ctx.font = '11px system-ui, sans-serif';
  let y = y0 + 38;
  for (const e of entries) {
    const color = e.kind === 'bad' ? '#ff8a8a'
      : e.kind === 'anomaly' ? '#6ee7ff'
      : e.kind === 'win' ? '#7dffa8'
      : e.kind === 'trade' ? '#ffd166'
      : '#c9d8ee';
    ctx.fillStyle = color;
    const [first, rest] = wrapTwo(ctx, `S${e.sol}  ${e.text}`, w - 20);
    ctx.fillText(first, x0 + 10, y);
    if (rest) { y += 14; ctx.fillText(rest, x0 + 10, y); }
    y += 16;
  }
}

// ---- action buttons (clickable; rects shared with main.js) ----

export function hudButtons(state) {
  const btns = [];
  const { y, h, x0 } = BUTTON_ROW;
  let x = x0;
  const add = (id, labelText, enabled, w = 96) => {
    btns.push({ id, x, y, w, h, label: labelText, enabled });
    x += w + 8;
  };
  if (state.phase === PHASE.PLAY) {
    const near = nearestTarget(state, Infinity);
    add('scan', 'SCAN  [E]', !!near && !near.target.surveyed && state.ship.fuel >= 2);
    const land = nearestLandable(state);
    const speed = Math.hypot(state.ship.vx, state.ship.vy);
    add('land', 'LAND  [L]', !!land && speed <= 70);
    if (state.docked) {
      add('fuel', 'FUEL +10', state.credits >= 10 && state.ship.fuel < 100, 104);
      add('repair', 'REPAIR +10', state.credits >= 10 && state.ship.hull < 100, 112);
      add('sell', 'SELL ORE', state.ore > 0, 96);
    }
  }
  return btns;
}

function paintButtons(ctx, state) {
  for (const b of hudButtons(state)) {
    ctx.fillStyle = b.enabled ? 'rgba(20,40,70,0.9)' : 'rgba(12,20,36,0.75)';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = b.enabled ? '#6ee7ff' : 'rgba(120,160,200,0.3)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h);
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = b.enabled ? '#dfeaff' : '#5a7089';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + 23);
  }
  // Controls hint along the bottom.
  ctx.textAlign = 'left'; ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(200,220,245,0.85)';
  ctx.fillText('W/↑ thrust · A/D steer · S brake · E scan · L land · click map to set course · P pause · M mute · R restart', 14, 700);
}

// Contextual hint above the buttons: what to do next, right now.
function paintHint(ctx, state) {
  if (state.phase !== PHASE.PLAY || state.landed) return;
  let hint = '';
  const near = nearestTarget(state, Infinity);
  if (near && !near.target.surveyed) {
    hint = `${near.target.name} in scanner range — press E or SCAN to chart it`;
  } else {
    const land = nearestLandable(state);
    if (land) {
      const speed = Math.hypot(state.ship.vx, state.ship.vy);
      hint = speed <= 70
        ? `${land.planet.name} below — press L or LAND to touch down and mine ${land.planet.ore} ore`
        : `${land.planet.name} below — brake below 70 m/s to land`;
    } else if (state.docked) {
      hint = 'Docked at Bastion — FUEL, REPAIR and SELL ORE are open (bottom right)';
    } else if (state.ship.fuel < 15) {
      hint = 'Fuel low — set course for Bastion Station (click it on the map)';
    }
  }
  if (!hint) return;
  ctx.textAlign = 'center'; ctx.font = 'bold 13px system-ui, sans-serif';
  const w = ctx.measureText(hint).width + 28;
  ctx.fillStyle = 'rgba(6,12,26,0.85)';
  ctx.fillRect(640 - w / 2, 628, w, 28);
  ctx.strokeStyle = 'rgba(255,209,102,0.6)'; ctx.strokeRect(640 - w / 2, 628, w, 28);
  ctx.fillStyle = '#ffd166';
  ctx.fillText(hint, 640, 647);
}

// ---- overlays ----

function shade(ctx, alpha = 0.72) {
  ctx.fillStyle = `rgba(3,6,14,${alpha})`;
  ctx.fillRect(0, 0, WORLD.viewW, WORLD.viewH);
}

function paintTitle(ctx, state) {
  shade(ctx, 0.62);
  ctx.textAlign = 'center';
  ctx.font = 'bold 54px system-ui, sans-serif'; ctx.fillStyle = '#ffd166';
  ctx.fillText('KESTREL DEEP', 640, 170);
  ctx.font = '20px system-ui, sans-serif'; ctx.fillStyle = '#dfeaff';
  ctx.fillText('Chart the Veridia system. Ten discoveries. One small ship.', 640, 208);
  ctx.font = '15px system-ui, sans-serif'; ctx.fillStyle = '#9fb8d8';
  const lines = [
    'Fly the survey vessel Kestrel across a living star system.',
    'Scan 6 planets, Bastion Station and 3 anomalies — then land to mine ore,',
    'sell it at Bastion, and keep your fuel and hull alive in the asteroid belt.',
    '',
    'W / ↑ thrust      A / D steer      S brake      E scan      L land',
    'Click the system map to set a course — the autopilot flies it for you.',
    'Click SCAN / LAND on screen, or steer with the mouse: aim, hold to thrust.',
    '',
    'Watch the corona of Veridia — it burns. Watch the belt — it bites.',
  ];
  let y = 252;
  for (const l of lines) { ctx.fillText(l, 640, y); y += 24; }
  ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillStyle = '#7dffa8';
  ctx.fillText('— Click or press ENTER to launch —', 640, y + 26);
  ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#8fa8c8';
  ctx.fillText('An original game. No libraries, no network — just canvas, physics and nerve.', 640, y + 58);
}

function paintPause(ctx, state) {
  shade(ctx, 0.6);
  ctx.textAlign = 'center';
  ctx.font = 'bold 40px system-ui, sans-serif'; ctx.fillStyle = '#dfeaff';
  ctx.fillText('PAUSED', 640, 330);
  ctx.font = '16px system-ui, sans-serif'; ctx.fillStyle = '#9fb8d8';
  ctx.fillText('Press P or click to resume', 640, 368);
}

function paintEnd(ctx, state, won) {
  shade(ctx, 0.72);
  ctx.textAlign = 'center';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillStyle = won ? '#7dffa8' : '#ff6b6b';
  ctx.fillText(won ? 'SYSTEM CHARTED' : 'MISSION LOST', 640, 150);
  ctx.font = '18px system-ui, sans-serif'; ctx.fillStyle = '#dfeaff';
  ctx.fillText(
    won
      ? `All ${GOAL.total} discoveries charted. The Veridia system is on the map — because of you.`
      : 'The Kestrel is gone. The system keeps its secrets… this time.',
    640, 190);
  const rows = [
    ['Discoveries', `${surveyedCount(state)} / ${GOAL.total}`],
    ['Scans', `${state.stats.scans}`],
    ['Landings', `${state.stats.landings}`],
    ['Ore sold', `${state.stats.sold}`],
    ['Distance flown', `${Math.round(state.stats.distance / 1000)}k km`],
    ['Sols', `${state.sol}`],
    ['FINAL SCORE', `${state.score}`],
  ];
  let y = 240;
  for (const [k, v] of rows) {
    const big = k === 'FINAL SCORE';
    ctx.font = big ? 'bold 18px system-ui, sans-serif' : '16px system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.fillStyle = '#9fb8d8'; ctx.fillText(k, 610, y);
    ctx.textAlign = 'left'; ctx.fillStyle = big ? '#ffd166' : '#dfeaff';
    ctx.fillText(v, 670, y);
    y += 30;
  }
  ctx.textAlign = 'center'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.fillStyle = '#7dffa8';
  ctx.fillText('— Press R or click to fly again —', 640, y + 24);
}
