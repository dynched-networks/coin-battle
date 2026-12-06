import test from 'node:test';
import assert from 'node:assert/strict';
import { Input, isNintendoPad, readGamepad } from '../public/js/input.js';

const button = (pressed = false, value = 0) => ({ pressed, value });
const makePad = (overrides = {}) => ({
  connected: true,
  id: 'Xbox Wireless Controller',
  mapping: 'standard',
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 16 }, () => button()),
  ...overrides,
});
const setButton = (pad, index, pressed, value = pressed ? 1 : 0) => {
  pad.buttons[index] = button(pressed, value);
};

test('maps the stick, D-pad and face buttons', () => {
  assert.deepEqual(readGamepad(null), { left: false, right: false, jump: false, grab: false });

  const pad = makePad();
  assert.deepEqual(readGamepad(pad), { left: false, right: false, jump: false, grab: false });

  pad.axes[0] = -0.5;
  assert.equal(readGamepad(pad).left, true);
  pad.axes[0] = 0.5;
  assert.equal(readGamepad(pad).right, true);
  pad.axes[0] = 0.3;
  assert.equal(readGamepad(pad).right, false);
  pad.axes[0] = 0;

  setButton(pad, 14, true);
  assert.equal(readGamepad(pad).left, true);
  setButton(pad, 14, false);
  setButton(pad, 15, true);
  assert.equal(readGamepad(pad).right, true);
  setButton(pad, 15, false);

  for (const index of [0, 1]) {
    setButton(pad, index, true);
    assert.equal(readGamepad(pad).jump, true, `button ${index} jumps`);
    setButton(pad, index, false);
  }

  setButton(pad, 0, false, 0.7);
  assert.equal(readGamepad(pad).jump, true, 'analog face button jumps');
  setButton(pad, 0, false, 0.2);
  assert.equal(readGamepad(pad).jump, false);
  setButton(pad, 2, true);
  assert.equal(readGamepad(pad).jump, false, 'secondary face button does not jump');
  assert.equal(readGamepad(pad).grab, true, 'secondary face button grabs');
});

test('recognizes Nintendo controller ids', () => {
  assert.equal(
    isNintendoPad({ id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)' }),
    true
  );
  assert.equal(isNintendoPad({ id: 'Nintendo Switch Pro Controller' }), true);
  assert.equal(isNintendoPad({ id: 'Xbox Wireless Controller' }), false);
  assert.equal(isNintendoPad({ id: 'DualSense Wireless Controller' }), false);
});

test('merges keyboard, gamepad and touch input and registers a new pad first press', () => {
  globalThis.window = { addEventListener() {} };
  globalThis.HTMLElement = class {};
  globalThis.requestAnimationFrame = () => 1;

  let currentPad = null;
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => (currentPad ? [currentPad] : []) },
    configurable: true,
  });

  const changes = [];
  const input = new Input({ onGamepadChange: (info) => changes.push(info) });
  const press = (code, down, repeat = false) =>
    input.handle({ code, target: {}, repeat, preventDefault() {} }, down);

  input.enabled = true;
  input.poll();

  press('KeyD', true);
  assert.equal(input.right, true);
  press('KeyD', false);
  assert.equal(input.right, false);
  press('Space', true);
  assert.equal(input.takeJump(), true);
  press('Space', false);
  assert.equal(input.jumpHeld, false);
  press('ArrowLeft', true);
  assert.equal(input.left, true);
  press('ArrowLeft', false);
  assert.equal(input.left, false);
  press('KeyE', true);
  assert.equal(input.takeGrab(), true);
  press('KeyE', false);
  assert.equal(input.takeGrab(), false, 'grab is edge-triggered');

  input.setTouchRight(true);
  assert.equal(input.right, true);
  input.setTouchRight(false);
  input.setTouchLeft(true);
  assert.equal(input.left, true);
  input.setTouchLeft(false);
  input.setTouchJump(true);
  assert.equal(input.jumpHeld, true);
  assert.equal(input.takeJump(), true);
  input.setTouchJump(false);
  assert.equal(input.jumpHeld, false);
  input.setTouchGrab(true);
  assert.equal(input.takeGrab(), true);
  input.setTouchGrab(false);

  // Browsers expose a pad on the first button press; that press should jump.
  const firstPad = makePad({ id: 'Nintendo Switch Pro Controller' });
  setButton(firstPad, 0, true);
  currentPad = firstPad;
  input.poll();
  assert.equal(input.takeJump(), true, 'connecting press jumps');
  assert.equal(changes.at(-1).nintendo, true);
  assert.equal('mapping' in changes.at(-1), false);

  setButton(firstPad, 0, false);
  input.poll();
  firstPad.axes[0] = 0.8;
  input.poll();
  assert.equal(input.right, true);
  firstPad.axes[0] = 0;
  input.poll();

  setButton(firstPad, 1, true);
  input.poll();
  assert.equal(input.takeJump(), true, 'right face button jumps');
  setButton(firstPad, 1, false);
  input.poll();

  setButton(firstPad, 2, true);
  input.poll();
  assert.equal(input.takeGrab(), true, 'secondary face button grabs');
  setButton(firstPad, 2, false);
  input.poll();

  input.enabled = false;
  assert.equal(input.right, false);
  input.setTouchRight(true);
  assert.equal(input.right, false, 'touch movement is ignored while disabled');
  input.setTouchRight(false);
  setButton(firstPad, 0, true);
  input.poll();
  input.enabled = true;
  input.poll();
  assert.equal(input.takeJump(), false, 'a button held at enable does not fire');

  currentPad = null;
  input.poll();
  assert.equal(changes.at(-1), null);
  assert.equal(input.takeJump(), false);
});
