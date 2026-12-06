/**
 * Keyboard and gamepad input for the local player. Arrow keys and WASD work,
 * and a paired controller can drive the same runner. Each player is on their
 * own machine and only ever controls one runner.
 */

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const JUMP = new Set(['Space', 'KeyW', 'ArrowUp', 'KeyZ']);
const GRAB = new Set(['KeyE', 'KeyF']);

const STICK_DEADZONE = 0.3;
// Standard gamepad layout: 14 is D-pad left, 15 is D-pad right.
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
// Standard gamepad positions: 0 is the bottom face button and 1 is the right
// one. A Switch Pro labels those B and A (the reverse of Xbox), so accepting
// both means either primary face button jumps without a remap.
const JUMP_BUTTONS = [0, 1];
const GRAB_BUTTON = 2;
const NINTENDO_ID = /nintendo|switch|joy-con|pro controller|057e/i;

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

export function isNintendoPad(pad) {
  return Boolean(pad && NINTENDO_ID.test(pad.id || ''));
}

/**
 * Read the parts of a gamepad this game uses. Kept pure so the mapping can be
 * checked without physical hardware.
 */
export function readGamepad(pad) {
  if (!pad || !pad.connected) return { left: false, right: false, jump: false, grab: false };
  const axis = Number(pad.axes?.[0]) || 0;
  const pressed = (index) => {
    const button = pad.buttons?.[index];
    return Boolean(button && (button.pressed || button.value > 0.5));
  };
  return {
    left: axis < -STICK_DEADZONE || pressed(DPAD_LEFT),
    right: axis > STICK_DEADZONE || pressed(DPAD_RIGHT),
    jump: JUMP_BUTTONS.some((index) => pressed(index)),
    grab: pressed(GRAB_BUTTON),
  };
}

function connectedGamepad() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  try {
    const pads = navigator.getGamepads();
    if (!pads) return null;
    for (let index = 0; index < pads.length; index++) {
      const pad = pads[index];
      if (pad && pad.connected) return pad;
    }
  } catch {
    // The API can be blocked by policy; behave as if no pad is present.
  }
  return null;
}

export class Input {
  constructor({ onGamepadChange } = {}) {
    this.left = false;
    this.right = false;
    this.jumpHeld = false;
    this.jumpPressed = false;
    // Disabled until a match starts, so menu typing and space activation are
    // left alone.
    this._enabled = false;

    this.keyLeft = false;
    this.keyRight = false;
    this.keyJumpHeld = false;
    this.grabPressed = false;
    this.padLeft = false;
    this.padRight = false;
    this.padJumpHeld = false;
    this.padJumpDown = false;
    this.padGrabDown = false;
    this.touchLeft = false;
    this.touchRight = false;
    this.touchJumpHeld = false;
    this.touchGrabHeld = false;
    this.pad = null;
    this.padKey = '';
    this.onGamepadChange = onGamepadChange;

    this.onKeyDown = (event) => this.handle(event, true);
    this.onKeyUp = (event) => this.handle(event, false);
    this.onBlur = () => {
      this.keyLeft = false;
      this.keyRight = false;
      this.keyJumpHeld = false;
      this.grabPressed = false;
      this.touchLeft = false;
      this.touchRight = false;
      this.touchJumpHeld = false;
      this.touchGrabHeld = false;
      this.refresh();
    };
    this.onGamepadConnected = () => this.poll();
    this.onGamepadDisconnected = () => this.poll();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);

