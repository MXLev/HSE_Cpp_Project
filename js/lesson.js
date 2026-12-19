'use strict';

// The coach temporarily displays C++ practice snapshots. The actual session
// stays paused. No practice click is sent as an action to the player's game.
const lesson = (() => {
  // V1 counted even opening or closing the little invitation as completion.
  // Only finishing the lesson or explicitly opting out suppresses this prompt.
  const key = 'orbit:HSE_Cpp_Project:lesson:2';
  const steps = {
    order:    {n:1, target:'.order-card[data-order="1048"]', title:'Откройте заказ Макса',
               text:'Нажмите на карточку пассажира. Справа указаны цена и время на принятие заказа.'},
    car:      {n:2, target:'.choice-card[data-car="1"]', title:'Нажмите на Nova',
               text:'Она приедет за 3 минуты. Под названием машины видны заряд и состояние.'},
    dispatch: {n:3, target:'.dispatch-btn', title:'Отправьте такси',
               text:'Нажмите «Назначить». В обычной смене первая подача запустит часы.'},
    speed:    {n:4, target:'.desk [data-speed="4"]', title:'Нажмите 4×',
               text:'Ускорим поездку до первого вопроса. В смене время можно остановить кнопкой паузы.'},
    reply:    {n:5, target:'.choices-radio [data-answer]'},
    done:     {target:'[data-lesson-finish]'}
  };
  let saved = null;
  let previousFocus;
  const linked = () => s.browser && location.hash==='#tutorial';
  const decided = () => {
    if(window.orbitTutorialDecided)return true;
    try{return localStorage.getItem(key)==='decided'}catch{return false}
  };
  const remember = () => {
    window.orbitTutorialDecided=true;
    try{
      const native=window.webkit?.messageHandlers?.orbitTutorial;
      if(native)native.postMessage('decided');
      else localStorage.setItem(key,'decided');
    }catch{ /* Still applies to this page when browser storage is disabled. */ }
  };

  // The cutout highlights an existing button. Only that button and the
  // coach controls can receive actions (including accessible synthetic clicks).
  const allowed = () => steps[s.lesson]?.target+', [data-lesson-exit], [data-lesson-back]';
  function guard(e){
    if(!s.lesson || (e.target.closest(allowed()) && !s.lessonLoading))return;
    if(e.type==='pointerdown' && e.target.closest('.radio-log'))return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }
  function keyboard(e){
    if(!s.lesson || s.lessonLoading)return;
    const buttons=[...document.querySelectorAll(allowed())].filter(b=>!b.disabled);
    if(e.code==='Escape'){
      e.preventDefault();exit();return;
    }
    if(e.code==='Tab'){
      e.preventDefault();
      if(!buttons.length)return;
      const i=buttons.indexOf(document.activeElement);
      buttons[(i+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();
    }else if(!e.repeat && ['Enter','Space'].includes(e.code)){
      e.preventDefault();
      const current=buttons.find(b=>b===document.activeElement);
      (current || document.querySelector(steps[s.lesson].target))?.click();
    }else if(e.code==='Digit4' && s.lesson==='speed'){
      e.preventDefault();advance('speed');
    }
  }

  async function snapshot(stage,choice){
    const data=await window.orbitRequest({op:'practice',stage,choice});
    if(!data.ok || data.practice!==stage || !data.game)throw new Error(data.error||'Не удалось начать учебную поездку.');
    return Vue.markRaw(data);
  }
  function present(step,data){
    if(data)s.packet=data;
    s.lesson=step;
    s.tab=['speed','reply','done'].includes(step)?1:0;
    s.select(1048,step!=='order' && (s.tab===0 || !s.handheld));
    if(step==='dispatch')s.chosen=1;
    s.pop='';s.drawer=['reply','done'].includes(step)?'radio':'';
    if(s.drawer)Vue.nextTick(()=>{
      const view=document.querySelector('.radio-log');
      if(view)view.scrollTop=0;
      // Preserve the question at the top even on a very short screen.
      const target=step==='done'?'[data-lesson-finish]':'.lesson-last';
      document.querySelector(target)?.focus({preventScroll:true});
    });
  }
  async function begin(optOut=false){
    if(s.lesson || s.lessonLoading || s.confirm || s.busy || s.fatal)return;
    s.lessonLoading=true;
    const wasPlaying=s.playing;
    try{
      if(wasPlaying && !await s.send('pause'))return;
      const data=await snapshot('order');
      saved={wasPlaying};
      for(const field of ['packet','view','tab','selected','inspect','chosen','allCars','filter','sort',
                          'focusCase','resolution','reportShift','fleetTab','fleetFilter','carId','contact']){
        saved[field]=s[field];
      }
      previousFocus=document.activeElement;
      document.addEventListener('click',guard,true);
      document.addEventListener('pointerdown',guard,true);
      clearTimeout(tickTimer);
      s.toast=null;s.view='dispatch';s.filter=-1;s.sort=0;s.focusCase=0;s.resolution=null;
      s.reset++;
      if(optOut)remember();
      s.welcome=false;
      present('order',data);
    }catch(error){s.welcome=false;s.notify(error.message,'circle-alert',4800)}
    finally{s.lessonLoading=false}
  }
  function exit(){
    if(!saved || s.lessonLoading)return;
    document.removeEventListener('click',guard,true);
    document.removeEventListener('pointerdown',guard,true);
    const {wasPlaying,...restore}=saved;
    saved=null;
    Object.assign(s,restore);
    s.lesson='';s.drawer='';s.pop='';s.reset++;s.focusRoute++;
    if(s.attention)s.openRadio();
    if(s.packet.warning)s.showSaveWarning();
    else if(wasPlaying && !s.attention)s.notify('Ваша смена на паузе. Нажмите ▶, чтобы продолжить.','pause');
    const oldFocus=previousFocus;
    previousFocus=null;
    Vue.nextTick(()=>{
      const target=oldFocus?.isConnected ? oldFocus : document.querySelector(s.drawer?'.drawer .close-drawer':'.nav-tab.active');
      target?.focus({preventScroll:true});
    });
  }
  async function move(step,stage,choice){
    if(!saved || s.lessonLoading)return;
    s.lessonLoading=true;
    try{
      const data=stage ? await snapshot(stage,choice) : null;
      if(step==='done'){
        const event=data.game.log.slice().reverse().find(e=>e.type===4 && e.order===1048);
        s.resolution={...event,effect:s.detail.orders[1048].story.choices[choice].effect};
      }
      present(step,data);
      if(step==='done')remember();
      if(step==='done'||step==='speed')sound.play('accept',s.prefs);
      if(step==='reply')sound.play('alert',s.prefs);
    }catch(error){
      s.lessonLoading=false;
      exit();
      s.notify(error.message,'circle-alert',4800);
    }finally{s.lessonLoading=false}
  }
  function advance(from){
    if(s.lesson!==from)return;
    if(from==='order')return move('car');
    if(from==='car')return move('dispatch');
    if(from==='dispatch')return move('speed','assigned');
    if(from==='speed')return move('reply','question');
  }
  function back(){
    if(s.lesson==='car')return move('order');
    if(s.lesson==='dispatch')return move('car');
    if(s.lesson==='speed')return move('dispatch','order');
  }
  function answer(index){
    if(s.lesson==='reply')return move('done','answer',index);
  }
  return {linked,decided,remember,begin,advance,answer,back,exit,keyboard,steps};
})();

OrbitComponents['lesson-entry']={
  template:`
    <button class="lesson-entry" data-lesson-start @click="lesson.begin()" :disabled="s.lessonLoading">
      <img src="img/assist.svg" width="36" height="36" alt="">
      <span class="grow"><b>Пройти обучение</b><small>5 шагов без потери прогресса</small></span>
      <glyph name="chevron-right" :size="17"/>
    </button>`
};
OrbitComponents['lesson-welcome']={
  data:()=>({optOut:false}),
  computed:{
    resume(){return s.game.shift>1 || s.game.tick>0 || s.active.length>0 || s.game.records.length>0}
  },
  mounted(){
    document.addEventListener('click',this.blockBackground,true);
    this.$refs.start.focus({preventScroll:true});
  },
  beforeUnmount(){document.removeEventListener('click',this.blockBackground,true)},
  methods:{
    blockBackground(e){
      // Fallback for older WebViews without support for inert.
      if(!this.$refs.card.contains(e.target)){e.stopImmediatePropagation();e.preventDefault()}
    },
    skip(){
      if(s.lessonLoading)return;
      if(this.optOut)lesson.remember();
      s.welcome=false;
      s.showSaveWarning();
      Vue.nextTick(()=>{
        const target=document.querySelector(s.drawer?'.drawer .close-drawer':'.nav-tab.active');
        target?.focus({preventScroll:true});
      });
    },
    keyboard(e){
      if(s.lessonLoading)return;
      if(e.code==='Escape'){
        e.preventDefault();this.skip();
      }else if(e.code==='Tab'){
        e.preventDefault();
        const items=[...this.$refs.card.querySelectorAll('button,input')];
        const i=items.indexOf(document.activeElement);
        const next=i<0?(e.shiftKey?items.length-1:0):(i+(e.shiftKey?-1:1)+items.length)%items.length;
        items[next].focus();
      }
    }
  },
  template:`
    <div class="veil welcome-veil">
      <section ref="card" class="lesson-welcome panel scroll" role="dialog" aria-modal="true"
               aria-labelledby="welcome-title" aria-describedby="welcome-description">
        <div class="welcome-art" aria-hidden="true">
          <div class="welcome-route">
            <portrait :person="0" :size="43"/>
            <span class="welcome-link"></span>
            <img src="img/assist.svg" width="94" height="94" alt="">
            <span class="welcome-link"></span>
            <span class="welcome-flag"><glyph name="flag" :size="21" :weight="2.25"/></span>
          </div>
        </div>
        <div class="welcome-body">
          <div class="welcome-caption">Обучение · 5 шагов</div>
          <h2 id="welcome-title">Первая поездка</h2>
          <p id="welcome-description">Покажу, как выбрать такси для Макса и ответить ему в пути. Ваша смена останется на паузе.</p>
          <div class="welcome-actions">
            <button type="button" ref="start" data-lesson-start class="btn primary" :disabled="s.lessonLoading"
                    @click="lesson.begin(optOut)">Пройти обучение <glyph name="arrow-right" :size="18" :weight="2.3"/></button>
            <button type="button" data-welcome-skip class="btn muted" @click="skip" :disabled="s.lessonLoading">
              {{resume?'Продолжить игру':'Сразу в игру'}}
            </button>
          </div>
          <label class="welcome-remember">
            <input type="checkbox" v-model="optOut" data-welcome-remember :disabled="s.lessonLoading">
            Больше не предлагать
          </label>
        </div>
      </section>
    </div>`
};
OrbitComponents['lesson-coach']={
  data:()=>({ready:false}),
  computed:{
    step(){return lesson.steps[s.lesson]},
    layout(){return [s.viewport.width,s.viewport.height,s.scale,s.handheld,s.landscape].join('/')}
  },
  watch:{layout(){this.queueLayout()}},
  mounted(){
    this.alive=true;
    const node=document.querySelector(this.step.target);
    if(!node){
      Vue.nextTick(()=>lesson.exit());
      return;
    }
    this.target=node;
    node.setAttribute('aria-describedby','lesson-hint');
    this.observer=new ResizeObserver(this.queueLayout);
    this.observer.observe(node);
    this.observer.observe(this.$refs.card);
    document.addEventListener('scroll',this.queueLayout,true);
    node.focus({preventScroll:true});
    this.position();
  },
  beforeUnmount(){
    this.alive=false;
    this.target?.removeAttribute('aria-describedby');
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
    document.removeEventListener('scroll',this.queueLayout,true);
  },
  methods:{
    queueLayout(){
      if(this.frame || !this.alive)return;
      this.frame=requestAnimationFrame(()=>{this.frame=0;this.position()});
    },
    position(){
      const node=this.target;
      if(!this.alive||!node?.isConnected)return;
      const scale=s.scale,w=s.viewport.width/scale,h=s.viewport.height/scale;
      const clip=node.closest('.scroll');
      let rect=node.getBoundingClientRect();
      if(clip){
        const edge=clip.getBoundingClientRect();
        // Keep the entire highlighted button reachable on smaller screens.
        if(rect.top<edge.top || rect.bottom>edge.bottom){
          clip.scrollTop+=(rect.top+rect.bottom-edge.top-edge.bottom)/(2*scale);
          rect=node.getBoundingClientRect();
        }
      }
      const root=this.$el.getBoundingClientRect();
      const x=(rect.left-root.left)/scale,y=(rect.top-root.top)/scale;
      const tw=rect.width/scale,th=rect.height/scale;
      const {card,cut}=this.$refs;
      const cw=card.offsetWidth,ch=card.offsetHeight,margin=10,gap=19;
      const fitsRight=w-x-tw>=cw+margin+gap,fitsLeft=x>=cw+margin+gap;
      const fitsBelow=h-y-th>=ch+margin+gap;
      const side=s.lesson==='speed'&&fitsBelow?'below':fitsRight?'right':fitsLeft?'left':
        (fitsBelow&&y<ch+margin+gap?'below':'above');
      const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
      const horizontal=side==='right'||side==='left';
      const left=clamp(side==='right'?x+tw+gap:side==='left'?x-cw-gap:x+tw/2-cw/2,margin,w-cw-margin);
      const top=clamp(side==='above'?y-ch-gap:side==='below'?y+th+gap:y+th/2-ch/2,margin,h-ch-margin);
      const px=n=>Math.round(n)+'px';
      card.dataset.side=side;
      card.style.left=px(left);
      card.style.top=px(top);
      card.style.setProperty('--pointer',px(horizontal?clamp(y+th/2-top,23,ch-23):clamp(x+tw/2-left,23,cw-23)));
      Object.assign(cut.style,{left:px(x-4),top:px(y-4),width:px(tw+8),height:px(th+8)});
      this.ready=true;
    }
  },
  template:`
    <div class="lesson-coach" :class="{ready}">
      <div class="lesson-cut" ref="cut" aria-hidden="true"></div>
      <section ref="card" class="coach-card" aria-label="Учебная поездка">
        <div class="coach-head">
          <span class="lesson-count">Шаг {{step.n}} из 5</span>
          <div class="lesson-progress" aria-hidden="true"><i v-for="i in 5" :key="i" :class="{lit:i<=step.n}"></i></div>
          <button v-if="step.n>1" class="icon-btn" data-lesson-back aria-label="Предыдущий шаг" @click="lesson.back()"><glyph name="chevron-left" :size="18"/></button>
          <button class="lesson-exit" data-lesson-exit aria-label="Пропустить обучение" @click="lesson.exit()">Пропустить</button>
        </div>
        <div id="lesson-hint" role="status" aria-live="polite">
          <h3>{{step.title}}</h3>
          <p>{{step.text}}</p>
        </div>
      </section>
    </div>`
};
