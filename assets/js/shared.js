'use strict';

// The browser layer only renders C++ snapshots. All prices, eligibility,
// deadlines, consequences and progression come from the simulation.
const labels = {
  tier: ['Эконом', 'Комфорт', 'Бизнес'],
  tierIcon: ['leaf', 'diamond', 'crown'],
  wishes: ['Тишина', 'Прохлада', 'Музыка', 'Плавный ход', 'Побыстрее', 'Простор', 'Чистота', 'Общение', 'Тепло', 'С питомцем'],
  wishIcon: ['volume-x','snowflake','music-2','wind','zap','armchair','sparkles','messages-square','thermometer-sun','paw-print'],
  status: ['Свободна','На подаче','В пути','На зарядке','На мойке','На ТО','В ремонте','Неисправна'],
  statusIcon: ['circle-check','navigation','route','plug-zap','droplets','wrench','settings','triangle-alert'],
  outcome: ['Выполнен','Отклонён','Истёк','Отменён','Сорван'],
  eventIcon: ['info','inbox','radio','message-circle-more','check-check','wallet','triangle-alert','wrench','trophy'],
  districts: ['Северный', 'Центр', 'Западный', 'Восточный', 'Высотный', 'Заречье'],
  tabs: ['Новые','В пути','История'],
  sections: [
    ['dispatch', 'map', 'Диспетчерская'],
    ['fleet', 'car-front', 'Автопарк'],
    ['radio', 'messages-square', 'События'],
    ['stats', 'chart-no-axes-column', 'Аналитика']
  ],
  service: [
    ['Зарядка', 'battery-charging', 'Зарядить до 100%'],
    ['Уборка', 'sparkles', 'Полностью очистить салон'],
    ['Техосмотр', 'wrench', 'Вернуть состояние до 100%'],
    ['Ремонт', 'settings', 'Восстановить неисправную машину']
  ],
  upgrades: [
    ['Батарея', 'battery-full', '−12% к расходу энергии за уровень'],
    ['Салон', 'armchair', '+6 к комфорту и меньше загрязнений'],
    ['Двигатель', 'gauge', '+6% к скорости и меньше износ']
  ]
};
const numFormat = new Intl.NumberFormat('ru-RU', {useGrouping:true});
const fmt = {
  number: n => numFormat.format(n).replace(/\s/g, '\u202f'),
  money: n => numFormat.format(n).replace(/\s/g, '\u202f') + '\u00a0₽',
  score: x => (x/100).toFixed(2).replace('.',','),
  km: m => (m/1000).toFixed(1).replace('.',',') + '\u00a0км',
  min: ticks => Math.max(0, Math.ceil(ticks/2)) + '\u00a0мин',
  pad: n => String(n).padStart(2,'0'),
  time: tick => fmt.pad((18+Math.floor(tick/120))%24)+':'+fmt.pad(Math.floor(tick/2)%60),
  remaining: secs => fmt.pad(Math.floor(Math.max(0,secs)/60))+':'+fmt.pad(Math.max(0,secs)%60),
  percent: n => Math.round(n) + '%',
  income: r => r.fares+r.tips+r.extra+r.bonus,
  expenses: r => r.power+r.service+r.purchases+r.penalties+r.other,
  goal: (r,x) => (r.shift-1)%3 === 0 ? fmt.money(x) : fmt.number(x),
  unit: (n, variants=['машина','машины','машин']) =>
    n+' '+variants[n%10===1 && n%100!==11 ? 0 : (n%10>=2 && n%10<=4 && !(n%100>=11 && n%100<=14) ? 1 : 2)]
};
const sound = (() => {
  let context, idleTimer;
  const voices=new Set();
  const notes = {
    order: [660,990], alert: [587,440,587], accept: [660,880],
    trip: [523,784,1047], finish: [392,494,587,784], tap: [780]
  };
  function idle(){
    clearTimeout(idleTimer);
    if(context && context.state==='running' && !voices.size)
      context.suspend().catch(()=>{});
  }
  function mute(){
    for(const osc of voices){
      osc.disconnect();
      osc.stop();
    }
    voices.clear();
    idle();
  }
  function unlock() {
    try {
      if(context)return;
      context = new (window.AudioContext||window.webkitAudioContext)();
      if(context.state==='suspended')context.resume().catch(()=>{});
      idleTimer=setTimeout(idle,1100);
    } catch (_) { /* Audio is optional. Commands remain available. */ }
  }
  async function play(kind, prefs) {
    if (!prefs?.sound || !prefs.volume || !context) return;
    clearTimeout(idleTimer);
    if(context.state!=='running'){
      try { await context.resume() } catch (_) { return }
      if(context.state!=='running'||!s.prefs.sound||!s.prefs.volume)return;
    }
    const length = kind==='tap' ? .08 : kind==='finish' ? .52 : .29;
    notes[kind].forEach((frequency,i)=>{
      const time = context.currentTime + i * (kind==='finish'?.145:.08);
      const osc = context.createOscillator(), gain = context.createGain();
      osc.type='sine';
      osc.frequency.value=frequency;
      gain.gain.setValueAtTime(.0001,time);
      gain.gain.exponentialRampToValueAtTime(.055*prefs.volume/100,time+.018);
      gain.gain.exponentialRampToValueAtTime(.0001,time+length);
      osc.connect(gain); gain.connect(context.destination);
      voices.add(osc);
      osc.start(time); osc.stop(time+length+.01);
      osc.onended = () => {
        osc.disconnect(); gain.disconnect(); voices.delete(osc);
        if(!voices.size)idleTimer=setTimeout(idle,480);
      };
    });
  }
  return {unlock,play,mute};
})();

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let tickTimer, toastTimer;
// Cache the sorted queue and the per-order car shortlist across all components.
// Each immutable C++ snapshot invalidates them once, even with 100 cars.
function makeStore(definition){
  for(const [key,descriptor] of Object.entries(Object.getOwnPropertyDescriptors(definition))){
    if(descriptor.get){
      const read=descriptor.get;
      Object.defineProperty(definition,key,{value:Vue.computed(()=>read.call(store)),enumerable:true});
    }
  }
  const store=Vue.reactive(definition);
  return store;
}
const s = makeStore({
  packet:null, catalog:null, fatal:'', busy:false, effectiveTheme:'dark',
  browser:!!window.orbitBrowser,
  lesson:'', welcome:false, lessonLoading:false,
  modifier:window.orbitBrowser && !/Mac|iPhone|iPad/.test(navigator.platform) ? 'Ctrl' : '⌘',
  appInactive:false, pageHidden:document.hidden, pausing:false,
  view:'dispatch', drawer:'', pop:'', confirm:null, toast:null,
  tab:0, selected:0, chosen:0, inspect:true, allCars:false, focusRoute:0,
  filter:-1, sort:0, carId:1, contact:-1, focusCase:0, resolution:null,
  fleetFilter:-1, fleetTab:'cars', reportShift:0, reset:0, reduceMotion:reduceMotion.matches,
  viewport:{width:innerWidth,height:innerHeight},
  get game(){return this.packet.game},
  get detail(){return this.packet.detail},
  get prefs(){return this.packet.settings},
  get landscape(){
    return this.browser && this.viewport.height<=530 && this.viewport.width<1100 &&
      this.viewport.width>=this.viewport.height*1.22;
  },
  get handheld(){return this.landscape || (this.browser && this.viewport.width<800 && this.viewport.height>this.viewport.width*.82)},
  get maxScale(){
    if(this.landscape)return Math.min(this.viewport.width/606,this.viewport.height/324,1.1);
    return this.handheld ? Math.min(this.viewport.width/346,this.viewport.height/570,1.2)
      : Math.min(this.viewport.width/880,this.viewport.height/565,1.2);
  },
  get scale(){return Math.min(this.packet?this.prefs.scale/100:1,this.maxScale)},
  get playing(){return this.packet.playing},
  get speed(){return this.packet.speed},
  get questions(){return this.game.orders.filter(o=>o.decisionDue>=0)},
  get attention(){return this.questions.length},
  get waiting(){return this.game.orders.filter(o=>!o.car)},
  get active(){return this.game.orders.filter(o=>o.car)},
  get free(){return this.game.cars.filter(c=>!c.status && c.battery>0)},
  get motion(){return this.prefs.motion && this.prefs.graphics==='high' && !this.reduceMotion},
  get shown(){
    let list = this.tab===0 ? this.waiting : this.tab===1 ? this.active :
      this.game.records.slice().reverse().map(r=>r.order);
    if(this.filter!==-1) list=list.filter(o=>o.tier===this.filter);
    else if(this.sort) list=list.slice();
    if(this.sort===1) list.sort((a,b)=>b.price-a.price);
    if(this.sort===2) {
      if(this.tab===2) list.reverse();
      else list.sort((a,b)=>(a.finish||a.expires)-(b.finish||b.expires));
    }
    if(this.sort===3) list.sort((a,b)=>this.route(a).meters-this.route(b).meters);
    return list;
  },
  get order(){return this.shown.find(o=>o.id===this.selected)||this.shown[0]},
  get record(){return this.tab===2 && this.game.records.find(r=>r.order.id===this.order?.id)},
  get orderInfo(){return this.detail.orders[this.order?.id]},
  get passenger(){return this.catalog.people[this.order?.context.person]},
  get candidates(){
    if(!this.order || this.tab!==0) return [];
    const quotes=this.orderInfo.quotes;
    const dist = c=>Math.abs(this.catalog.models[c.model].tier-this.order.tier);
    return this.game.cars.filter(c=>quotes[c.id]).sort((a,b)=>{
      const qa=quotes[a.id],qb=quotes[b.id];
      return Number(!!qa.error)-Number(!!qb.error) ||
        Number(qa.energy>a.battery)-Number(qb.energy>b.battery) ||
        dist(a)-dist(b) || qb.satisfaction-qa.satisfaction || qa.pickup-qb.pickup || a.id-b.id;
    });
  },
  get chosenCar(){return this.tab===0 ? this.candidates.find(c=>c.id===this.chosen)||this.candidates[0] : this.car(this.order?.car)},
  get quote(){return this.orderInfo?.quotes?.[this.chosenCar?.id]},
  get level(){return this.detail.level},
  get currentCar(){return this.car(this.carId)||this.game.cars[0]},
  get goal(){return this.game.report},
  get representative(){
    const latest=this.game.log.slice().reverse().find(e=>e.type!==1);
    return latest;
  },
  car(id){return this.game.cars[id-1]},
  carName(c){return this.catalog.models[c.model].name},
  uniqueName(c){
    return this.game.cars.some(a=>a.model===c.model && a.id!==c.id) ?
      this.carName(c)+' · '+fmt.pad(c.id) : this.carName(c);
  },
  rider(o){return this.catalog.people[o.context.person]},
  route(o){return this.catalog.routes[o.from][o.to]},
  place(i){return this.catalog.places[i].name},
  carInfo(c){return this.detail.cars[c.id]},
  notify(message,icon='check',duration=3000){
    clearTimeout(toastTimer);
    this.toast={message,icon};
    toastTimer=setTimeout(()=>{this.toast=null},duration);
  },
  showSaveWarning(){
    if(this.packet.warning)this.notify(this.packet.warning,'circle-alert',7500);
  },
  setAppearance(){
    const p=this.prefs;
    this.effectiveTheme=p.theme==='system' ? (systemTheme.matches?'dark':'light') : p.theme;
    const root=document.documentElement;
    root.dataset.theme=this.effectiveTheme;
    root.dataset.motion=this.motion?'on':'off';
    root.dataset.quality=p.graphics;
    if(!p.sound || !p.volume) sound.mute();
    window.webkit?.messageHandlers?.orbitTheme?.postMessage(p.theme);
  },
  async send(op,args={}){
    if(this.lesson || (this.lessonLoading && op!=='pause'))return false;
    const fromUser=!['tick','state','settings','pause','save'].includes(op);
    if(fromUser && this.busy) return false;
    if(fromUser) this.busy=true;
    try {
      const result=await window.orbitRequest({op,...args});
      if(!result.game&&this.packet&&result.error){
        this.notify(result.error,'circle-alert');
        return false;
      }
      if(!result.game) throw new Error(result.error||'Нет ответа');
      this.fatal='';
      this.apply(result,op);
      if(!result.ok) this.notify(result.error,'circle-alert',4500);
      return result.ok;
    } catch(error) {
      console.error('Orbit',error);
      clearTimeout(tickTimer);
      this.fatal=this.browser ? (error.message || 'Не удалось загрузить игру.') :
        'Не удалось связаться с симулятором. Проверьте запуск приложения.';
      return false;
    } finally {if(fromUser) this.busy=false}
  },
  async checkFocus(){
    if(this.pausing || !this.packet || !this.prefs.autoPause || !this.playing ||
       !(this.pageHidden || this.appInactive)) return;
    this.pausing=true;
    try { await this.send('pause') } finally { this.pausing=false }
  },
  apply(packet,op){
    const prev=this.packet;
    const oldOrder=prev && this.order?.id;
    const newSession=!prev || (packet.ok&&['init','load','new','nextShift'].includes(op));
    const oldEvents=newSession?Infinity:prev.game.nextEntry;
    if(packet.catalog) this.catalog=Vue.markRaw(packet.catalog);
    this.packet=Vue.markRaw(packet);
    if(newSession||op==='settings') this.setAppearance();
    if(newSession){
      if(op==='init')this.welcome=!lesson.linked() && !lesson.decided();
      this.reset++;
      this.view='dispatch'; this.drawer=''; this.confirm=null; this.pop='';
      this.fleetTab='cars'; this.fleetFilter=-1; this.reportShift=0;
      this.filter=-1; this.sort=0; this.resolution=null; this.focusCase=0;
      this.setTab(this.game.done?2:this.waiting.length?0:this.active.length?1:0);
      if(this.attention) this.openRadio();
    } else {
      if(this.tab===0 && !this.waiting.length && this.active.length && (op==='assign'||this.game.closing))
        this.setTab(1);
      else if(this.tab===1 && !this.active.length && !this.game.closing && this.waiting.length)
        this.setTab(0);
      else if(oldOrder && !this.shown.some(o=>o.id===oldOrder)){
        // Never replace an expired order under the user's finger or Enter key.
        const expired=this.tab===0 && this.game.records.some(r=>r.order.id===oldOrder && r.outcome===2);
        if(expired && this.inspect && !this.drawer && this.view==='dispatch')
          this.notify('Время на принятие заказа №'+oldOrder+' истекло','timer');
        this.select(this.shown[0]?.id, this.inspect && !this.handheld && !expired);
      }
    }
    const news=packet.game.log.filter(e=>e.id>=oldEvents);
    if(packet.game.done && (newSession || !prev.game.done)){
      this.view='stats'; this.drawer=''; this.pop=''; this.reportShift=0;
      this.confirm=null;
      if(!newSession) sound.play('finish',this.prefs);
    } else if(news.some(e=>e.type===3) && this.attention){
      sound.play('alert',this.prefs);
      // A follow-up can arrive in one second at 4x. While the previous
      // result is on screen, keep its button and offer the queued question
      // there instead of replacing it under a finger with another choice.
      const readingReply=this.drawer==='radio' && this.resolution;
      if(packet.awaitingReply && !this.confirm && !readingReply)this.openRadio();
    } else if(news.some(e=>e.type===5)){
      sound.play('trip',this.prefs);
      const e=news.find(e=>e.type===5);
      if(!this.drawer) this.notify(e.title,'wallet');
    } else if(news.some(e=>e.type===1)) sound.play('order',this.prefs);
    else if(packet.ok && ['assign','reply','purchase','upgrade','service','save'].includes(op))
      sound.play('accept',this.prefs);
    // Let players read a save warning after the dialog or practice closes.
    if(!this.welcome && !lesson.linked() && packet.warning!==prev?.warning)this.showSaveWarning();
    clearTimeout(tickTimer);
    if(packet.playing){
      tickTimer=setTimeout(()=>this.send('tick'),Math.max(20,packet.nextTickMs+4));
      this.checkFocus();
    }
  },
  navigate(view){
    this.pop=''; this.drawer=''; this.resolution=null;
    if(view==='dispatch' && this.handheld)this.inspect=false;
    if(view==='radio') return this.openRadio();
    if(view==='stats') this.reportShift=0;
    this.view=view;
  },
  setTab(i){
    this.pop=''; this.tab=i; this.selected=0;
    this.select(this.shown[0]?.id,!this.handheld);
  },
  select(id,open=true){
    this.selected=id||0;
    this.inspect=open;
    this.chosen=0; this.allCars=false; this.pop='';
    this.focusRoute++;
    // Keep an automatically selected replacement visible under all sort orders.
    Vue.nextTick(()=>document.querySelector('.order-card.selected')?.scrollIntoView({block:'nearest'}));
  },
  chooseCar(id){
    if(this.chosenCar?.id!==id)this.focusRoute++;
    this.chosen=id;
    this.pop='';
  },
  openOrder(id){
    const o=this.game.orders.find(item=>item.id===id);
    const record=this.game.records.find(r=>r.order.id===id);
    if(!o && !record) return;
    this.navigate('dispatch'); this.filter=-1;
    this.tab=o?(o.car?1:0):2;
    this.select(id);
  },
  openCar(id){this.carId=id; this.pop=''; this.drawer='car'},
  openRider(id=-1){this.contact=id; this.pop=''; this.drawer='people'},
  openRadio(id=0){
    this.drawer='radio'; this.pop=''; this.resolution=null;
    this.focusCase=id;
  },
  toggleDrawer(id){
    this.pop='';
    if(this.drawer===id){this.drawer='';return}
    if(id==='radio')this.openRadio(); else this.drawer=id;
  },
  togglePop(id){this.pop=this.pop===id?'':id},
  async togglePlay(){
    this.pop='';
    if(this.game.done) return this.navigate('stats');
    await this.send(this.playing?'pause':'play');
  },
  speedTo(speed){this.pop='';return this.send('speed',{speed})},
  pref(name,value){return this.send('settings',{values:{[name]:value}})},
  switchTheme(){return this.pref('theme',this.effectiveTheme==='dark'?'light':'dark')},
  ask(title,message,action,accept,destructive=false){
    this.pop='';
    this.confirm={title,message,action,accept,destructive};
    Vue.nextTick(()=>document.querySelector('.modal-actions .muted')?.focus({preventScroll:true}));
  },
  async approve(){
    const action=this.confirm?.action;
    this.confirm=null;
    if(action) await action();
    if(this.packet.awaitingReply && !this.drawer) this.openRadio();
  },
  async assign(){
    const order=this.order,car=this.chosenCar,q=this.quote;
    if(!order||!q||q.error||this.tab!==0||this.game.done) return;
    const commit=async()=>{
      if(await this.send('assign',{order:order.id,car:car.id})){
        if(this.handheld && this.view==='dispatch' && !this.drawer)this.openOrder(order.id);
        this.notify(this.uniqueName(car)+' едет за пассажиром · '+fmt.min(q.pickup),'navigation');
      }
    };
    if(q.energy>car.battery) this.ask('Заряда не хватит',
      'Для поездки нужно '+q.energy+'%, у '+this.carName(car)+' осталось '+car.battery+'%. Остановка в пути обернётся штрафом и потерей рейтинга.',
      commit,'Всё равно назначить',true);
    else await commit();
  },
  cancelOrder(order){
    const cost=this.detail.orders[order.id].penalty;
    const action=async()=>{
      if(await this.send('cancel',{order:order.id}))
        this.notify(order.car?'Поездка отменена':'Заказ отклонён','x');
    };
    if(order.car) this.ask('Отменить поездку?', 'За отмену заказа №'+order.id+' спишется '+fmt.money(cost)+'. Пассажир снизит рейтинг.',action,'Отменить поездку',true);
    else action();
  },
  async save(){
    if(await this.send('save')) this.notify('Игра сохранена · '+fmt.time(this.game.tick),'save');
  },
  closeShift(){
    this.ask('Закрыть приём заказов?',
      'Нераспределённые заявки перейдут в историю. Смена завершится, когда машины закончат поездки и обслуживание.',
      async()=>{
        if(await this.send('closeShift')){
          this.drawer='';
          if(!this.game.done){
            this.filter=-1; this.setTab(1);
            if(!this.playing && !this.attention) await this.send('play');
          }
        }
      },'Закрыть приём');
  }
});

const OrbitComponents = {};