    if (typeof requestAnimationFrame === 'function') {
      this.tick = () => {
        this.poll();
        requestAnimationFrame(this.tick);
      };
      requestAnimationFrame(this.tick);
    }
  }

  get enabled() {
    return this._enabled;
  }

  set enabled(value) {
    const next = Boolean(value);
    if (next === this._enabled) return;
    this._enabled = next;
    if (next) {
      // A button already held when input turns on is not a new press.
      const padState = readGamepad(this.pad);
      this.padJumpDown = padState.jump;
      this.padGrabDown = padState.grab;
      this.touchLeft = false;
      this.touchRight = false;
      this.touchJumpHeld = false;
      this.touchGrabHeld = false;
      this.jumpPressed = false;
      this.grabPressed = false;
      this.refresh();
    } else {
      this.clear();
    }
  }

  handle(event, down) {
    if (!this.enabled || isTypingTarget(event.target)) return;
    const code = event.code;
    const isLeft = LEFT.has(code);
    const isRight = RIGHT.has(code);
    const isJump = JUMP.has(code);
    const isGrab = GRAB.has(code);
    if (!isLeft && !isRight && !isJump && !isGrab) return;

    event.preventDefault();

    if (isLeft) this.keyLeft = down;
    if (isRight) this.keyRight = down;
    if (isJump) {
      if (down && !event.repeat) this.jumpPressed = true;
      this.keyJumpHeld = down;
    }
    if (isGrab && down && !event.repeat) this.grabPressed = true;
    this.refresh();
  }

  refresh() {
    this.left = this.keyLeft || this.padLeft || this.touchLeft;
    this.right = this.keyRight || this.padRight || this.touchRight;
    this.jumpHeld = this.keyJumpHeld || this.padJumpHeld || this.touchJumpHeld;
  }

  setTouchLeft(down) {
    this.touchLeft = this.enabled && Boolean(down);
    this.refresh();
  }

  setTouchRight(down) {
    this.touchRight = this.enabled && Boolean(down);
    this.refresh();
  }

  setTouchJump(down) {
    const next = this.enabled && Boolean(down);
    if (next && !this.touchJumpHeld) this.jumpPressed = true;
    this.touchJumpHeld = next;
    this.refresh();
  }

  setTouchGrab(down) {
    const next = this.enabled && Boolean(down);
    if (next && !this.touchGrabHeld) this.grabPressed = true;
    this.touchGrabHeld = next;
  }

  poll() {
    const pad = connectedGamepad();
    this.setPad(pad);
    const state = readGamepad(pad);

    if (this.enabled) {
      this.padLeft = state.left;
      this.padRight = state.right;
      this.padJumpHeld = state.jump;
      if (state.jump && !this.padJumpDown) this.jumpPressed = true;
      if (state.grab && !this.padGrabDown) this.grabPressed = true;
    } else {
      this.padLeft = false;
      this.padRight = false;
      this.padJumpHeld = false;
    }
    // Track the buttons even while disabled so starting a match with one held
    // does not fire an unintended action.
    this.padJumpDown = state.jump;
    this.padGrabDown = state.grab;
    this.refresh();
  }

  setPad(pad) {
    const key = pad ? `${pad.index}|${pad.id}|${pad.mapping}` : '';
    if (key === this.padKey) {
      this.pad = pad;
      return;
    }
    this.pad = pad;
    this.padKey = key;
    this.onGamepadChange?.(pad ? { id: pad.id, nintendo: isNintendoPad(pad) } : null);
  }

  /** True once per physical jump press. */
  takeJump() {
    const pressed = this.jumpPressed;
    this.jumpPressed = false;
    return pressed;
  }

  /** True once per grab/throw press. */
  takeGrab() {
    const pressed = this.grabPressed;
    this.grabPressed = false;
    return pressed;
  }

  clear() {
    this.keyLeft = false;
    this.keyRight = false;
    this.keyJumpHeld = false;
    this.padLeft = false;
    this.padRight = false;
    this.padJumpHeld = false;
    this.touchLeft = false;
    this.touchRight = false;
    this.touchJumpHeld = false;
    this.touchGrabHeld = false;
    this.jumpPressed = false;
    this.grabPressed = false;
    // A held button should not count as a fresh press on the next frame.
    const padState = readGamepad(this.pad);
    this.padJumpDown = padState.jump;
    this.padGrabDown = padState.grab;
    this.refresh();
  }
}
