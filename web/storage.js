'use strict';

// Classic worker. Session owns the save format and rotates .bak files in MEMFS.
// IndexedDB mirrors those exact bytes, without parsing or re-encoding JSON.
const OrbitStorage = (() => {
  const database = 'Orbit.HSE_Cpp_Project';
  const directory = '/saves';
  const slots = ['game.json', 'game.json.manual', 'game.json.v2', 'game.json.manual.v2'];
  const names = slots.flatMap(name => [name, name + '.bak']);
  const path = name => directory + '/' + name;
  const conflict = () => Object.assign(
    new Error('В другой вкладке изменилось сохранение. Обновите страницу.'),
    {code: 'conflict'}
  );

  function connect() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      let abandoned = false;
      function unavailable() {
        abandoned = true;
        clearTimeout(timer);
        reject(new Error('IndexedDB недоступна'));
      }
      // A blocked upgrade or a stalled browser database must not block launch.
      const timer = setTimeout(unavailable, 5000);
      request.onblocked = request.onerror = unavailable;
      request.onupgradeneeded = () => request.result.createObjectStore('files');
      request.onsuccess = () => {
        clearTimeout(timer);
        if (abandoned) request.result.close();
        else resolve(request.result);
      };
    });
  }

  function restore(db, fs) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', 'readonly');
      const store = tx.objectStore('files');
      const revision = store.get('revision');
      const files = names.map(name => store.get(name));
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        try {
          const version = revision.result === undefined ? 0 : revision.result;
          let damaged = !Number.isSafeInteger(version) || version < 0 ||
            version === Number.MAX_SAFE_INTEGER ||
            (!version && files.some(file => file.result !== undefined));
          files.forEach(({result}, i) => {
            if (result === undefined) return;
            if (!ArrayBuffer.isView(result) || result.BYTES_PER_ELEMENT !== 1 ||
                result.byteLength > 2 * 1024 * 1024) {
              damaged = true;
              return;
            }
            fs.writeFile(path(names[i]), result);
          });
          // Restore valid backups but never write over an unknown container.
          if (damaged) throw new Error('Повреждены данные IndexedDB');
          resolve(version);
        } catch (error) {
          reject(error);
        }
      };
    });
  }

  function commit(db, version, changes) {
    return new Promise((resolve, reject) => {
      // The revision check and every file replacement share one transaction.
      // No awaits inside onsuccess: Safari may auto-commit an idle transaction.
      const tx = db.transaction('files', 'readwrite');
      const store = tx.objectStore('files');
      const check = store.get('revision');
      let failure;
      tx.onabort = () => reject(failure || tx.error);
      tx.oncomplete = () => resolve(version + 1);
      check.onsuccess = () => {
        try {
          const actual = check.result === undefined ? 0 : check.result;
          if (actual !== version) throw conflict();
          if (!Number.isSafeInteger(version + 1)) throw new Error('Исчерпаны номера ревизий');
          for (const [name, data] of changes) {
            if (data === undefined) store.delete(name);
            else store.put(data, name);
          }
          store.put(version + 1, 'revision');
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
    });
  }

  function inspect(fs) {
    const files = new Map();
    for (const name of fs.readdir(directory)) {
      if (!names.includes(name)) continue;
      // SaveFile::write replaces a temp file via rename, changing the inode
      // even when a new save has the same size and millisecond timestamp.
      const {ino, size} = fs.stat(path(name));
      files.set(name, ino + '/' + size);
    }
    return files;
  }

  async function open(fs) {
    if (!fs.readdir('/').includes('saves')) fs.mkdir(directory);
    let db, version, stale;
    try {
      db = await connect();
      db.onversionchange = event => {
        event.target.close();
        stale = conflict();
      };
      version = await restore(db, fs);
    } catch {
      db?.close();
      db = null;
    }

    let available = Boolean(db);
    let observed = inspect(fs);
    let synced = observed;

    // The worker serializes core requests and awaits each flush before replying.
    async function flush(reply) {
      if (stale) throw stale;
      const current = inspect(fs);
      const changed = names.filter(name => observed.get(name) !== current.get(name));
      observed = current;
      if (db && changed.length) {
        try {
          // A quota failure may be temporary. Retry all unsynced files on the
          // next C++ save, leaving intervening ticks free of database traffic.
          const changes = names
            .filter(name => synced.get(name) !== current.get(name))
            .map(name => [name, current.has(name) ? fs.readFile(path(name)) : undefined]);
          if (changes.length) version = await commit(db, version, changes);
          synced = current;
          available = true;
        } catch (error) {
          if (error?.code === 'conflict') {
            db.close();
            stale = error;
            throw error;
          }
          available = false;
        }
      }
      if (!available) {
        reply.persistent = false;
        const warning = 'Хранилище браузера недоступно. Прогресс в этой вкладке сохранится только до перезагрузки.';
        reply.warning = [reply.warning, warning].filter(Boolean).join(' ');
        if (reply.ok && changed.some(name => name.includes('.manual') && !name.endsWith('.bak'))) {
          reply.ok = false;
          reply.error = 'Ручная копия доступна только до перезагрузки страницы.';
        }
      }
      return reply;
    }
    return {flush};
  }

  return {open};
})();
