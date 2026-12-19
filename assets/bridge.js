'use strict';

// Serialise user actions and clock updates. A timed-out WebKit callback may
// still arrive while the next request is pending, so match its sequence too.
window.orbitRequest = (() => {
  const native = window.webkit?.messageHandlers?.orbit;
  let queue = Promise.resolve();
  let sequence = Math.floor(Math.random() * 0x40000000);
  let pendingNative;
  window.orbitReceive = value => {
    const pending = pendingNative;
    if (!pending || value?._seq !== pending.seq) return;
    clearTimeout(pending.timer);
    pendingNative = undefined;
    pending.resolve(value);
  };

  function send(body, seq) {
    if (native) {
      return new Promise((resolve, reject) => {
        const pending = pendingNative = { seq, resolve };
        pending.timer = setTimeout(() => {
          if (pendingNative !== pending) return;
          pendingNative = undefined;
          reject(new Error('WebKit timeout'));
        }, 8000);
        try {
          native.postMessage(body);
        } catch (error) {
          clearTimeout(pending.timer);
          pendingNative = undefined;
          reject(error);
        }
      });
    }
    return fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Orbit': '1' },
      body
    }).then(response => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    });
  }

  return command => {
    sequence = sequence === 0x7fffffff ? 1 : sequence + 1;
    const seq = sequence;
    const body = JSON.stringify(native ? { ...command, _seq: seq } : command);
    const pending = queue.then(() => send(body, seq));
    queue = pending.catch(() => {});
    return pending;
  };
})();
