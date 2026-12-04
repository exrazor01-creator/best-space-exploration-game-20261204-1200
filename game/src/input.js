// Kestrel Deep — keyboard and mouse. Tracks held keys, the cursor and
// clicks; main.js turns clicks into game actions (buttons, map courses).

export function createInput() {
  return {
    keys: new Set(), // held keys, lower-cased single chars or key names
    thrust: false,
    turn: 0, // -1 left, 0 none, +1 right
    brake: false,
    mouseSteer: false, // true while the pointer is over the play field
    mouseDown: false,
    mouseX: 0, mouseY: 0, // cursor in canvas pixels
    mouseAngle: null, // world-space angle to the cursor (set by main.js)
    clicked: null, // {x, y} — consumed once by main.js
    pressed: new Set(), // edge-triggered keys, consumed once by main.js
  };
}

function normKey(e) {
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

export function attachInput(input, canvas, onKey) {
  const down = (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    const k = normKey(e);
    input.keys.add(k);
    input.pressed.add(k);
    if (onKey) onKey(k);
  };
  const up = (e) => input.keys.delete(normKey(e));
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', () => input.keys.clear());

  const trackPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouseX = (e.clientX - r.left) * (canvas.width / r.width);
    input.mouseY = (e.clientY - r.top) * (canvas.height / r.height);
    // The log panel (left) and the buttons (bottom right) are not play field.
    input.mouseSteer = input.mouseY < 620 && input.mouseX > 320;
  };
  canvas.addEventListener('pointermove', trackPointer);
  canvas.addEventListener('pointerdown', (e) => {
    input.mouseDown = true;
    trackPointer(e);
    input.clicked = { x: input.mouseX, y: input.mouseY };
  });
  window.addEventListener('pointerup', () => { input.mouseDown = false; });
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}

// Read the held keys into the per-frame thrust / turn / brake flags.
export function pollKeys(input) {
  const k = input.keys;
  input.thrust = k.has('w') || k.has('ArrowUp');
  input.brake = k.has('s') || k.has('ArrowDown');
  input.turn = (k.has('a') || k.has('ArrowLeft') ? -1 : 0)
    + (k.has('d') || k.has('ArrowRight') ? 1 : 0);
}
