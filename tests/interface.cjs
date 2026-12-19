'use strict';
// In-memory component test for Vue. No HTTP, browser, or external resources.
const {JSDOM, VirtualConsole} = require('jsdom');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict');
const {IDBFactory}=require('fake-indexeddb');
const appPath=path.resolve(__dirname,'../dist');
const read=f=>fs.readFileSync(path.join(appPath,f));
const text=f=>read(f).toString('utf8');
const errors=[];
async function until(f,label){
  for(let i=0;i<180;i++){
    if(errors.length) throw new Error(errors[0]);
    if(f())return;
    await new Promise(resolve=>setTimeout(resolve,16));
  }
  throw new Error(label);
}
async function mount(width,height,db,base){
  const logs = new VirtualConsole();
  logs.on('jsdomError',e=>errors.push(String(e)));
  logs.on('error',(...e)=>errors.push(e.join(' ')));
  logs.on('warn',(...e)=>errors.push(e.join(' ')));
  const dom=new JSDOM(text('index.html'),{url:base,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:logs});
  const w=dom.window,d=w.document;
  const $=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
  const click=(s,n=0)=>{let b=all(s)[n];assert.ok(b,s);assert.equal(b.disabled,false,s);b.click()};
  const v=dom.getInternalVMContext();
  w.innerWidth=width;w.innerHeight=height;
  w.matchMedia=query=>({matches:query.includes('dark'),addEventListener(){}});
  w.ResizeObserver=class {observe(){} disconnect(){}};
  w.HTMLElement.prototype.scrollIntoView=w.HTMLElement.prototype.scrollTo=()=>{};
  // Provide dimensions only to the route generator. This test has no layout engine.
  for(const [key,val] of Object.entries({clientWidth:width,clientHeight:height-100,offsetWidth:width<800?width:width-768,offsetLeft:width<800?0:340})){
    Object.defineProperty(w.HTMLElement.prototype,key,{get(){return val}});
  }
  let now=1000;
  let cacheScope=null;
  w.navigator.serviceWorker={register:async(file,opts)=>{cacheScope=[file,opts.scope]}};
  w.Worker=class {
    constructor(url){
      const worker=this,location=new URL(url.href);
      assert.equal(location.pathname,new URL('orbit-worker.js',base).pathname);
      assert.match(location.search,/^\?v=[0-9a-f]{16}$/);
      const file=src=>{
        const u=new URL(src);assert.equal(u.origin,location.origin);assert.equal(u.search,location.search);
        assert.ok(u.href.startsWith(base));return u.pathname.slice(new URL(base).pathname.length);
      };
      this.host={location,indexedDB:db,URL,performance:{now:()=>now},console,setTimeout,clearTimeout,TextEncoder,TextDecoder,
        importScripts(...urls){for(const src of urls)vm.runInContext(text(file(src)),ctx,{filename:file(src)})},
        fetch:async src=>new Response(read(file(src)),{headers:{'Content-Type':'application/wasm'}}),
        postMessage(data){worker.onmessage({data:structuredClone(data)})}
      };
      const ctx=vm.createContext(this.host);
      vm.runInContext('self = globalThis;',ctx);
      vm.runInContext(text(file(location.href)),ctx,{filename:'orbit-worker.js'});
    }
    postMessage(data){this.host.onmessage({data:structuredClone(data)})}
    terminate(){}
  };
  for(const script of all('script[src]')){
    const filename=new URL(script.src).pathname.slice(new URL(base).pathname.length);
    Object.defineProperty(d,'currentScript',{value:script,configurable:true});
    vm.runInContext(text(filename),v,{filename});
  }
  const store=vm.runInContext('s',v);
  await until(()=>$('button.order-card'),'dispatcher must render');
  assert.equal(!!cacheScope,base.includes('github.io'));
  if(cacheScope)assert.deepEqual(cacheScope,['./sw.js','./']);
  assert.ok(store.packet.persistent);
  return {w,d,$,all,click,store,advance:async delta=>{now+=delta;assert.ok(await store.send('tick'));await w.Vue.nextTick();},unmount(){w.close()}};
}
async function test(mobile){
  const db=new IDBFactory(),base=mobile?'https://private.example.invalid/':'https://mxlev.github.io/HSE_Cpp_Project/';
  const args=mobile?[390,844,db,base]:[1440,900,db,base];
  let tab=await mount(...args);
  const {w,d,$,all,click,store,advance}=tab;
  assert.equal(store.handheld,mobile);
  assert.equal(all('.order-card').length,4);
  assert.match($('.order-card').textContent,/Макс/);
  assert.equal($('.order-card .wait').textContent,'01:24');
  click('.time-controls button.speed',2);
  await until(()=>store.speed===4,'4x speed');
  assert.equal($('.order-card .wait').textContent,'00:21');
  click('.order-card');
  await until(()=>$('.dispatch-btn'),'dispatch button');
  if(mobile)assert.equal($('.inspector-head .wait').textContent,'00:21');
  click('.dispatch-btn');
  await until(()=>store.playing,'start');
  for(let i=0;i<18 && !store.attention;i++)await advance(250);
  await until(()=>$('.choices-radio button'),'passenger question');
  if(mobile){
    click('.radio-clock');
    await until(()=>store.playing,'resume mobile radio');
    click('.radio-clock');
    await until(()=>!store.playing,'pause mobile radio');
  }
  const lesson=all('.choices-radio button').find(b=>/лекцию/i.test(b.textContent));assert.ok(lesson);lesson.click();
  await until(()=>$('.answer-box button'),'first answer');
  click('.answer-box button');
  await until(()=>store.drawer==='','close radio after answer');
  if(!store.playing)await store.togglePlay();
  for(let i=0;i<25 && !store.attention;i++)await advance(250);
  await until(()=>store.attention&&$('.choices-radio button'),'second question');
  click('.choices-radio button');
  await until(()=>$('.answer-box button'),'second answer');
  click('.answer-box button');
  for(let i=0;i<50 && !store.game.report.rides;i++)await advance(250);
  await store.send('pause');
  assert.equal(store.game.report.rides,1);
  assert.equal(store.game.report.answered,2);
  assert.ok(store.game.xp>0);
  const before=store.game.cash,theme=d.documentElement.dataset.theme;
  click('.theme-button');await until(()=>d.documentElement.dataset.theme!==theme,'theme');
  const afterTheme=d.documentElement.dataset.theme;
  click('[data-view="fleet"]');await until(()=>$('.fleet-toolbar'),'fleet');
  click('[data-view="stats"]');await until(()=>$('.stats .totals'),'stats');
  click('[data-view="dispatch"]');await until(()=>$('.order-card'),'dispatch');
  click('.gear');await until(()=>$('[data-action="save"]'),'settings');
  click('[data-action="save"]');await until(()=>store.packet.manual,'manual save');
  tab.unmount();
  const next=await mount(...args);
  assert.equal(next.store.game.cash,before);
  assert.equal(next.store.game.report.answered,2);
  assert.equal(next.store.game.report.rides,1);
  assert.equal(next.d.documentElement.dataset.theme,afterTheme);
  assert.equal(next.store.playing,false);
  assert.ok(next.store.packet.manual);
  next.click('.order-card');await until(()=>next.$('.dispatch-btn'),'second order');
  const expires=next.store.order.expires;
  await next.store.togglePlay();
  for(let i=0;i<140 && next.store.game.tick<expires;i++)await next.advance(250);
  assert.equal(next.store.inspect,false,'expired order should not be replaced under pointer');
  assert.equal(next.$('.dispatch-btn'),null);
  await next.store.send('pause');
  next.unmount();
  console.log('PASS',mobile?'mobile':'desktop','Vue + worker + Wasm, timer, 2 responses, ride, fleet, analytics, preferences, save and restore, expiry');
}
(async()=>{
  for(const mobile of [false,true]) await test(mobile);
  assert.deepEqual(errors,[]);
})().catch(err=>{console.error(err,errors.slice(0,4));process.exitCode=1;});
