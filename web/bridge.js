'use strict';

// This file replaces the native bridge only in the static build.
window.orbitBrowser = true;
window.orbitRequest = (() => {
  const script = new URL(document.currentScript.src);
  const url = new URL('orbit-worker.js' + script.search, script);
  let worker, pending, sequence = 0;
  let queue = Promise.resolve();
  let failed = false;

  function fail(reason) {
    worker?.terminate();
    worker = null;
    failed = true;
    if (!pending) return;
    clearTimeout(pending.timer);
    const message = reason === 'conflict'
      ? 'Сохранение обновилось в другой вкладке. Перезагрузите игру, чтобы продолжить с последней копии.'
      : 'Не удалось запустить игровой движок. Проверьте соединение и поддержку WebAssembly в браузере.';
    pending.reject(new Error(message));
    pending = null;
  }

  function send(body) {
    return new Promise((resolve,reject) => {
      const id = ++sequence;
      pending = { id, resolve, reject, timer:setTimeout(()=>fail('timeout'), 45000) };
      try {
        if (!worker) {
          worker = new Worker(url, {name:'Orbit C++'});
          worker.onmessage = ({data}) => {
            if (!pending || data.id !== pending.id) return;
            if (data.failure) return fail(data.failure);
            clearTimeout(pending.timer);
            pending.resolve(data.reply);
            pending = null;
          };
          worker.onerror = worker.onmessageerror = () => fail('worker');
        }
        worker.postMessage({ id, body });
      } catch {
        fail('worker');
      }
    });
  }

  return command => {
    const body = JSON.stringify(command);
    const result = queue.then(() => {
      if (failed) throw new Error('Обновите страницу для загрузки последней копии.');
      return send(body);
    });
    queue = result.catch(() => {});
    return result;
  };
})();

// Cache only the public Pages build, scoped to this game's directory. A
// private hosted copy must never intercept sign-in or sign-out requests.
if ('serviceWorker' in navigator && location.hostname.endsWith('.github.io')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'})
      .catch(() => { /* Online play and IndexedDB remain available. */ });
  });
}
