// Kestrel Deep — the Veridia system, tuned. All distances are world units;
// the system is a 7200 x 7200 square centred on the star Veridia.
// One star, six planets, one station, three anomalies: ten discoveries.

// The playfield and the star at its heart.
export const WORLD = {
  size: 7200,
  half: 3600,
  starX: 0,
  starY: 0,
  starRadius: 230,
  heatRadius: 420, // closer than this, the corona cooks the hull
  viewW: 1280,
  viewH: 720,
};

// The survey vessel Kestrel: how she flies, what it costs.
export const SHIP = {
  radius: 14,
  thrust: 260, // acceleration, units per second squared
  turnRate: 3.4, // radians per second
  maxSpeed: 340,
  drag: 0.35, // velocity lost per second
  fuelMax: 100,
  fuelBurn: 5.5, // fuel per second of thrust
  scanCost: 2, // fuel per scan
  hullMax: 100,
  scanRange: 300, // how far past a body's edge the scanner reaches
  closeScanGap: 120, // scan this close to a body for the close-survey bonus
  landRange: 34, // how far past a planet's edge landing still works
  landMaxSpeed: 70, // faster than this and the landing is refused
  landCost: 4, // fuel per landing burn
};

// Worlds. angle0 is the starting angle on the orbit, orbitSpeed the drift
// in radians per game-second. Five worlds can be landed on and mined;
// the ringed gas giant is scan-only.
export const PLANETS = [
  { id: 'pyrrha', name: 'Pyrrha', kind: 'lava', orbit: 640, radius: 46, orbitSpeed: 0.011, angle0: 0.6,
    base: '#c1440e', dark: '#5e1f04', light: '#ff8c42', landable: true, ore: 40,
    blurb: 'Scorched rock world. Rivers of basalt glass, ore veins exposed by the heat.' },
  { id: 'thalassa', name: 'Thalassa', kind: 'ocean', orbit: 1060, radius: 58, orbitSpeed: 0.008, angle0: 2.4,
    base: '#1d6fb8', dark: '#0a2f52', light: '#7fd4ff', landable: true, ore: 30, refuel: 25,
    blurb: 'Ocean world. Ice-mining rigs on the poles crack water into fuel.' },
  { id: 'verdania', name: 'Verdania', kind: 'garden', orbit: 1520, radius: 62, orbitSpeed: 0.006, angle0: 4.1,
    base: '#3f9e4d', dark: '#123f1e', light: '#a8e063', landable: true, ore: 50,
    blurb: 'Garden world. Bioluminescent forests; the richest survey target in the system.' },
  { id: 'kargath', name: 'Kargath', kind: 'gas', orbit: 2120, radius: 96, orbitSpeed: 0.004, angle0: 5.5,
    base: '#c98f4e', dark: '#6b4423', light: '#f2cf9a', landable: false, ore: 0,
    blurb: 'Ringed gas giant. Storm bands hide deep-atmosphere probes — scan only, never land.' },
  { id: 'nyx', name: 'Nyx', kind: 'ice', orbit: 2720, radius: 50, orbitSpeed: 0.003, angle0: 1.3,
    base: '#9fc4e8', dark: '#3a5a7d', light: '#eaf6ff', landable: true, ore: 35,
    blurb: 'Ice world on the dark edge. Frozen methane seas, glittering crater fields.' },
  { id: 'aurelia', name: 'Aurelia', kind: 'crystal', orbit: 3260, radius: 54, orbitSpeed: 0.0022, angle0: 3.3,
    base: '#b06fc4', dark: '#4a2560', light: '#e8b4ff', landable: true, ore: 60,
    blurb: 'Crystal desert. Singing spires of quartz; the farthest, richest claim.' },
];

// Bastion Station: the only place to buy fuel, patch the hull and sell ore.
// Prices are 1 credit per unit, flat.
export const STATION = {
  id: 'bastion', name: 'Bastion Station', orbit: 1820, radius: 34, orbitSpeed: 0.005, angle0: 0.2,
  fuelPrice: 1,
  repairPrice: 1,
};

// Anomalies sit still (the comet drifts). Charting one pays salvage in credits.
export const ANOMALIES = [
  { id: 'meridian', name: 'Derelict Freighter SS Meridian', x: -1450, y: 1150, radius: 40, salvage: 25,
    blurb: 'A colony freighter, dark for forty years. Its manifest is still on board.' },
  { id: 'monolith', name: 'The Monolith', x: 2350, y: -1750, radius: 34, salvage: 30,
    blurb: 'A black slab, older than the system. It hums when the scanner passes over it.' },
  { id: 'comet', name: 'Comet Ilya', x: -2600, y: -2400, radius: 30, salvage: 20, driftX: 6, driftY: 4,
    blurb: 'A slow comet trailing blue ice. Core samples read off the charts.' },
];

// The Kargath asteroid belt: a ring of drifting rocks between the gas giant
// and the ice world. Hitting one at speed hurts.
export const BELT = { orbit: 2420, width: 260, count: 110, minR: 7, maxR: 20 };

// The goal: chart every planet, the station and every anomaly.
export const GOAL = {
  bodies: 7, // six planets + Bastion Station
  anomalies: 3,
  get total() { return this.bodies + this.anomalies; },
};

export const PALETTE = {
  bg: '#04060f',
  hudBg: 'rgba(6,12,26,0.82)',
  hudLine: 'rgba(120,180,255,0.35)',
  text: '#dfeaff',
  dim: '#8fa8c8',
  accent: '#ffd166',
  cyan: '#6ee7ff',
  green: '#7dffa8',
  red: '#ff6b6b',
  orange: '#ff9f43',
};

// Scoring. A scan flown close in earns a close-survey bonus on top.
export const SCORE = {
  survey: 100,
  anomaly: 150,
  closeSurvey: 25,
  oreUnit: 2,
  creditUnit: 1,
  victoryBonus: 500,
};
