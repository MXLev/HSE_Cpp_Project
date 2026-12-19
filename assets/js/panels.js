'use strict';

OrbitComponents['choice-effects']={
  props:['effect'],
  computed:{
    changes(){
      const e=this.effect;
      return [
        ['heart',e.satisfaction,' п.',true,'Удовлетворённость'],
        ['wallet',e.cash,' ₽',true,'Баланс службы'],
        ['clock',e.minutes,' мин',false,'Задержка'],
        ['battery-medium',-e.energy,'%',true,'Заряд'],
        ['wrench',-e.wear,'%',true,'Состояние'],
        ['sparkles',-e.dirt,'%',true,'Чистота']
      ].filter(d=>d[1]!==0);
    }
  },
  template:`
    <span class="effects">
      <span v-for="[icon,n,u,positive,hint] in changes" :key="icon" :class="n>0&&positive?'positive':'amber'" :data-tip="hint">
        <glyph :name="icon" :size="14"/>{{n>0?'+':''}}{{n}}{{u}}
      </span>
    </span>`
};
OrbitComponents['radio-view']={
  data:()=>({filter:0}),
  watch:{
    's.landscape'(horizontal){
      // Stacked messages become two columns. A portrait scroll offset can
      // otherwise take the player straight past the answers into the log.
      if(horizontal && (this.hasRequest || s.resolution)){
        this.$nextTick(()=>{if(this.$el)this.$el.scrollTop=0});
      }
    }
  },
  computed:{
    question(){return s.focusCase ? s.questions.find(o=>o.id===s.focusCase) : s.questions[0]},
    incident(){return this.question && s.detail.orders[this.question.id].story},
    hasRequest(){return this.question && !s.resolution},
    linked(){return !this.question&&s.focusCase>0},
    log(){
      return s.game.log.slice().reverse().filter(e=>{
        if(this.linked && e.order!==s.focusCase)return false;
        return [true,[3,4,6].includes(e.type),[2,7].includes(e.type),[1,5,8].includes(e.type)][this.filter];
      });
    }
  },
  methods:{
    async reply(index){
      if(s.lesson)return lesson.answer(index);
      const o=this.question;
      const choice=this.incident.choices[index];
      const last=s.game.nextEntry;
      if(await s.send('reply',{order:o.id,choice:index})){
        const e=s.game.log.find(item=>item.id>=last && item.type===4 && item.order===o.id);
        if(e){
          s.resolution={...e,effect:choice.effect};
          s.focusCase=0;
        }
      }
    },
    nextCase(){
      s.resolution=null;
      if(s.attention) s.openRadio();
      else s.navigate('dispatch');
    },
    openEntry(e){
      if(e.order && (s.game.orders.some(o=>o.id===e.order)||s.game.records.some(r=>r.order.id===e.order)))
        s.openOrder(e.order);
      else if(e.car)s.openCar(e.car);
      else s.toggleDrawer(e.type===8?'career':'shift');
    }
  },
  template:`
    <div class="drawer-scroll scroll radio-log" :key="s.resolution?s.resolution.id:question?.id||0">
      <div v-if="s.resolution" class="answer-box">
        <span class="row accent"><glyph name="circle-check" :size="18"/>{{s.lesson?'Обучение пройдено':'Решение принято'}}</span>
        <h3>{{s.resolution.title}}</h3>
        <p>{{s.resolution.text}}</p>
        <choice-effects :effect="s.resolution.effect"/>
        <template v-if="s.lesson">
          <p>Оплата придёт после высадки. Пока такси в пути, можно брать другие заказы.</p>
          <button class="btn primary full" data-lesson-finish @click="lesson.exit()">К своей смене<glyph name="arrow-right" :size="17"/></button>
        </template>
        <button v-else class="btn primary full" @click="nextCase">{{s.attention?'Следующий запрос':'К заказам'}}<glyph name="arrow-right" :size="17"/></button>
      </div>
      <template v-if="hasRequest">
        <div class="radio-tickets" v-if="s.attention>1">
          <button v-for="o in s.questions" :key="o.id" :class="{active:o.id===question.id}" @click="s.focusCase=o.id">
            <portrait :person="o.context.person" :size="25"/>{{s.rider(o).name}}
          </button>
        </div>
        <div class="radio-case">
          <div v-if="s.lesson" class="lesson-last" role="status" tabindex="-1">
            <span class="lesson-count">Шаг 5 из 5</span>
            <h3>Выберите ответ Максу</h3>
            <p>Сравните затраты и реакцию Макса.<span v-if="!s.landscape"> Можно выбрать любой вариант.</span></p>
          </div>
          <div v-else class="question-heading">
            <span class="row"><i></i>{{s.playing?'До автоответа '+fmt.remaining(Math.ceil((question.decisionDue-s.game.tick)/s.speed)):'Ожидает решения · Пауза'}}</span>
            <button class="link" @click="s.openOrder(question.id)">№{{question.id}} <glyph name="arrow-up-right" :size="14"/></button>
          </div>
          <div class="conversation">
            <h3 class="story-heading">{{incident.title}}</h3>
            <div class="message passenger-msg">
              <portrait :person="question.context.person" :size="37"/>
              <div class="grow">
                <b>{{s.rider(question).name}}</b>
                <p>{{incident.passenger}}</p>
              </div>
            </div>
            <div class="message driver-msg">
              <img width="38" height="38" src="img/assist.svg" alt="">
              <div class="grow">
                <b>{{s.uniqueName(s.car(question.car))}} · Бортовой ИИ</b>
                <p>{{incident.car}}</p>
              </div>
            </div>
            <div class="situation-metrics">
              <span data-tip="Удовлетворённость"><glyph name="heart" :size="14"/>{{question.satisfaction}}%</span>
              <span data-tip="Заряд"><glyph name="battery-medium" :size="16"/>{{s.car(question.car).battery}}%</span>
              <span data-tip="До конца поездки"><glyph name="clock-3" :size="14"/>{{fmt.min(question.finish-s.game.tick)}}</span>
            </div>
          </div>
          <div class="decisions">
            <p class="question-label">Ваше решение</p>
            <div class="choices-radio">
              <button v-for="(choice,i) in incident.choices" :key="i" :data-answer="i"
                      :disabled="s.game.cash+choice.effect.cash<0||s.busy" @click="reply(i)">
                <span class="grow"><b>{{choice.label}}</b><choice-effects :effect="choice.effect"/>
                <small v-if="s.game.cash+choice.effect.cash<0">Недостаточно денег</small></span>
                <glyph name="chevron-right" :size="16"/>
              </button>
            </div>
            <div v-if="!s.lesson" class="auto-explain"><glyph name="bot" :size="17"/>
              <span>{{s.playing?'Когда время истечёт, решение примет машина.':'Если запустить время, бортовой ИИ ответит сам через '+fmt.remaining(Math.ceil((question.decisionDue-s.game.tick)/s.speed))+' при '+s.speed+'×.'}}</span>
            </div>
          </div>
        </div>
      </template>
      <div class="log-archive" v-if="!s.lesson">
        <div class="spread">
          <h3>{{linked?'Заказ №'+s.focusCase:'Журнал смены'}}</h3>
          <button class="link" v-if="linked" @click="s.focusCase=0;filter=0">Все события</button>
        </div>
        <div class="segments">
          <button v-for="(name,i) in ['Все','Запросы','Машины','Заказы']" :key="name" :class="{active:filter===i}" @click="filter=i">{{name}}</button>
        </div>
        <div class="timeline">
          <button v-for="e in log" :key="e.id" class="timeline-entry" @click="openEntry(e)">
            <span class="event-icon" :class="'event-'+e.type"><glyph :name="labels.eventIcon[e.type]" :size="16"/></span>
            <span class="grow">
              <span class="spread"><b>{{e.title}}</b><time>{{fmt.time(e.tick)}}</time></span>
              <span class="event-text">{{e.text}}</span>
            </span>
          </button>
        </div>
        <empty-view v-if="!log.length" icon="radio" heading="Пока тихо" text="Здесь появятся сообщения по ходу смены."/>
      </div>
    </div>`
};
OrbitComponents['switch-pref']={
  props:['label','setting','note','icon'],
  methods:{
    async change(){
      const value=!s.prefs[this.setting];
      if(this.setting==='sound'&&value)sound.unlock();
      const saved=await s.pref(this.setting,value);
      if(saved&&this.setting==='sound'&&value)sound.play('tap',s.prefs);
    }
  },
  template:`
    <button class="pref-row" :data-setting="setting" role="switch" :aria-checked="s.prefs[setting]" @click="change">
      <glyph :name="icon" :size="18"/><span class="grow"><b>{{label}}</b><small v-if="note">{{note}}</small></span>
      <span class="switch" :class="{on:s.prefs[setting]}"><i></i></span>
    </button>`
};
OrbitComponents['preferences-view']={
  data:()=>({volume:s.prefs.volume}),
  methods:{
    newGame(){
      s.ask('Начать заново?', 'Текущий автосейв будет заменён. Ручная копия останется доступна для загрузки.',
        async()=>{if(await s.send('new'))s.notify('Новая смена готова','check')},'Новая игра',true);
    },
    load(){
      const m=s.packet.manual;
      if(!m)return;
      s.ask('Загрузить ручную копию?', 'Смена '+m.shift+' · '+fmt.time(m.tick)+' · '+fmt.money(m.cash)+'. Прогресс после этой точки будет заменён.',
        async()=>{if(await s.send('load'))s.notify('Игра восстановлена','folder-open')},'Загрузить');
    },
    async volumeChange(){
      if(await s.pref('volume',Number(this.volume))) sound.play('tap',s.prefs);
    }
  },
  template:`
    <div class="drawer-scroll scroll settings-scroll">
      <lesson-entry/>
      <h4>Оформление</h4>
      <div class="segments theme-choices">
        <button v-for="([key,icon,title]) in [['light','sun','Светлая'],['dark','moon','Тёмная'],['system','monitor','Авто']]"
            :key="key" :data-theme-choice="key" :data-tip="key==='system'?'Как в системе':title"
            :class="{active:s.prefs.theme===key}" @click="s.pref('theme',key)">
          <glyph :name="icon" :size="15"/>{{title}}
        </button>
      </div>
      <div class="pref-pair">
        <label>Масштаб</label><div class="segments scale-choices">
          <button v-for="n in [90,100,110,120]" :key="n" :class="{active:s.prefs.scale===n}" @click="s.pref('scale',n)">{{n}}%</button>
        </div>
      </div>
      <small v-if="s.scale*100+0.1<s.prefs.scale">В этом окне элементы помещаются при {{Math.floor(s.scale*100)}}%. Увеличьте окно для масштаба {{s.prefs.scale}}%.</small>
      <div class="pref-pair">
        <label>Графика</label><div class="segments">
          <button :class="{active:s.prefs.graphics==='high'}" @click="s.pref('graphics','high')">Детально</button>
          <button :class="{active:s.prefs.graphics==='low'}" data-tip="Карта 1× без плавных переходов" @click="s.pref('graphics','low')">Экономно</button>
        </div>
      </div>
      <switch-pref icon="wind" label="Анимации" setting="motion" :note="s.prefs.graphics==='low'?'Отключены в экономном режиме':''"/>
      <div class="divider"></div>
      <h4>Звук</h4>
      <switch-pref icon="volume-2" label="Звуки событий" setting="sound"/>
      <label class="volume-row">
        <glyph name="volume-1" :size="17"/>
        <input aria-label="Громкость" type="range" min="0" max="100" step="1" v-model.number="volume" @change="volumeChange" :disabled="!s.prefs.sound">
        <span class="num">{{volume}}%</span>
      </label>
      <div class="divider"></div>
      <h4>Смена</h4>
      <div class="pref-pair">
        <label>Скорость</label><div class="segments">
          <button v-for="n in [1,2,4]" :key="n" :class="{active:s.speed===n}" @click="s.speedTo(n)">{{n}}×</button>
        </div>
      </div>
      <switch-pref icon="messages-square" label="Пауза при запросе" setting="pauseOnMessage" note="Чтобы успеть прочитать диалог"/>
      <switch-pref icon="pause" label="Пауза в фоне" setting="autoPause" note="Когда вы покидаете окно"/>
      <div class="divider"></div>
      <h4>Сохранения</h4>
      <p class="save-hint">{{!s.packet.persistent?'Временная сессия. Копии действуют до выхода.':s.browser?'Автосохранение и ручная копия хранятся в этом браузере для этого сайта.':'Автосохранение включено. Ручная копия хранится отдельно.'}}</p>
      <div v-if="s.packet.warning" class="warning-banner">{{s.packet.warning}}</div>
      <button class="pref-row" @click="s.save()" data-action="save">
        <glyph name="save"/><span class="grow"><b>Сохранить игру</b>
        <small v-if="s.packet.manual">Заменить ручную копию</small></span><kbd v-if="!s.handheld">{{s.modifier}} S</kbd>
      </button>
      <button class="pref-row" data-action="load" :disabled="!s.packet.manual" @click="load">
        <glyph name="folder-open"/><span class="grow"><b>Загрузить копию</b>
          <small v-if="s.packet.manual">Смена {{s.packet.manual.shift}} · {{fmt.time(s.packet.manual.tick)}} · {{fmt.money(s.packet.manual.cash)}}</small>
          <small v-else>Ручной копии пока нет</small>
        </span><glyph name="chevron-right" :size="16"/>
      </button>
      <button class="pref-row" data-action="new" @click="newGame">
        <glyph name="rotate-ccw"/><span class="grow"><b>Новая игра</b></span><glyph name="chevron-right" :size="16"/>
      </button>
      <div class="divider"></div>
      <button class="pref-row" @click="s.drawer='help'">
        <glyph name="circle-help"/><span class="grow"><b>Как играть и клавиши</b></span><kbd>?</kbd>
      </button>
      <small class="version">Orbit 1.0 · Автономный режим</small>
    </div>`
};
OrbitComponents['career-view']={
  computed:{
    level(){return s.catalog.levels[s.level-1]},
    met(){return s.game.memory.filter(m=>m.rides).length},
    next(){return s.catalog.levels[s.level]},
    progress(){return this.next?100*(s.game.xp-this.level.xp)/(this.next.xp-this.level.xp):100}
  },
  methods:{
    unlocks(i){
      const cars=s.catalog.models.filter(m=>m.level===i).map(m=>m.name);
      const n=s.catalog.people.filter(p=>p.level===i).length;
      const k=s.catalog.places.filter(p=>p.level===i).length;
      return [cars.join(', '),fmt.unit(n,['пассажир','пассажира','пассажиров']),fmt.unit(k,['адрес','адреса','адресов'])].filter(Boolean).join(' · ');
    }
  },
  template:`
    <div class="drawer-scroll scroll career">
      <div class="profile-cover">
        <img src="img/assist.svg" alt="" width="90">
        <h2>{{level.name}}</h2>
        <p>ИИ-диспетчер · Уровень {{s.level}}</p>
        <div class="spread"><b class="accent">{{fmt.number(s.game.xp)}} XP</b><span>{{next?fmt.number(next.xp)+' XP':'Высший уровень'}}</span></div>
        <gauge-bar :value="progress"/>
      </div>
      <button class="contacts-link" @click="s.openRider()">
        <span class="face-group"><portrait v-for="i in [0,1,2]" :key="i" :person="i" :size="32"/></span>
        <span class="grow"><b>Пассажиры</b><small>Уже ездили · {{met}} из {{s.catalog.people.length}}</small></span>
        <glyph name="chevron-right" :size="17"/>
      </button>
      <div class="rating-explainer">
        <div class="spread"><h3>Рейтинг службы</h3><span class="row"><glyph name="star" :size="17" class="gold" filled/>{{fmt.score(s.game.rating)}}</span></div>
        <p>Поездки и отмены меняют рейтинг. Довольные клиенты оставляют больше чаевых при рейтинге от 4,50 и ещё больше от 4,80.</p>
      </div>
      <h3>Развитие службы</h3>
      <p>Выполняйте заказы, отвечайте пассажирам и закрывайте цели смены, чтобы получать опыт.</p>
      <div class="level-road">
        <div v-for="(item,i) in s.catalog.levels" :key="i" class="level-row" :class="{reached:s.level>i}">
          <span class="level-number">{{i+1}}</span><div class="grow">
            <div class="spread"><b>{{item.name}}</b><small>{{item.xp}} XP</small></div>
            <p>{{unlocks(i+1)}}</p>
          </div>
        </div>
      </div>
      <button class="btn muted full" @click="s.navigate('fleet');s.fleetTab='shop'">Каталог автомобилей<glyph name="arrow-right" :size="16"/></button>
    </div>`
};
OrbitComponents['shift-view']={
  template:`
    <div class="drawer-scroll scroll shift-panel">
      <div class="shift-summary">
        <div class="spread"><strong>{{fmt.time(s.game.tick)}}</strong>
          <button v-if="!s.game.done" class="btn inline muted" @click="s.togglePlay()">
            <glyph :name="s.playing?'pause':'play'" :size="14" filled/>{{s.playing?'Пауза':'Запустить'}}
          </button>
        </div>
        <gauge-bar :value="100*s.game.tick/s.catalog.shiftTicks"/>
        <div class="spread"><small>18:00</small><small>22:00</small></div>
        <p>1 секунда при 1× равна 30 игровым секундам. После 22:00 машины довезут пассажиров.</p>
      </div>
      <shift-goal :report="s.game.report"/>
      <div class="city-event">
        <div class="row"><glyph name="activity" :size="19" class="accent"/><b>{{s.detail.event.title}}</b></div>
        <p>{{s.detail.event.description}}</p>
      </div>
      <div class="ledger">
        <div class="spread"><span>Выполнено заказов</span><b>{{s.goal.rides}}</b></div>
        <div class="spread"><span>Свободно машин</span><b>{{s.free.length}} из {{s.game.cars.length}}</b></div>
        <div class="spread"><span>Доходы</span><b>{{fmt.money(fmt.income(s.goal))}}</b></div>
        <div class="spread"><span>Расходы</span><b>{{fmt.money(fmt.expenses(s.goal))}}</b></div>
      </div>
      <button class="btn full muted" @click="s.navigate('stats')">Подробный отчёт<glyph name="arrow-right" :size="17"/></button>
      <button class="btn full primary" v-if="s.game.done" @click="s.send('nextShift')">Следующая смена</button>
      <button class="btn full muted" v-else-if="!s.game.closing" @click="s.closeShift()">Завершить смену</button>
      <button class="link help-link" @click="s.drawer='help'"><glyph name="circle-help" :size="16"/>Как играть</button>
    </div>`
};
OrbitComponents['help-view']={
  data:()=>({keys:[
    ['Пробел','Старт и пауза'],['1 · 2 · 4','Скорость времени'],['↑ · ↓','Выбрать заказ'],['Enter','Назначить выбранное авто'],
    ['D · F','Карта и автопарк'],['E · A','События и аналитика'],['T','Переключить тему'],
    [s.modifier+' S','Сохранить игру'],[s.modifier+' ,','Открыть настройки'],[s.modifier+' − / +','Масштаб интерфейса'],[s.modifier+' 0','Масштаб 100%'],['Esc','Закрыть панель']
  ]}),
  template:`
    <div class="drawer-scroll scroll guide">
      <lesson-entry/>
      <h3>Вы — диспетчер Orbit</h3>
      <p>До 22:00 управляйте парком роботакси и выполните цель смены. Нажмите на часы над картой, чтобы узнать план и обстановку в городе.</p>
      <h4>1. Назначьте машину</h4>
      <p>Таймер показывает, сколько времени осталось на принятие заявки при выбранной скорости. Сравните тариф, пожелания, подачу и заряд. Сердце показывает прогноз удовлетворённости.</p>
      <p>Первое назначение запустит часы. Можно распределять заказы и на паузе. Перетаскивайте карту, меняйте масштаб кнопками «+» и «−» и выбирайте авто прямо на дороге.</p>
      <p>Нажмите на имя пассажира в деталях заказа. В его профиле видны привычки, последняя оценка и решение из прошлой поездки.</p>
      <h4>2. Следите за эфиром</h4>
      <p>Бортовой ИИ попросит совета в разделе «События». На кнопках указаны затраты и влияние на поездку. При отключённой автопаузе машина примет своё решение, если вы не успеете.</p>
      <h4>3. Управляйте парком</h4>
      <p>Низкий класс снижает оплату. Бизнес особенно чувствителен к износу и грязи. Заряжайте и обслуживайте машины между заказами. Улучшения, новые модели, районы и пассажиры открываются с опытом.</p>
      <h4>4. Закройте смену</h4>
      <p>В «Аналитике» доступны доходы, расходы и кнопка досрочного завершения. Прогресс сохраняется автоматически. Для ручной контрольной точки откройте настройки.</p>
      <div class="divider"></div>
      <h3 v-if="!s.handheld">Клавиши</h3>
      <div v-if="!s.handheld" class="hotkeys"><div class="spread" v-for="[key,action] in keys" :key="key"><span>{{action}}</span><kbd>{{key}}</kbd></div></div>
      <button class="btn full muted" @click="s.drawer='settings'">Настройки</button>
    </div>`
};
OrbitComponents['people-view']={
  computed:{
    current(){return s.catalog.people[s.contact]},
    memory(){return s.game.memory[s.contact]},
    encounter(){return s.detail.encounters[s.contact]},
    directory(){
      return s.catalog.people.map((person,id)=>({
        person,id,unlocked:person.level<=s.level,
        trips:s.game.memory[id].rides,order:s.game.orders.find(o=>o.context.person===id)
      }));
    },
    unlocked(){return this.directory.filter(d=>d.unlocked)},
    recent(){
      return s.game.records.filter(r=>r.order.context.person===s.contact).reverse();
    },
    openOrder(){return this.directory[s.contact].order}
  },
  template:`
    <div v-if="current" class="drawer-scroll scroll traveler" :key="s.contact">
      <button class="link back" @click="s.contact=-1"><glyph name="chevron-left" :size="16"/>Все пассажиры</button>
      <div class="profile-cover">
        <portrait :person="s.contact" :size="92"/>
        <h2>{{current.name}}</h2>
        <p>{{current.archetype}}</p>
        <div class="row traveler-rating">
          <tariff :tier="current.tier"/>
          <span class="row"><glyph name="star" class="gold" :size="14" filled/>{{fmt.score(current.rating)}}</span>
        </div>
      </div>
      <div class="stack">
        <div class="spread"><b>Обычная подача</b><span>до {{current.patience}} мин</span></div>
        <div class="row">
          <span class="tag" v-for="w in current.wishes" :key="w"><glyph :name="labels.wishIcon[w]" :size="15"/>{{labels.wishes[w]}}</span>
        </div>
        <button class="btn primary full" v-if="openOrder" @click="s.openOrder(openOrder.id)">
          К заказу №{{openOrder.id}} <glyph name="arrow-right" :size="17"/>
        </button>
      </div>
      <div class="divider"></div>
      <h3>История с Orbit</h3>
      <div v-if="memory.rides" class="stack">
        <div class="spread"><p>Поездок с нами</p><b>{{memory.rides}}</b></div>
        <div class="spread"><p>Последняя оценка</p>
          <b class="row"><glyph name="star" class="gold" :size="15" filled/>{{fmt.score(memory.lastScore)}}</b>
        </div>
        <div class="answer-box" v-if="encounter">
          <small>Последний разговор</small>
          <h4>{{encounter.title}}</h4>
          <div class="row accent"><glyph name="messages-square" :size="15"/>{{encounter.decision}}</div>
          <p>{{encounter.outcome}}</p>
        </div>
      </div>
      <p v-else>Первой совместной поездки ещё не было.</p>
      <template v-if="recent.length">
        <div class="divider"></div><h3>За эту смену</h3>
        <button v-for="r in recent" :key="r.order.id" class="directory-row" @click="s.openOrder(r.order.id)">
          <span class="grow"><b>№{{r.order.id}} · {{labels.outcome[r.outcome]}}</b>
            <small class="ellipsis">{{s.place(r.order.from)}} → {{s.place(r.order.to)}}</small></span>
          <glyph name="chevron-right" :size="16"/>
        </button>
      </template>
    </div>
    <div v-else class="drawer-scroll scroll directory">
      <div class="spread">
        <button class="link back" @click="s.drawer='career'"><glyph name="chevron-left" :size="16"/>Профиль ИИ</button>
        <small>Доступно {{unlocked.length}} из {{directory.length}}</small>
      </div>
      <button v-for="{id,person,unlocked,trips,order} in directory" :key="id" class="directory-row"
              @click="s.contact=id" :disabled="!unlocked">
        <portrait v-if="unlocked" :person="id" :size="41"/>
        <span v-else class="contact-locked"><glyph name="lock" :size="17"/></span>
        <span class="grow">
          <b>{{unlocked?person.name:'Уровень '+person.level}}</b>
          <small>{{person.archetype}}</small>
        </span>
        <span v-if="order" class="accent">№{{order.id}}</span>
        <span v-else-if="trips" class="rider-score"><glyph name="star" class="gold" :size="13" filled/>{{fmt.score(s.game.memory[id].lastScore)}}</span>
        <glyph v-if="unlocked" name="chevron-right" :size="16"/>
      </button>
    </div>`
};
