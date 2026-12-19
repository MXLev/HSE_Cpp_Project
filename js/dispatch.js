'use strict';

OrbitComponents['time-controls'] = {
  template:`
    <div class="time-controls panel" role="group" aria-label="Управление сменой">
      <button class="shift-link" @click="s.toggleDrawer('shift')" data-tip="План и условия смены">
        <span class="shift-label">Смена {{s.game.shift}}</span>
        <span class="clock num"><glyph name="clock-3" :size="16"/>{{fmt.time(s.game.tick)}}</span>
      </button>
      <span class="cut"></span>
      <button v-if="!s.game.done" class="play" @click="s.togglePlay()"
              :aria-label="s.playing?'Пауза':'Запустить время'" :data-tip="s.playing?'Пауза · Пробел':'Запустить время · Пробел'">
        <glyph :name="s.playing?'pause':'play'" :size="16" filled :weight="2.4"/>
      </button>
      <template v-if="!s.game.done">
        <button class="speed" v-for="k in [1,2,4]" :key="k" :class="{active:s.speed===k}" :aria-pressed="s.speed===k"
                :data-speed="k" @click="s.lesson?lesson.advance('speed'):s.speedTo(k)" :data-tip="'Скорость симуляции ×'+k">{{k}}×</button>
      </template>
      <button v-else class="link final-link" @click="s.navigate('stats')">Итоги <glyph name="arrow-right" :size="15"/></button>
    </div>`
};
OrbitComponents['order-time'] = {
  props:['order'],
  computed:{
    seconds(){return Math.ceil((this.order.expires-s.game.tick)/s.speed)}
  },
  template:`
    <span class="wait num" :class="{hurry:seconds<=10}" data-tip="До конца приёма на выбранной скорости">
      <glyph name="timer" :size="14"/>{{fmt.remaining(seconds)}}
    </span>`
};
OrbitComponents['order-queue'] = {
  watch:{
    's.inspect'(){this.revealSelected()},
    's.handheld'(){this.revealSelected()},
    's.landscape'(){this.revealSelected()}
  },
  computed:{
    tabCounts(){return [s.waiting.length,s.active.length,s.game.records.length]},
    empty(){
      if(s.filter!==-1) return ['list-filter','Совпадений нет','Снимите фильтр, чтобы увидеть все тарифы.'];
      if(s.tab===2) return ['history','Здесь будет история','Завершённые, отменённые и пропущенные заказы за эту смену.'];
      if(s.tab===1) return ['route','Активных поездок нет','Назначьте машину на новый заказ, чтобы следить за ней на карте.'];
      if(s.game.closing) return ['flag','Приём завершён',s.game.done?'Откройте итоги смены.':'Машины заканчивают поездки.'];
      return ['inbox','Очередь пуста',s.playing?'Скоро поступят новые заказы.':'Запустите часы, чтобы получить новые заказы.'];
    }
  },
  methods:{
    revealSelected(){
      if(s.handheld&&!s.inspect)this.$nextTick(()=>{
        this.$el.querySelector('.order-card[aria-pressed=true]')?.scrollIntoView?.({block:'nearest'});
      });
    },
    record(o){return s.game.records.find(r=>r.order.id===o.id)},
    setFilter(i){s.filter=i;s.select(s.shown[0]?.id,!s.handheld)},
    sortBy(i){s.sort=i;s.pop=''},
    newCount(tier){
      if(tier===-1)return this.tabCounts[s.tab];
      const orders=s.tab===2?s.game.records.map(r=>r.order):s.tab?s.active:s.waiting;
      return orders.filter(o=>o.tier===tier).length;
    }
  },
  template:`
    <section class="queue panel" :class="{reduced:s.shown.length<4}" aria-label="Список заказов">
      <div class="queue-head">
        <div class="spread">
          <h2>Заказы</h2>
          <button v-if="!s.lesson" class="lesson-quick" data-lesson-start @click="lesson.begin()" :disabled="s.lessonLoading">
            <img src="img/assist.svg" width="25" height="25" alt="">Обучение
          </button>
          <div class="filter-anchor" data-menu>
            <button class="icon-btn filter-btn" :class="{active:s.pop==='filters'||s.sort||s.filter!==-1}" aria-label="Фильтр и сортировка"
                    data-tip="Фильтр и сортировка" @click="s.togglePop('filters')"><glyph name="sliders-horizontal" :size="19"/></button>
            <div class="pop filter-pop" v-if="s.pop==='filters'">
              <p>Тариф</p>
              <button v-for="i in [-1,0,1,2]" :key="i" :class="{active:s.filter===i}" @click="setFilter(i)">
                <span v-if="i<0">Все тарифы</span><tariff v-else :tier="i"/>
                <glyph name="check" :size="15" v-if="s.filter===i"/><small v-else>{{newCount(i)}}</small>
              </button>
              <div class="divider"></div>
              <p>Сортировка</p>
              <button v-for="(label,i) in ['По очереди','Сначала дорогие',s.tab===2?'По времени':'Сначала срочные','Сначала короткие']"
                      :key="label" :class="{active:s.sort===i}" @click="sortBy(i)">
                {{label}} <glyph name="check" :size="15" v-if="s.sort===i"/>
              </button>
            </div>
          </div>
        </div>
        <div class="order-tabs segments" aria-label="Состояние заказа">
          <button v-for="(label,i) in labels.tabs" :key="label" class="order-tab" :class="{active:s.tab===i}"
                  :aria-pressed="s.tab===i" @click="s.setTab(i)">
            {{label}}<span v-if="i<2" class="tab-count">{{tabCounts[i]}}</span>
          </button>
        </div>
        <button v-if="s.filter!==-1" class="reset-filter" @click="setFilter(-1)">
          <tariff :tier="s.filter"/><glyph name="x" :size="13"/>
        </button>
      </div>
      <div :key="s.tab+'-'+s.filter" class="queue-list scroll" :class="{four:s.shown.length===4,filtered:s.filter!==-1}">
        <button v-for="o in s.shown" :key="o.id" class="order-card" :class="{selected:s.inspect&&s.order?.id===o.id,pending:o.decisionDue>=0&&s.tab===1}"
                :aria-pressed="(s.handheld||s.inspect)&&s.order?.id===o.id" :data-order="o.id"
                @click="s.lesson?lesson.advance('order'):s.select(o.id)">
          <span class="card-name">
            <portrait :person="o.context.person"/>
            <span class="card-person grow"><strong class="ellipsis">{{s.rider(o).name}}</strong><tariff :tier="o.tier"/></span>
            <span class="fare-col">
              <b class="fare">{{fmt.money(s.tab===2 ? record(o).paid+record(o).tip:o.price)}}</b>
              <order-time v-if="s.tab===0" :order="o"/>
              <span v-else-if="s.tab===1" class="wait" :class="{hurry:o.decisionDue>=0}">
                <glyph :name="o.decisionDue>=0?'messages-square':'car-front'" :size="14"/>
                {{o.decisionDue>=0?'Вопрос':s.uniqueName(s.car(o.car))}}
              </span>
              <span v-else class="wait" :class="{delivered:record(o).outcome===0}">{{labels.outcome[record(o).outcome]}}</span>
            </span>
          </span>
          <span class="address-lines">
            <span class="path-marker" aria-hidden="true"><i></i><i></i></span>
            <span class="ellipsis">{{s.place(o.from)}}</span>
            <span class="ellipsis">{{s.place(o.to)}}</span>
          </span>
        </button>
        <empty-view v-if="!s.shown.length" :icon="empty[0]" :heading="empty[1]" :text="empty[2]">
          <button v-if="s.filter!==-1" class="btn muted" @click="setFilter(-1)">Показать все</button>
          <button v-else-if="s.game.done" class="btn primary" @click="s.navigate('stats')">Итоги смены</button>
          <button v-else-if="s.tab===1&&s.waiting.length" class="btn muted" @click="s.setTab(0)">К новым заказам</button>
          <button v-else-if="!s.playing && !s.tab" class="btn soft" @click="s.togglePlay()"><glyph name="play" :size="15"/>Запустить</button>
        </empty-view>
      </div>
      <div v-if="s.shown.length<4" class="queue-footer">
        <button class="spread availability" @click="s.navigate('fleet')" data-tip="Проверить парк">
          <span class="row"><glyph name="car-front" :size="16"/>Свободно</span>
          <b class="row" :class="s.free.length?'accent':'amber'">{{s.free.length}} из {{s.game.cars.length}}<glyph name="chevron-right" :size="14"/></b>
        </button>
        <button class="queue-plan" @click="s.toggleDrawer('shift')" :data-tip="s.goal.goal+' · Премия '+fmt.money(s.goal.reward)">
          <span class="spread"><span class="row"><glyph name="target" :size="16"/>Цель смены</span>
            <b>{{fmt.goal(s.goal,s.goal.progress)}} / {{fmt.goal(s.goal,s.goal.target)}}</b>
          </span>
          <gauge-bar :value="100*s.goal.progress/s.goal.target"/>
        </button>
      </div>
    </section>`
};
OrbitComponents['choice-card'] = {
  props:['car'],
  computed:{
    selected(){return this.car.id===s.chosenCar?.id},
    q(){return s.orderInfo.quotes[this.car.id]},
    classId(){return s.catalog.models[this.car.model].tier},
    tooltip(){
      if(this.q.error)return this.q.error;
      const lines=[s.uniqueName(this.car)+' · '+labels.tier[s.catalog.models[this.car.model].tier],
        'Прогноз '+this.q.satisfaction+'% · Расход '+this.q.energy+'%',
        'Чистота '+this.car.clean+'% · Комфорт '+s.carInfo(this.car).comfort+'%'];
      return lines.concat(this.q.risks).join('\n');
    }
  },
  template:`
    <button class="choice-card" :aria-pressed="selected" :class="{selected,unavailable:q.error}"
            :data-tip="tooltip" :data-car="car.id" @click="s.lesson?lesson.advance('car'):s.chooseCar(car.id)">
      <vehicle-image :model="car.model"/>
      <span class="vehicle-caption grow">
        <span class="spread"><b class="ellipsis">{{s.uniqueName(car)}}</b>
          <span class="pickup" :class="{late:q.pickup>s.order.promised||q.error}">
            <glyph v-if="q.risks.length" name="triangle-alert" :size="13"/>
            {{q.error?'Разряжена':fmt.min(q.pickup)}}
          </span>
        </span>
        <span class="car-numbers">
          <span :class="car.battery<40?'amber':'positive'" :data-tip="'Заряд · на заказ нужно '+q.energy+'%'">
            <glyph name="battery-medium" :size="17" :weight="2"/>{{car.battery}}%
          </span>
          <span data-tip="Техническое состояние"><glyph name="wrench" :size="14"/>{{car.health}}%</span>
          <tariff v-if="s.allCars" :tier="classId"/>
          <glyph v-else-if="classId!==s.order.tier" :class="'tier-'+classId" :name="labels.tierIcon[classId]"
                 :size="14" :data-tip="'Класс машины · '+labels.tier[classId]"/>
        </span>
      </span>
      <span class="radio-tick"><glyph v-if="selected" name="check" :size="13" :weight="3.1"/></span>
    </button>`
};
OrbitComponents['order-inspector'] = {
  computed:{
    o(){return s.order},
    info(){return s.orderInfo},
    car(){return s.chosenCar},
    rows(){
      if(s.allCars)return s.candidates;
      const top=s.candidates.slice(0,3);
      if(this.car&&!top.some(c=>c.id===this.car.id))top[2]=this.car;
      return top;
    },
    warning(){return s.quote?.error||s.quote?.risks.join(' · ')},
    riderInfo(){
      const m=this.o.context.memory;
      const lines=[s.passenger.archetype];
      if(m.rides) lines.push('Поездок с нами · '+m.rides,'Последняя оценка · '+fmt.score(m.lastScore));
      lines.push('Ждёт подачу до '+fmt.min(this.o.promised));
      return lines.join('\n');
    },
    step(){return s.game.tick<this.o.pickup?'Подача':'В пути'}
  },
  watch:{
    's.allCars'(expanded){
      this.$nextTick(()=>{
        const el=this.$refs.body;
        if(!el || !this.$refs.options)return;
        const top=expanded?this.$refs.options.offsetTop-el.offsetTop:0;
        el.scrollTo({top,behavior:s.motion?'smooth':'auto'});
      });
    }
  },
  template:`
    <section class="inspector panel" :class="{assigned:s.tab===1,previous:s.tab===2}" :key="o.id" aria-label="Детали заказа">
      <div class="inspector-head spread">
        <h2>Заказ <span>№{{o.id}}</span></h2>
        <order-time v-if="s.handheld&&s.tab===0" :order="o"/>
        <button :class="s.handheld?'link':'icon-btn'" @click="s.inspect=false" :aria-label="s.handheld?'Все заказы':'Скрыть детали'" data-tip="Скрыть · Esc"><span v-if="s.handheld">Все заказы</span><glyph name="x" :size="20"/></button>
      </div>
      <div class="inspector-scroll scroll" :class="{expanded:s.allCars,alerted:warning}" ref="body">
        <div class="passenger-section">
          <button class="rider-line" :data-tip="riderInfo" @click="s.openRider(o.context.person)"
                  :aria-label="'Профиль пассажира · '+s.passenger.name">
            <portrait :person="o.context.person" :size="54"/>
            <span class="grow">
              <span class="row"><b>{{s.passenger.name}}</b><span class="rider-score"><glyph name="star" :size="13" filled/>{{fmt.score(s.passenger.rating)}}</span><glyph class="rider-more" name="chevron-right" :size="14"/></span>
              <span class="row"><tariff :tier="o.tier"/><small class="visit" v-if="o.context.memory.rides">Поездок · {{o.context.memory.rides}}</small></span>
            </span>
            <strong class="detail-price">{{fmt.money(o.price)}}</strong>
          </button>
          <div v-if="s.handheld && s.tab===0" class="address-lines">
            <span class="path-marker" aria-hidden="true"><i></i><i></i></span>
            <span>{{s.place(o.from)}}</span><span>{{s.place(o.to)}}</span>
          </div>
          <div class="quote" v-if="info">{{info.line}}</div>
          <div class="wish-line">
            <span v-for="wish in s.passenger.wishes" :key="wish" class="tag" :data-tip="'Пожелание · '+labels.wishes[wish]">
              <glyph :name="labels.wishIcon[wish]" :size="15"/>{{labels.wishes[wish]}}
            </span>
          </div>
          <div v-if="o.unusual" class="circumstance"><glyph name="info" :size="15"/>{{o.unusual}}</div>
        </div>
        <div class="inspector-divider"></div>
        <template v-if="s.tab===0">
          <div class="chooser-label spread" ref="options">
            <h3>Выберите авто</h3>
            <button v-if="s.allCars||s.candidates.length>3" class="link" @click="s.allCars=!s.allCars">
              {{s.allCars?'Свернуть':'Все '+s.candidates.length}}<glyph :name="s.allCars?'chevron-up':'chevron-right'" :size="15"/>
            </button>
          </div>
          <div v-if="rows.length" class="choices">
            <choice-card v-for="c in rows" :key="c.id" :car="c"/>
          </div>
          <empty-view v-else icon="car-front" heading="Все машины заняты" text="Ускорьте время или проверьте состояние парка.">
            <button class="link" @click="s.navigate('fleet')">К автопарку <glyph name="arrow-right" :size="15"/></button>
          </empty-view>
          <div v-if="rows.length && !s.allCars" class="forecast" :data-tip="'Пассажир готов ждать '+fmt.min(o.promised)+'. Прогноз учитывает тариф, время подачи, состояние и оснащение авто.'">
            <span><glyph name="clock-3" :size="14"/>Подача до {{fmt.min(o.promised)}}</span>
            <span v-if="s.handheld"><glyph name="battery-medium" :size="15"/>Расход {{s.quote.energy}}%</span>
            <span :class="s.quote.satisfaction>=88?'positive':'amber'"><glyph name="heart" :size="14"/>{{s.quote.satisfaction}}%</span>
          </div>
        </template>
        <template v-else>
          <div class="route-info">
            <div class="address-lines"><span class="path-marker"><i></i><i></i></span>
              <span>{{s.place(o.from)}}</span><span>{{s.place(o.to)}}</span>
            </div>
            <div class="journey-meta">
              <span><glyph name="route" :size="16"/>{{fmt.km(s.route(o).meters)}}</span>
              <span><glyph name="clock" :size="15"/>{{fmt.min(o.duration)}}</span>
            </div>
          </div>
          <button v-if="car" class="assigned-car" @click="s.openCar(car.id)">
            <vehicle-image :model="car.model"/>
            <div class="grow"><b>{{s.uniqueName(car)}}</b>
              <car-status v-if="s.tab===1" :car="car"/><tariff v-else :tier="s.catalog.models[car.model].tier"/>
            </div><glyph name="chevron-right" :size="16"/>
          </button>
          <div v-if="s.tab===1" class="ongoing stack">
            <div class="spread"><b>{{step}}</b><span>{{fmt.min(car.until-s.game.tick)}} до {{s.game.tick<o.pickup?'посадки':'высадки'}}</span></div>
            <gauge-bar :value="100*(s.game.tick-car.since)/Math.max(1,car.until-car.since)"/>
            <div class="spread"><span>Удовлетворённость</span><b>{{o.satisfaction}}%</b></div>
            <div class="spread"><span>Расход заряда</span><b>{{o.energy}}%</b></div>
          </div>
          <div v-else class="completed-details stack">
            <div class="spread"><h3>{{labels.outcome[s.record.outcome]}}</h3>
              <b class="row" v-if="s.record.score"><glyph name="star" class="gold" :size="16" filled/>{{fmt.score(s.record.score)}}</b></div>
            <div v-if="s.record.paid" class="spread"><span>Оплата</span><b>{{fmt.money(s.record.paid)}}</b></div>
            <div v-if="s.record.tip" class="spread"><span>Чаевые</span><b>{{fmt.money(s.record.tip)}}</b></div>
            <div v-if="s.record.review" class="quote">{{s.record.review}}</div>
          </div>
        </template>
      </div>
      <div class="order-actions" :class="{warned:warning}" v-if="s.tab===0">
        <div v-if="warning" class="dispatch-warning"><glyph name="triangle-alert" :size="16"/><span>{{warning}}</span></div>
        <button class="btn big primary full dispatch-btn" :disabled="!s.quote||s.quote.error||s.busy" @click="s.lesson?lesson.advance('dispatch'):s.assign()"
                :data-tip="car?'Назначить '+s.uniqueName(car)+' · Enter':''">
          <span class="ellipsis">Назначить {{s.handheld&&car?s.uniqueName(car):'авто'}}</span> <glyph name="arrow-right" :size="20" :weight="2.2"/>
        </button>
        <button class="reject-btn" @click="s.cancelOrder(o)">Отклонить заказ</button>
      </div>
      <div v-else-if="s.tab===1" class="order-actions">
        <button class="btn big full" :class="o.decisionDue>=0?'primary':'muted'" @click="s.openRadio(o.id)">
          <glyph name="messages-square" :size="18"/>{{o.decisionDue>=0?'Ответить на запрос':'Лента событий'}}
        </button>
        <button class="reject-btn" @click="s.cancelOrder(o)">Отменить поездку</button>
      </div>
    </section>`
};
OrbitComponents['desk-view'] = {
  computed:{
    latest(){return s.representative},
    title(){return s.attention?'Требуется решение':this.latest?.title||'Связь с парком'},
    text(){return s.attention?s.detail.orders[s.questions[0].id].story.title:this.latest?.text||s.detail.event.description}
  },
  template:`
    <div class="desk" :class="{cleared:!s.inspect||!s.order}">
      <city-map/>
      <time-controls/>
      <order-queue/>
      <order-inspector v-if="s.inspect && s.order && !s.drawer" :key="s.order.id+'-'+s.tab"/>
      <button v-if="!s.lesson" class="radio-strip panel" :class="{alert:s.attention}" @click="s.toggleDrawer('radio')" data-tip="Открыть события · E">
        <span class="orbit-face"><img src="img/assist.svg" alt="" width="44"></span>
        <span class="grow"><b class="ellipsis">{{title}}</b><span>{{text}}</span></span>
        <glyph :name="s.attention?'message-circle-more':'chevron-right'" :size="18"/>
      </button>
    </div>`
};
