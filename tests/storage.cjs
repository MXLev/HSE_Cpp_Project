'use strict';

// Standalone Node test. Install fake-indexeddb@6 outside the source tree,
// then run NODE_PATH=/path/to/node_modules node tests/storage.cjs.
// Pass build-wasm/orbit-engine.js to use real MEMFS and test the C++ session.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {IDBFactory, IDBObjectStore, IDBDatabase} = require('fake-indexeddb');
const script = fs.readFileSync(path.join(__dirname, '../web/storage.js'), 'utf8');
const moduleFactory = process.argv[2] && require(path.resolve(process.argv[2]));
const reply = () => ({ok:true, persistent:true, warning:''});
const names = ['game.json', 'game.json.manual', 'game.json.v2', 'game.json.manual.v2']
  .flatMap(file => [file, file + '.bak']);
const save = name => '/saves/' + name;

// The production MEMFS assigns a fresh inode to each temp file.
function memory() {
  let ino = 0;
  const files = new Map();
  return {
    mkdir(dir) { assert.equal(dir, '/saves'); },
    readdir(dir) { return dir === '/' ? [] : [...files.keys()].map(file => path.basename(file)); },
    stat(file) { return files.get(file); },
    readFile(file) { return files.get(file).data.slice(); },
    writeFile(file, data) { files.set(file, {ino:++ino, size:data.length, data:data.slice()}); },
    rename(old, file) { files.set(file, files.get(old)); files.delete(old); }
  };
}

async function tab(indexedDB) {
  const api = vm.runInNewContext(script + '\nOrbitStorage', {indexedDB, setTimeout, clearTimeout});
  const module = moduleFactory && await moduleFactory();
  const mem = module ? module.FS : memory();
  const storage = await api.open(mem);
  const request = module?._orbit_request && module.cwrap('orbit_request', 'string', ['string']);
  return {
    command: request && (command => storage.flush(JSON.parse(request(JSON.stringify(command))))),
    write(name, value) {
      mem.writeFile(save('pending.tmp'), Uint8Array.of(0xff, 0, value));
      mem.rename(save('pending.tmp'), save(name));
    },
    read(name) { return Array.from(mem.readFile(save(name))); },
    flush(packet = reply()) { return storage.flush(packet); }
  };
}

async function slots() {
  const db = new IDBFactory();
  const a = await tab(db);
  names.forEach((name, i) => a.write(name, i));
  a.write('game.json.tmp-345', 12);
  assert.deepEqual(await a.flush(), reply());
  const b = await tab(db);
  names.forEach((name, i) => assert.deepEqual(b.read(name), [255, 0, i]));
  assert.throws(() => b.read('game.json.tmp-345'));
  const transaction = IDBDatabase.prototype.transaction;
  let count = 0;
  IDBDatabase.prototype.transaction = function (...args) {
    ++count;
    return transaction.apply(this, args);
  };
  try {
    for (let i = 0; i < 20; ++i) await b.flush();
    assert.equal(count, 0, 'unchanged ticks do not access IndexedDB');
    b.write(names[0], 123);
    b.write(names[1], 0);
    await b.flush();
    assert.equal(count, 1, 'one atomic transaction per save');
  } finally {
    IDBDatabase.prototype.transaction = transaction;
  }
  const c = await tab(db);
  assert.deepEqual(c.read(names[0]), [255, 0, 123]);
  assert.deepEqual(c.read(names[1]), [255, 0, 0]);
}

async function concurrent() {
  const db = new IDBFactory();
  const tabs = await Promise.all([tab(db), tab(db)]);
  tabs.forEach((t, i) => names.forEach(name => t.write(name, i)));
  const results = await Promise.allSettled(tabs.map(t => t.flush()));
  const loser = results.findIndex(r => r.status === 'rejected');
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results[loser].reason.code, 'conflict');
  await assert.rejects(tabs[loser].flush(), {code:'conflict'});
  const restored = await tab(db);
  names.forEach(name => assert.deepEqual(restored.read(name), [255, 0, 1 - loser]));
}

async function rollback() {
  const db = new IDBFactory();
  const a = await tab(db);
  a.write('game.json', 4);
  a.write('game.json.manual', 5);
  await a.flush();
  a.write('game.json', 6);
  a.write('game.json.manual', 7);
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (data, key) {
    if (key === 'game.json.manual') throw new Error('QuotaExceededError');
    return put.call(this, data, key);
  };
  try {
    const packet = await a.flush();
    assert.equal(packet.ok, false);
    assert.equal(packet.persistent, false);
    assert.ok(packet.error && packet.warning);
  } finally {
    IDBObjectStore.prototype.put = put;
  }
  assert.equal((await a.flush()).persistent, false);
  const before = await tab(db);
  assert.deepEqual(before.read('game.json'), [255, 0, 4]);
  assert.deepEqual(before.read('game.json.manual'), [255, 0, 5]);
  a.write('game.json', 8);
  assert.deepEqual(await a.flush(), reply());
  const after = await tab(db);
  assert.deepEqual(after.read('game.json'), [255, 0, 8]);
  assert.deepEqual(after.read('game.json.manual'), [255, 0, 7]);
}

async function temporary() {
  const a = await tab(undefined);
  const packet = await a.flush({...reply(), warning:'C++'});
  assert.equal(packet.ok, true);
  assert.equal(packet.persistent, false);
  assert.match(packet.warning, /C\+\+.*вкладке/);
  a.write('game.json.manual.v2', 77);
  assert.equal((await a.flush()).ok, false);
  assert.deepEqual(a.read('game.json.manual.v2'), [255, 0, 77]);
  assert.equal((await a.flush()).ok, true);
}

async function damaged() {
  const db = new IDBFactory();
  const a = await tab(db);
  a.write('game.json', 8);
  a.write('game.json.bak', 7);
  await a.flush();
  await new Promise((resolve, reject) => {
    const request = db.open('Orbit.HSE_Cpp_Project', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const tx = request.result.transaction('files', 'readwrite');
      tx.oncomplete = () => { request.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
      tx.objectStore('files').put(null, 'game.json');
      tx.objectStore('files').delete('revision');
    };
  });
  const b = await tab(db);
  assert.deepEqual(b.read('game.json.bak'), [255, 0, 7]);
  b.write('game.json.bak', 9);
  assert.equal((await b.flush()).persistent, false);
  assert.deepEqual((await tab(db)).read('game.json.bak'), [255, 0, 7]);
}

async function engine() {
  const db = new IDBFactory();
  const a = await tab(db);
  const initial = await a.command({op:'init'});
  assert.ok(initial.ok && initial.persistent);
  assert.ok((await a.command({op:'save'})).ok);
  assert.ok((await a.command({op:'assign', order:1048, car:1})).ok);
  const assigned = await a.command({op:'pause'});
  const b = await tab(db);
  const resumed = await b.command({op:'init'});
  assert.ok(resumed.persistent && !resumed.playing);
  assert.deepEqual(resumed.game, assigned.game);
  assert.deepEqual((await b.command({op:'load'})).game, initial.game);
  b.write('game.json', 0); // Keep the real .bak produced by Session.
  await b.flush();
  const c = await tab(db);
  const repaired = await c.command({op:'init'});
  assert.match(repaired.warning, /резервной/);
  assert.deepEqual(repaired.game, assigned.game);
}

(async () => {
  const tests = [slots, concurrent, rollback, temporary, damaged];
  if (moduleFactory && (await moduleFactory())._orbit_request) tests.push(engine);
  for (const test of tests) {
    await test();
    console.log('OK', test.name);
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
