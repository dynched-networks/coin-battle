/**
 * WebSocket client. All game traffic is JSON; position updates are sent at a
 * fixed 25 Hz so the opponent moves smoothly without flooding the server.
 */

export class Net {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.joined = false;
    this.closedByUs = false;
  }

  connect({ mode, code, name, level, goalScore, matchSeconds, flyers, mines }) {
    return new Promise((resolve, reject) => {
      if (this.ws) {
        reject(new Error('Already connected.'));
        return;
      }

      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      let socket;
      try {
        socket = new WebSocket(`${scheme}://${location.host}/ws`);
      } catch {
        reject(new Error('This browser could not open a game connection.'));
        return;
      }
      this.ws = socket;

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.close();
        reject(new Error('The game server did not answer. Try again.'));
      }, 8000);

      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };

      socket.addEventListener('open', () => {
        socket.send(
          JSON.stringify({ t: 'join', mode, code, name, level, goalScore, matchSeconds, flyers, mines })
        );
      });

      socket.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!msg || typeof msg.t !== 'string') return;

        if (!this.joined) {
          if (msg.t === 'joined') {
            this.joined = true;
            finish(resolve, msg);
          } else if (msg.t === 'error') {
            finish(reject, new Error(msg.message || 'Could not join that battle.'));
            this.closedByUs = true;
            socket.close();
            return;
          }
        }

        const handler = this.handlers[msg.t];
        if (handler) {
          try {
            handler(msg);
          } catch (error) {
            console.error('Handler failed for', msg.t, error);
          }
        }
      });

      socket.addEventListener('error', () => {
        if (!this.joined) finish(reject, new Error('Could not reach the game server.'));
      });

      socket.addEventListener('close', () => {
        clearTimeout(timer);
        this.ws = null;
        if (!this.joined) finish(reject, new Error('The connection closed before the battle started.'));
        else if (!this.closedByUs) this.handlers.close?.();
      });
    });
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close() {
    this.closedByUs = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // already gone
      }
      this.ws = null;
    }
  }
}
