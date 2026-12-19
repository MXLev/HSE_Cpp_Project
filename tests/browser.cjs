'use strict';

// Standalone, opt-in Playwright regression test. Every run starts an isolated
// profile. No user's cookies, IndexedDB or service workers are touched.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const {once} = require('node:events');

const live = process.argv.includes('--live');
const prefix = '/HSE_Cpp_Project/';
const root = path.resolve(process.env.ORBIT_DIST || path.join(__dirname,'../dist'));
const output = process.env.ORBIT_CAPTURES;
const timeouts = {timeout:20000};
const ext = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript',
  '.wasm':'application/wasm','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml',
  '.png':'image/png','.webmanifest':'application/manifest+json'};
async function fixture(initial=root) {
  if(live)return {url:'https://mxlev.github.io'+prefix};
  let directory=path.resolve(initial);
  // Serve only the packaged app, on an ephemeral loopback port, for the test.
  const server = http.createServer((req,res)=>{
    const target = new URL(req.url,'http://localhost').pathname;
    const file = target.slice(prefix.length) || 'index.html';
    const mime = ext[path.extname(file)];
    const asset = path.resolve(directory,file);
    if(!target.startsWith(prefix) || !asset.startsWith(directory+path.sep) || !mime ||
       !fs.existsSync(asset) || !fs.statSync(asset).isFile()){
      res.writeHead(404);res.end();return;
    }
    res.writeHead(200,{'Content-Type':mime});
    fs.createReadStream(asset).pipe(res);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {server,url:'http://127.0.0.1:'+server.address().port+prefix,
    publish(folder){directory=path.resolve(folder)}};
}

async function test(browser,url,width,height,ride,rotate) {
  const mobile = Math.min(width,height)<550;
  const context = await browser.newContext({viewport:{width,height},locale:'ru-RU',
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1});
  const page = await context.newPage();
  const problems=[];
  const nav = view => '[data-view="'+view+'"]';
  const label=width+'x'+height;
  const tap = async selector=>{
    const button=page.locator(selector).first();
    if(mobile)await button.tap();
    else await button.click();
  };
  const capture = async name=>{
    if(!output)return;
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(output,label+'-'+name+'.png'),animations:'disabled',scale:'css'});
  };
  const wait = selector=>page.locator(selector).first().waitFor({state:'visible',...timeouts});
  const swipeList = async (selector='.queue-list') => {
    // Send a real finger gesture through Chromium's input system. No DOM
    // scroll offsets are changed by the test.
    const list=page.locator(selector);
    const rect=await list.boundingBox();
    if(!await list.evaluate(el=>el.scrollHeight>el.clientHeight+30))return;
    const client=await context.newCDPSession(page);
    const finger=(type,fraction)=>client.send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x:rect.x+rect.width*.5,y:rect.y+rect.height*fraction}]
    });
    try{
      await finger('touchStart',.86);
      for(let i=1;i<=8;i++)await finger('touchMove',.86-.62*(1-(1-i/8)**2));
      // Lift a stationary finger. A tap during a kinetic fling is consumed
      // by the browser to stop the scroll before it can activate a button.
      await list.evaluate(()=>new Promise(resolve=>{
        const start=performance.now();
        const hold=now=>now-start>=100?resolve():requestAnimationFrame(hold);
        requestAnimationFrame(hold);
      }));
      await finger('touchEnd');
      await page.waitForFunction(sel=>document.querySelector(sel).scrollTop>5,selector,timeouts);
      await list.evaluate(el=>new Promise(resolve=>{
        let last=el.scrollTop,stable=0;
        const frame=()=>{
          stable=el.scrollTop===last?stable+1:0;last=el.scrollTop;
          if(stable>=4)resolve();else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }));
    }finally{await client.detach()}
  };
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>problems.push(e.message));
  page.on('response',r=>{if(r.status()>=400)problems.push(r.status()+' '+r.url())});
  page.on('console',m=>{if(m.type()==='error')problems.push(m.text())});
  try{
    const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
    assert.equal(response.status(),200);
    await wait('.city-map.loaded');
    await wait('.lesson-welcome[role=dialog]');
    const welcome=page.locator('.lesson-welcome');
    assert.ok(await welcome.evaluate(el=>el.clientHeight>=el.scrollHeight-1&&el.clientWidth>=el.scrollWidth-1),'startup clipped');
    assert.ok(await page.locator('.topbar').evaluate(el=>el.inert),'no background controls');
    assert.equal(await page.locator('[data-welcome-remember]').isChecked(),false);
    assert.equal(await page.evaluate(()=>document.activeElement?.hasAttribute('data-lesson-start')),true);
    const version=await page.locator('script[src^="bridge.js"]').getAttribute('src');
    assert.match(version,/bridge\.js\?v=[0-9a-f]{16}$/);
    if(process.env.ORBIT_VERSION)assert.equal(version,'bridge.js?v='+process.env.ORBIT_VERSION);
    assert.equal(await page.locator('.order-card').count(),4);
    if(ride && !live){
      // Pages registers this worker on its own. Exercise the exact same
      // file on our loopback origin without enabling it on private sites.
      await page.evaluate(async()=>{
        const reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
        return reg.scope;
      });
    }
    const balance=page.locator('.hud.money');
    const cash=await balance.textContent();
    await capture('welcome');
    await tap('.lesson-welcome [data-lesson-start]');
    const widthHeight=()=>page.viewportSize();
    const step = async (id,control) => {
      await wait('[data-lesson="'+id+'"] .lesson-coach.ready');
      const el=page.locator(control);
      const geometry=async()=>{
        const [box,hint] = await Promise.all([el.boundingBox(),page.locator('.coach-card').boundingBox()]);
        const v=widthHeight();
        for(const area of [box,hint]){
          assert.ok(area && area.x>=-1 && area.y>=-1 && area.x+area.width<=v.width+1 &&
            area.y+area.height<=v.height+1, id+' beyond screen '+JSON.stringify({area,v}));
        }
        assert.ok(box.x+box.width<=hint.x || box.x>=hint.x+hint.width ||
          box.y+box.height<=hint.y || box.y>=hint.y+hint.height,id+' obscured');
        assert.ok(await el.evaluate(e=>{
          const r=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }),id+' hit target');
      };
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await geometry();
      if(rotate){
        const {height,width}=widthHeight();
        await page.setViewportSize({width:height,height:width});
        await page.waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h,[height,width]);
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
        await geometry();
      }
      await capture(id);
      await tap(control);
    };
    await step('order','.order-card[data-order="1048"]');
    await step('car','.choice-card[data-car="1"]');
    await step('dispatch','.dispatch-btn');
    await step('speed','.time-controls [data-speed="4"]');
    await wait('[data-lesson="reply"] .choices-radio');
    if(widthHeight().width>widthHeight().height && mobile){
      for(const selector of ['.passenger-msg','.driver-msg','[data-answer="2"]']){
        const r=await page.locator(selector).boundingBox();
        assert.ok(r.y>=0 && r.y+r.height<=widthHeight().height+1,'landscape '+selector+' clipped');
      }
    }
    await capture('question');
    await tap('[data-answer="1"]');
    await wait('[data-lesson-finish]');
    const finish=await page.locator('[data-lesson-finish]').boundingBox();
    assert.ok(finish.y>=0 && finish.y+finish.height<=widthHeight().height+1,'lesson return clipped');
    await capture('done');
    await tap('[data-lesson-finish]');
    await wait('#app:not([data-lesson]) .city-map.loaded');
    assert.equal(await balance.textContent(),cash);
    assert.equal(await page.locator('.order-card').count(),4);
    await page.reload();
    await wait('.city-map.loaded');
    assert.equal(await welcome.count(),0);
    await capture('ready');
    if(mobile)await swipeList();
    await tap('.queue-head [data-lesson-start]');
    await wait('.coach-card');
    await tap('[data-lesson-exit]');
    await wait('#app:not([data-lesson]) .city-map.loaded');
    await tap('.gear');
    await tap('.settings-scroll [data-lesson-start]');
    await wait('.coach-card');
    await tap('[data-lesson-exit]');
    await wait('#app:not([data-lesson]) .city-map.loaded');
    await tap('.theme-button');
    await wait('html[data-theme="light"] .city-map.loaded');
    await capture('light');
    await tap(nav('fleet'));
    await wait('.garage-grid');
    await capture('fleet');
    await tap(nav('stats'));
    await wait('.stats .totals');
    await capture('stats');
    await tap(nav('dispatch'));
    await wait('.order-card');
    if(ride){
      await tap('.order-card[data-order="1048"]');
      await tap('.time-controls [data-speed="4"]');
      await tap('.dispatch-btn');
      await wait('.choices-radio');
      if(rotate){
        await swipeList('.radio-log');
        await page.setViewportSize({width:height,height:width});
        await wait('.landscape .choices-radio');
        await page.waitForFunction(()=>document.querySelector('.radio-log').scrollTop===0,null,timeouts);
        const answer=await page.locator('[data-answer="2"]').boundingBox();
        assert.ok(answer.y>=0&&answer.y+answer.height<=width+1,'real answer clipped after rotation');
        await capture('rotated-chat');
        await page.setViewportSize({width,height});
        await wait('#app:not(.landscape) .choices-radio');
      }
      await tap('[data-answer="1"]');
      await wait('.answer-box');
      if(!mobile){
        await page.waitForFunction(()=>s.attention>0 && !s.playing,null,timeouts);
        assert.match(await page.locator('.answer-box button').textContent(),/Следующий запрос/);
      }
      await tap('.answer-box button');
      await wait('.choices-radio');
      await tap('[data-answer="0"]');
      await wait('.answer-box');
      await tap('.answer-box button');
      await page.waitForFunction(()=>s.game.report.rides===1,null,timeouts);
      await tap('.time-controls .play');
      await wait('.play[aria-label="Запустить время"]');
      const earned = await balance.textContent();
      assert.notEqual(cash,earned);
      await tap('.order-tab:last-child');
      await wait('.order-card[data-order="1048"] .delivered');
      await capture('history');
      await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:30000});
      await context.setOffline(true);
      await page.reload();
      await wait('.city-map.loaded');
      assert.equal(await balance.textContent(),earned);
      await tap('.order-tab:last-child');
      await wait('.order-card[data-order="1048"] .delivered');
      await page.goto(url+'#tutorial');
      await wait('[data-lesson="order"] .lesson-coach.ready');
      await tap('[data-lesson-exit]');
      await wait('#app:not([data-lesson]) .city-map.loaded');
      assert.equal(page.url(),url);
      assert.equal(await balance.textContent(),earned);
      await wait('.order-card[data-order="1048"] .delivered');
    }
    assert.deepEqual(problems,[]);
    console.log('PASS',label,mobile?'touch':'mouse',version,rotate?'rotation':'',ride?'ride + offline saved history':'');
  }catch(e){
    await capture('failed').catch(()=>{});
    console.error(label,problems.slice(0,4));
    throw e;
  }finally{await context.close()}
}

module.exports={fixture};
if(require.main===module)(async()=>{
  const {server,url}=await fixture();
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
    if(output)fs.mkdirSync(output,{recursive:true});
    const sizes=process.env.ORBIT_SIZES?.split(',') || ['390x844','320x568','568x320','844x390','1440x900'];
    const failures=[];
    for(const id of sizes){
      const [width,height]=id.split('x').map(Number);
      const full=!process.argv.includes('--quick');
      try{await test(browser,url,width,height,full&&(id==='390x844'||width>=1100),full&&id==='390x844')}
      catch(e){failures.push(id);console.error(String(e).slice(0,560))}
    }
    assert.deepEqual(failures,[]);
  }finally{
    await browser?.close();
    server?.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
