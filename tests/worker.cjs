'use strict';

// Exercise the exact packaged classic worker and WebAssembly module, including
// the relative URL resolution required on GitHub Pages. No network or sleeps.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const db = new (require('fake-indexeddb').IDBFactory)();
const root = path.resolve(__dirname, '../dist');
const read = file => fs.readFileSync(path.join(root, file));
const text = file => read(file).toString('utf8');
const base = new URL('https://example.invalid/HSE_Cpp_Project/');
const version = text('index.html').match(/src="bridge.js(\?v=[0-9a-f]{16})"/)[1];
const ticket = file => new URL(file + version, base).href;
const scripts = new Map(['orbit-engine.js','storage.js'].map(file => [ticket(file),text(file)]));
const wasm = read('orbit-engine.wasm');

function tab(indexedDB = db) {
  const messages = new Map();
  let time = 10000, seq = 0;
  const host = {
    indexedDB, location:new URL(ticket('orbit-worker.js')), URL,
    performance:{now: () => time}, TextDecoder, TextEncoder, console, clearTimeout, setTimeout,
    fetch: async source => {
      assert.equal(source,ticket('orbit-engine.wasm'));
      return new Response(wasm,{headers:{'Content-Type':'application/wasm'}});
    },
    importScripts(...urls) {
      for (const url of urls) {
        assert.ok(scripts.has(url),url);
        vm.runInContext(scripts.get(url),context,{filename:new URL(url).pathname});
      }
    },
    postMessage(data) {
      assert.ok(messages.has(data.id));
      messages.get(data.id)(structuredClone(data));
      messages.delete(data.id);
    }
  };
  const context = vm.createContext(host);
  vm.runInContext('self = globalThis;',context);
  vm.runInContext(text('orbit-worker.js'),context,{filename:'orbit-worker.js'});
  return (op, args = {}, elapsed = 0) => new Promise((resolve,reject) => {
    time += elapsed;
    const id = ++seq;
    const timeout = setTimeout(() => reject(new Error('Worker timeout: '+op)),5000);
    messages.set(id,packet => {clearTimeout(timeout); resolve(packet.failure || packet.reply);});
    host.onmessage({data:{id, body:JSON.stringify({op,...args})}});
  });
}

async function test() {
  const a = tab(), b = tab();
  const [first, second] = await Promise.all([a('init'),b('init')]);
  assert.ok(first.ok && second.ok && first.persistent && second.persistent);
  const [save, assign, pause] = await Promise.all([
    a('save'), a('assign',{order:1048,car:1}), a('pause')
  ]);
  assert.ok(save.ok && assign.ok && pause.ok && pause.persistent);
  assert.equal(await b('save'),'conflict');
  const c = tab();
  const resumed = await c('init');
  assert.deepEqual(resumed.game,pause.game);
  const loaded = await c('load');
  assert.deepEqual(loaded.game,first.game);
  assert.equal(await a('save'),'conflict');

  await c('speed',{speed:4});
  let state = await c('assign',{order:1048,car:1});
  assert.ok(state.playing);
  for (let i = 0; i < 80 && !state.game.report.rides; ++i) {
    if (state.awaitingReply) {
      state = await c('reply',{order:1048,choice:0});
      assert.ok(state.ok);
    }
    state = await c('tick',{},250);
  }
  assert.equal(state.game.report.rides,1);
  assert.ok(state.game.report.answered >= 1);
  assert.ok(state.game.xp > first.game.xp && state.game.cash > first.game.cash);
  const end = await c('pause');
  assert.deepEqual((await tab()('init')).game,end.game);

  const d = tab(null);
  const temp = await d('init');
  assert.ok(temp.ok && !temp.persistent && temp.warning);
  const tmpSave = await d('save');
  assert.ok(!tmpSave.ok && tmpSave.manual && tmpSave.error);
  assert.ok((await d('load')).ok);
  console.log('OK packaged worker, WebAssembly ride, replies, save, restore, conflict and memory fallback');
}
test().catch(error => {console.error(error); process.exitCode = 1;});
