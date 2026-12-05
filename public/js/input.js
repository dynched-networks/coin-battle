/**
 * Keyboard input for the local player. Both arrow keys and WASD work, because
 * each player is on their own machine and only ever controls one runner.
 */

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const JUMP = new Set(['Space', 'KeyW', 'ArrowUp', 'KeyZ']);

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

export class Input {
  constructor() {
    this.left = false;
    this.right = false;
    this.jumpHeld = false;
    this.jumpPressed = false;
    this.enabled = true;

    this.onKeyDown = (event) => this.handle(event, true);
    this.onKeyUp = (event) => this.handle(event, false);
    this.onBlur = () => {
      this.left = false;
      this.right = false;
      this.jumpHeld = false;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  handle(event, down) {
    if (!this.enabled || isTypingTarget(event.target)) return;
    const code = event.code;
    const isLeft = LEFT.has(code);
    const isRight = RIGHT.has(code);
    const isJump = JUMP.has(code);
    if (!isLeft && !isRight && !isJump) return;

    event.preventDefault();

    if (isLeft) this.left = down;
    if (isRight) this.right = down;
    if (isJump) {
      if (down && !event.repeat) this.jumpPressed = true;
      this.jumpHeld = down;
    }
  }

  /** True once per physical jump press. */
  takeJump() {
    const pressed = this.jumpPressed;
    this.jumpPressed = false;
    return pressed;
  }

  clear() {
    this.left = false;
    this.right = false;
    this.jumpHeld = false;
    this.jumpPressed = false;
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
