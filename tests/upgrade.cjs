'use strict';

// node tests/upgrade.cjs <previous gh-pages folder> [new build directory]
// Uses only a temporary origin and a clean, isolated browser profile.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {fixture}=require('./browser.cjs');
const version=dir=>fs.readFileSync(path.join(dir,'index.html'),'utf8').match(/bridge\.js\?v=([a-f0-9]+)/)[1];

async function test(){
  const previous=process.argv[2];
  if(!previous||process.argv.includes('--live'))throw Error('Provide a previous build directory for the local test.');
  const current=process.argv[3] || path.join(__dirname,'../dist');
  const from=version(previous),to=version(current);
  assert.notEqual(from,to,'Must supply different versions');
  const {server,url,publish}=await fixture(previous);
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'ru-RU'});
    const errors=[];
    context.on('page',p=>{
      p.on('pageerror',e=>errors.push(e.message));
      p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    });
    let page=await context.newPage();
    const tap=selector=>page.locator(selector).first().tap();
    const wait=selector=>page.locator(selector).first().waitFor({state:'visible',timeout:20000});
    const snap=()=>page.evaluate(()=>JSON.stringify({game:s.game,manual:s.packet.manual}));
    const poweredBy=v=>page.evaluate(async v=>{
      const bucket='orbit-static:'+location.origin+location.pathname+':';
      const deadline=performance.now()+30000;
      while(performance.now()<deadline){
        const keys=(await caches.keys()).filter(k=>k.startsWith(bucket));
        if(navigator.serviceWorker.controller?.state==='activated' && keys.length===1 && keys[0]===bucket+v)return;
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      throw Error('Worker did not activate '+v);
    },v);

    await page.goto(url);
    await wait('.city-map.loaded');
    if(await page.locator('.lesson-welcome').count())await tap('[data-welcome-skip]');
    await page.evaluate(async()=>{
      // The old release set this flag even if the player just closed the invitation.
      localStorage.setItem('orbit:HSE_Cpp_Project:lesson:1','seen');
      await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
    });
    await poweredBy(from);
    await tap('.order-card');
    await page.locator('.time-controls button.speed').nth(2).tap();
    await tap('.dispatch-btn');
    await wait('.choices-radio');
    await tap('.gear');
    await tap('[data-action="save"]');
    await page.waitForFunction(()=>!!s.packet.manual);
    const saved=await snap();

    // Keep the first game running through activation. Its program and state
    // must not be changed, reloaded or dismissed by a new worker.
    publish(current);
    await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()});
    await poweredBy(to);
    assert.ok((await page.locator('script[src^="bridge.js"]').getAttribute('src')).endsWith(from));
    assert.equal(await snap(),saved);
    await wait('.settings-scroll');

    // Neither a restored trip nor the old flag should hide the new prompt.
    // Dismiss it once, leave a lesson early, and reopen the same saved question.
    await page.close();
    page=await context.newPage();
    const prompt='.lesson-welcome [data-lesson-start]';
    await page.goto(url);
    await wait(prompt);
    assert.match(await page.locator('[data-welcome-skip]').innerText(),/Продолжить игру/);
    assert.equal(await snap(),saved);
    await tap('[data-welcome-skip]');
    await wait('.choices-radio');
    assert.equal(await snap(),saved);
    await page.reload();
    await wait(prompt);
    await tap(prompt);
    await wait('[data-lesson="order"] .lesson-coach.ready');
    await tap('[data-lesson-exit]');
    await wait('#app:not([data-lesson]) .choices-radio');
    assert.equal(await snap(),saved);
    await page.reload();
    await wait(prompt);
    assert.equal(await snap(),saved);

    // A direct link still skips the prompt. After finishing, a normal offline
    // restart must return straight to the saved trip, ready to answer.
    await page.close();
    page=await context.newPage();
    await page.goto(url+'#tutorial');
    await wait('[data-lesson="order"] .lesson-coach.ready');
    assert.equal(await page.locator('.lesson-welcome').count(),0);
    assert.equal(page.url(),url);
    assert.ok((await page.locator('script[src^="bridge.js"]').getAttribute('src')).endsWith(to));
    for(const selector of ['.order-card[data-order="1048"]','.choice-card[data-car="1"]',
                           '.dispatch-btn','[data-speed="4"]','[data-answer="0"]','[data-lesson-finish]']){
      await tap(selector);
    }
    await wait('#app:not([data-lesson]) .choices-radio');
    assert.equal(await snap(),saved);
    await context.setOffline(true);
    await page.reload();
    await wait('.choices-radio');
    assert.equal(await page.locator('.lesson-welcome').count(),0);
    assert.equal(await snap(),saved);
    await tap('[data-answer="1"]');
    await wait('.answer-box');
    assert.deepEqual(errors,[]);
    console.log('PASS',from,'->',to,'activation during play, legacy invitation, skip, retry, direct link, pending reply, both saves, offline restart');
  }finally{
    await browser?.close();
    server.close();
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
