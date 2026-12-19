'use strict';

const App = {
  data:()=>({ s, tip:{text:'',x:0,y:0} }),
  computed:{
    scale(){return s.scale},
    w(){return s.viewport.width/this.scale},
    h(){return s.viewport.height/this.scale},
    sizeClasses(){
      return {handheld:s.handheld, landscape:s.landscape, narrow:this.w<1210, slim:this.w<1050, tiny:this.w<930,
        short:s.handheld||this.h<825, compact:s.handheld||this.h<750, low:this.h<675, tall:!s.handheld&&this.h>=990,
        'has-drawer':!!s.drawer,'wide-map':s.packet && s.view==='dispatch' && !s.drawer && (!s.inspect||!s.order)};
    },
    sizeStyle(){return {'--vw':this.w/100+'px','--vh':this.h/100+'px','--scale':this.scale,'--inverse':1/this.scale}},
    drawerTitle(){
      if(s.lesson)return 'Учебная поездка';
      return {settings:'Настройки',radio:'События',career:'Профиль ИИ',people:'Пассажиры',help:'Как играть',shift:'Смена '+s.game.shift,
        car:s.currentCar?s.uniqueName(s.currentCar):'Автомобиль'}[s.drawer];
    }
  },
  methods:{
    retry(){if(s.browser)location.reload();else s.send('init')},
    clearTip(){
      clearTimeout(this.tipTimer);
      this.tip.text='';
    },
    hover(event){
      if(s.lesson || s.welcome || s.handheld)return;
      const target=event.target.closest('[data-tip]');
      if(target && target.contains(event.relatedTarget))return;
      this.clearTip();
      if(!target||!target.dataset.tip) return;
      this.tipTimer=setTimeout(()=>{
        if(!target.isConnected||!target.matches(':hover'))return;
        this.tip.text=target.dataset.tip;
        this.$nextTick(()=>{
          const el=this.$refs.tip;
          if(!el||!target.isConnected)return;
          const rect=target.getBoundingClientRect(), k=this.scale;
          this.tip.x=Math.round(Math.max(8,Math.min(this.w-el.offsetWidth-8,(rect.left+rect.width/2)/k-el.offsetWidth/2)));
          const y=rect.bottom/k+9;
          this.tip.y=Math.round(y+el.offsetHeight>this.h-10 ? rect.top/k-el.offsetHeight-9:y);
        });
      },490);
    },
    pointer(e){
      this.useTab=false;
      this.clearTip();
      if(!s.packet)return;
      if(s.prefs.sound) sound.unlock();
      if(s.welcome || s.lesson || s.lessonLoading)return;
      if(!e.target.closest('[data-menu]')) s.pop='';
      if(s.drawer && !s.confirm && !e.target.closest('.drawer,.topbar,.toast,.veil,.radio-strip,.time-controls,.map-controls'))
        s.drawer='';
    },
    keyboard(e){
      if(!s.packet||s.fatal||e.altKey||e.isComposing)return;
      if(s.prefs.sound) sound.unlock();
      if(s.welcome){this.$refs.welcome?.keyboard(e);return}
      if(s.lesson || s.lessonLoading){lesson.keyboard(e);return}
      const mod=e.ctrlKey||e.metaKey;
      const code=e.code;
      if(code==='Tab')this.useTab=true;
      if(s.confirm){
        if(code==='Escape'){e.preventDefault();s.confirm=null}
        if(code==='Tab'){
          const buttons=Array.from(document.querySelectorAll('.modal-actions button'));
          e.preventDefault(); buttons.find(b=>b!==document.activeElement)?.focus();
        }
        return;
      }
      if(code==='Escape'){
        e.preventDefault();
        if(s.pop)s.pop='';
        else if(s.drawer==='people'&&s.contact>=0)s.contact=-1;
        else if(s.drawer)s.drawer='';
        else if(s.allCars&&s.view==='dispatch'&&s.inspect)s.allCars=false;
        else if(s.view!=='dispatch')s.navigate('dispatch');
        else s.inspect=false;
        return;
      }
      if(mod){
        if(code==='KeyS'){e.preventDefault();s.save()}
        else if(code==='Comma'){e.preventDefault();s.toggleDrawer('settings')}
        else if(code==='Equal'||code==='Minus'||code==='Digit0'){
          e.preventDefault();
          s.pref('scale',code==='Digit0'?100:Math.max(90,Math.min(120,s.prefs.scale+(code==='Equal'?10:-10))));
        }
        return;
      }
      if(e.target.closest('input,textarea,select,[contenteditable]')||e.repeat)return;
      const views={KeyD:'dispatch',KeyF:'fleet',KeyE:'radio',KeyA:'stats'};
      if(this.useTab && e.target.closest('button') && ['Space','Enter'].includes(code))return;
      if(code==='Space'){
        e.preventDefault();
        s.togglePlay();
      }else if(code==='KeyT')s.switchTheme();
      else if(code==='Slash')s.toggleDrawer('help');
      else if(views[code])s.navigate(views[code]);
      else if(['Digit1','Digit2','Digit4'].includes(code))s.speedTo(Number(code.slice(-1)));
      else if(!s.drawer && s.view==='dispatch'){
        if(code==='ArrowUp'||code==='ArrowDown'){
          if(!s.shown.length)return;
          e.preventDefault();
          const i=s.shown.findIndex(o=>o.id===s.order?.id),n=s.shown.length;
          s.select(s.shown[(i+n+(code==='ArrowUp'?-1:1))%n].id);
        }else if(code==='Enter'&&s.inspect&&s.tab===0){
          e.preventDefault();s.assign();
        }
      }
    }
  },
  mounted(){
    window.addEventListener('resize',()=>{s.viewport={width:innerWidth,height:innerHeight};this.clearTip()});
    document.addEventListener('mouseover',this.hover);
    document.addEventListener('mouseout',e=>{if(!e.relatedTarget)this.clearTip()});
    document.addEventListener('scroll',this.clearTip,true);
    document.addEventListener('pointerdown',this.pointer,true);
    document.addEventListener('keydown',this.keyboard);
    document.addEventListener('visibilitychange',()=>{s.pageHidden=document.hidden;s.checkFocus()});
    window.addEventListener('orbit-inactive',()=>{s.appInactive=true;s.checkFocus()});
    window.addEventListener('orbit-active',()=>{s.appInactive=false});
    window.addEventListener('orbit-menu',e=>{
      if(!s.packet||s.fatal||s.confirm||s.lesson||s.welcome||s.lessonLoading)return;
      if(e.detail==='save')s.save();
      else if(e.detail==='settings'||e.detail==='help'){s.pop='';s.drawer=e.detail}
    });
    systemTheme.addEventListener('change',()=>{if(s.packet && s.prefs.theme==='system')s.setAppearance()});
    reduceMotion.addEventListener('change',()=>{s.reduceMotion=reduceMotion.matches;if(s.packet)s.setAppearance()});
    const followLessonLink=()=>{
      if(!lesson.linked() || !s.packet || s.fatal || s.busy || s.confirm)return;
      // Consume the link once. A reload should return to the saved shift.
      try{history.replaceState(history.state,'',location.pathname+location.search)}catch{}
      lesson.begin();
    };
    if(s.browser)window.addEventListener('hashchange',followLessonLink);
    s.send('init').then(ok=>{if(ok)followLessonLink()});
  }
};
const app=Vue.createApp(App);
Object.assign(app.config.globalProperties,{s,labels,fmt,lesson});
app.component('glyph',{
  props:{name:String,size:{type:[Number,String],default:18},filled:Boolean,weight:{type:[Number,String],default:1.85}},
  setup(props){
    return ()=>Vue.h('svg',{class:'glyph',width:props.size,height:props.size,viewBox:'0 0 24 24',fill:props.filled?'currentColor':'none',
      stroke:'currentColor','stroke-width':props.weight,'stroke-linecap':'round','stroke-linejoin':'round',
      'aria-hidden':'true','data-glyph':props.name,innerHTML:OrbitIcons[props.name]||''});
  }
});
app.component('portrait',{
  props:['person','size'],
  template:`<span class="portrait" :style="{width:(size||42)+'px',backgroundPosition:(person%4)*100/3+'% '+Math.floor(person/4)*100/3+'%'}" aria-hidden="true"></span>`
});
app.component('vehicle-image',{
  props:['model'],
  template:`<span class="vehicle-image" :style="{backgroundPosition:(model%3)*50+'% '+Math.floor(model/3)*50+'%'}" aria-hidden="true"></span>`
});
app.component('tariff',{
  props:['tier'],
  template:`<span class="tariff" :class="'tier-'+tier"><glyph :name="labels.tierIcon[tier]" :size="13" :weight="2.1"/>{{labels.tier[tier]}}</span>`
});
app.component('car-status',{
  props:['car'],
  template:`<span class="car-status" :class="'status-'+car.status"><i></i>{{labels.status[car.status]}}</span>`
});
app.component('gauge-bar',{
  props:['value','color'],
  template:`<span class="gauge"><i :style="{width:Math.min(100,Math.max(0,value))+'%',background:color||'var(--accent)'}"></i></span>`
});
app.component('empty-view',{
  props:['icon','heading','text'],
  template:`<div class="empty"><glyph :name="icon" :size="34" :weight="1.5"/><strong>{{heading}}</strong><span>{{text}}</span><slot/></div>`
});
for(const [name,component] of Object.entries(OrbitComponents)) app.component(name,component);
app.mount('#root');
