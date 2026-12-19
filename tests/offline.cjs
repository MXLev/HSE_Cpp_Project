'use strict';

// Test sw.js with an in-memory CacheStorage and the real dist directory.
// Never contact a server. A network fallback during an offline read must fail.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const scope = 'https://example.invalid/HSE_Cpp_Project/';
const root = path.join(__dirname,'../dist');
const read = file => fs.readFileSync(path.join(root,file));
const worker = read('sw.js').toString();
const old = 'orbit-static:' + scope + ':old';
const other = 'orbit-static:https://example.invalid/another/:old';

function install(fail = false) {
  const handlers = {};
  const buckets = new Map([[other,{}],[old,{}]]);
  const caches = {
    async open(name) {
      if (!buckets.has(name)) {
        const responses = new Map();
        buckets.set(name,{
          async addAll(requests) {
            for (const request of requests) {
              assert.equal(request.cache,'reload');
              assert.ok(request.url.startsWith(scope));
              const file = request.url.slice(scope.length);
              assert.equal(request.integrity,'sha256-'+createHash('sha256').update(read(file)).digest('base64'));
              if (fail && file === 'orbit-engine.wasm') throw new Error('transfer interrupted');
              responses.set(request.url,read(file));
            }
          },
          async match(url){return responses.get(url);}
        });
      }
      return buckets.get(name);
    },
    keys:async () => [...buckets.keys()],
    delete:async key => buckets.delete(key)
  };
  let claimed = false, activatedEarly = false;
  vm.runInNewContext(worker,{
    URL, Request, caches,
    fetch(){throw new Error('unexpected network fallback');},
    self:{
      registration:{scope},clients:{async claim(){claimed = true;}},
      async skipWaiting(){activatedEarly=true;},
      addEventListener(name,fn){handlers[name] = fn;}
    }
  });
  const start = name => new Promise(resolve => handlers[name]({waitUntil:resolve}));
  function get(url,method = 'GET') {
    let result;
    handlers.fetch({request:new Request(new URL(url,scope),{method}),respondWith(p){result=p;}});
    return result;
  }
  return {start,get,buckets,claimed:()=>claimed,activatedEarly:()=>activatedEarly};
}

async function test() {
  const incomplete = install(true);
  await assert.rejects(incomplete.start('install'),/transfer interrupted/);
  assert.equal(incomplete.activatedEarly(),false);
  assert.deepEqual([...incomplete.buckets.keys()],[other,old]);

  const sw = install();
  await sw.start('install');
  assert.equal(sw.activatedEarly(),true);
  assert.equal(sw.buckets.size,3);
  assert.equal(sw.claimed(),false);
  await sw.start('activate');
  assert.ok(sw.claimed() && sw.buckets.has(other) && !sw.buckets.has(old));
  assert.equal(sw.buckets.size,2);
  const index = await sw.get('./');
  assert.deepEqual(index,read('index.html'));
  const scripts = [...index.toString().matchAll(/(?:src|href)="([^"]+\?v=[0-9a-f]{16})"/g)];
  assert.ok(scripts.length >= 10);
  const version = new URL(scripts[0][1],scope).search;
  for (const [,file] of scripts) assert.deepEqual(await sw.get(file),read(file.split('?')[0]));
  for (const file of ['orbit-worker.js','storage.js','orbit-engine.js','orbit-engine.wasm']) {
    assert.deepEqual(await sw.get(file+version),read(file));
  }
  for (const dir of ['img','fonts']) {
    for (const file of fs.readdirSync(path.join(root,dir))) {
      if (file.endsWith('-LICENSE')) continue;
      assert.deepEqual(await sw.get(dir+'/'+file),read(dir+'/'+file));
    }
  }
  assert.equal(sw.get('../index.html'),undefined);
  assert.equal(sw.get('../style.css'),undefined);
  assert.equal(sw.get('https://other.invalid/HSE_Cpp_Project/index.html'),undefined);
  assert.equal(sw.get('unknown.json'),undefined);
  assert.equal(sw.get('index.html','POST'),undefined);
  console.log('OK scoped offline cache, failed update, assets, versioned requests, other sites untouched');
}
test().catch(error => {console.error(error);process.exitCode=1;});
