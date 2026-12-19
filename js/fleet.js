'use strict';

OrbitComponents['metric-row']={
  props:['car','compact'],
  computed:{
    stats(){
      const c=this.car;
      const list=[
        ['battery-medium','Заряд',c.battery,c.battery<20?'var(--pink)':c.battery<40?'var(--warn)':'var(--accent)'],
        ['wrench','Состояние',c.health,c.health<40?'var(--pink)':c.health<72?'var(--warn)':'var(--blue)'],
        ['sparkles','Чистота',c.clean,c.clean<45?'var(--warn)':'var(--violet)']
      ];
      if(!this.compact)list.push(['armchair','Комфорт',s.carInfo(c).comfort,'var(--gold)']);
      return list;
    }
  },
  template:`
    <span class="metrics" :class="{small:compact}">
      <span class="one-metric" v-for="[icon,title,value,color] in stats" :key="title" :data-tip="title+' · '+value+'%'">
        <span>{{title}}</span>
        <b><glyph :name="icon" :size="16" :style="{color}"/>{{value}}%</b>
        <gauge-bar :value="value" :color="color"/>
      </span>
    </span>`
};
OrbitComponents['fleet-view']={
  data:()=>({query:'',tier:-1,order:0,colors:mapArt.cars}),
  computed:{
    shop(){return s.fleetTab==='shop'},
    filtered(){
      const entries=this.shop?s.catalog.models.map((_,model)=>({id:model,model})):s.game.cars;
      const q=this.query.toLowerCase().trim();
      const items=entries.filter(c=>{
        const m=s.catalog.models[c.model];
        const text=[m.name,m.personality,labels.tier[m.tier],...m.specialty.map(w=>labels.wishes[w])];
        if(!this.shop) text.push(labels.status[c.status],fmt.pad(c.id),'№'+c.id);
        const status=s.fleetFilter;
        return (this.tier<0||m.tier===this.tier)&&(!q||text.join(' ').toLowerCase().includes(q))&&
          (this.shop||status===-1||(status===0&&!c.status)||(status===1&&(c.status===1||c.status===2))||
           (status===2&&(c.status>=3||c.battery<25||c.health<60||c.clean<60)));
      });
      if(!this.shop&&this.order>0){
        const by=['id','battery','health','clean','earned'][this.order];
        items.sort((a,b)=>this.order===4?b[by]-a[by]:a[by]-b[by]);
      }
      return items;
    }
  },
  methods:{
    clearFilters(){s.fleetFilter=-1;this.query='';this.tier=-1;this.order=0;s.pop=''},
    changeTab(id){s.fleetTab=id;this.clearFilters()},
    inspectModel(model){s.carId=model;s.drawer='model'},
    purchase(id){
      const m=s.catalog.models[id];
      if(s.detail.store[id].error)return;
      s.ask('Купить '+m.name+'?',labels.tier[m.tier]+' · '+m.personality+'. Машина поступит в парк с полным зарядом. После покупки останется '+fmt.money(s.game.cash-m.cost)+'.',
        async()=>{
          if(await s.send('purchase',{model:id})){
            this.changeTab('cars');s.openCar(s.game.cars.length);
            s.notify(m.name+' на линии','car-front');
          }
        },'Купить за '+fmt.money(m.cost));
    },
    goOrder(id){s.openOrder(id)}
  },
  template:`
    <section class="management fleet scroll">
      <div class="page-width">
        <div class="section-bar">
          <div class="row"><h1>Автопарк</h1><span class="total-badge">{{s.game.cars.length}}</span></div>
          <time-controls/>
        </div>
        <div class="fleet-toolbar">
          <div class="segments">
            <button :class="{active:!shop}" @click="changeTab('cars')">Мои машины</button>
            <button :class="{active:shop}" @click="changeTab('shop')"><glyph name="shopping-bag" :size="15"/>Каталог</button>
          </div>
          <span class="availability" v-if="!shop"><i></i>{{s.free.length}} из {{s.game.cars.length}} на линии</span>
          <span class="availability" v-else>Баланс {{fmt.money(s.game.cash)}}</span>
          <div class="grow"></div>
          <label class="search-input"><glyph name="search" :size="17"/>
            <input aria-label="Поиск машин" type="search" placeholder="Найти машину" v-model="query">
          </label>
          <div data-menu class="filter-anchor">
            <button class="btn muted" @click="s.togglePop('garage')" :class="{active:tier>=0||s.fleetFilter>=0||order}">
              <glyph name="sliders-horizontal" :size="17"/>Фильтры</button>
            <div class="pop garage-pop" v-if="s.pop==='garage'">
              <p>Тариф</p>
              <button v-for="i in [-1,0,1,2]" :key="i" :class="{active:tier===i}" @click="tier=i">
                {{i===-1?'Все тарифы':labels.tier[i]}}<glyph v-if="tier===i" name="check" :size="15"/></button>
              <template v-if="!shop">
                <div class="divider"></div><p>Состояние</p>
                <button v-for="i in [-1,0,1,2]" :key="i" :class="{active:s.fleetFilter===i}" @click="s.fleetFilter=i">
                  {{['Все машины','Свободные','На заказе','Сервис и уход'][i+1]}}<glyph v-if="s.fleetFilter===i" name="check" :size="15"/></button>
                <div class="divider"></div><p>Сначала</p>
                <button v-for="(label,i) in ['По номеру','Низкий заряд','Сильный износ','Грязный салон','Высокий доход']" :key="label"
                      :class="{active:order===i}" @click="order=i;s.pop=''">
                  {{label}}<glyph v-if="order===i" name="check" :size="15"/></button>
              </template>
              <div class="divider"></div><button @click="clearFilters">Сбросить всё<glyph name="rotate-ccw" :size="15"/></button>
            </div>
          </div>
        </div>
        <div class="garage-grid" v-if="filtered.length">
          <article class="garage-card surface" v-for="c in filtered" :key="(shop?'shop':'fleet')+c.id" :style="{'--model-tint':colors[c.model]}">
            <template v-if="!shop">
              <button class="garage-body" :data-vehicle="c.id" @click="s.openCar(c.id)" :aria-label="'Управление '+s.uniqueName(c)">
                <span class="spread">
                  <span class="garage-name"><strong>{{s.carName(c)}}</strong><span>№{{fmt.pad(c.id)}}</span></span>
                  <car-status :car="c"/>
                </span>
                <tariff :tier="s.catalog.models[c.model].tier"/>
                <span class="car-stage"><vehicle-image :model="c.model"/></span>
                <metric-row :car="c" :compact="true"/>
              </button>
              <div class="fleet-foot spread">
                <button class="fleet-job" v-if="c.order" @click="goOrder(c.order)"><glyph name="route" :size="16"/>№{{c.order}} · {{fmt.min(c.until-s.game.tick)}}</button>
                <span v-else-if="c.status>=3 && c.status<7" class="row"><glyph name="clock-3" :size="16"/>{{fmt.min(c.until-s.game.tick)}}</span>
                <span v-else class="ellipsis">{{s.catalog.models[c.model].personality}}</span>
                <button class="link" @click="s.openCar(c.id)">Управление <glyph name="chevron-right" :size="15"/></button>
              </div>
            </template>
            <template v-else>
              <div class="garage-body">
                <div class="spread">
                  <span class="garage-name"><strong>{{s.carName(c)}}</strong></span>
                  <tariff :tier="s.catalog.models[c.model].tier"/>
                </div>
                <span class="personality">{{s.catalog.models[c.model].personality}}</span>
                <span class="car-stage"><vehicle-image :model="c.model"/></span>
                <p class="bio">{{s.catalog.models[c.model].bio}}</p>
                <div class="specialties">
                  <span v-for="w in s.catalog.models[c.model].specialty" :key="w"><glyph :name="labels.wishIcon[w]" :size="14"/>{{labels.wishes[w]}}</span>
                </div>
                <div class="catalog-specs">
                  <span data-tip="Базовый комфорт"><glyph name="armchair" :size="16"/>{{s.catalog.models[c.model].comfort}}%</span>
                  <span data-tip="Скорость относительно базовой"><glyph name="gauge" :size="16"/>{{s.catalog.models[c.model].speed}}%</span>
                  <span data-tip="Расход относительно базового. Чем меньше, тем лучше"><glyph name="zap" :size="16"/>{{s.catalog.models[c.model].consumption}}%</span>
                </div>
              </div>
              <div class="fleet-foot spread">
                <b class="buy-cost">{{fmt.money(s.catalog.models[c.model].cost)}}</b>
                <span class="buy-disabled" v-if="s.detail.store[c.id].error">
                  <glyph name="lock-keyhole" :size="14"/>{{s.detail.store[c.id].error}}
                </span>
                <button v-else class="btn primary inline" @click="purchase(c.id)"><glyph name="plus" :size="16"/>Купить</button>
              </div>
            </template>
          </article>
        </div>
        <empty-view v-else icon="search" heading="Машины не найдены" text="Попробуйте другое название, номер или пожелание пассажира.">
          <button class="btn muted" @click="clearFilters">Очистить фильтры</button>
        </empty-view>
      </div>
    </section>`
};

OrbitComponents['car-details']={
  data:()=>({pane:0}),
  computed:{
    car(){return s.currentCar},
    info(){return s.carInfo(this.car)},
    model(){return s.catalog.models[this.car.model]},
    services(){return this.car.status===7?[3]:[0,1,2]},
    locationPeers(){return this.car.order?[]:s.game.cars.filter(c=>c.place===this.car.place&&!c.order)},
    statusTime(){return Math.max(0,this.car.until-s.game.tick)}
  },
  methods:{
    service(kind){
      const c=this.car, offer=this.info.service[kind];
      if(offer.error)return;
      const [label]=labels.service[kind];
      s.ask(label+' · '+s.uniqueName(c),'Стоимость '+fmt.money(offer.cost)+'. Машина будет недоступна '+fmt.min(offer.ticks)+'.',
        async()=>{if(await s.send('service',{car:c.id,kind}))s.notify(label+' · '+fmt.min(offer.ticks),labels.service[kind][1])},'Подтвердить');
    },
    upgrade(kind){
      const c=this.car,offer=this.info.upgrades[kind],next=c.upgrades[kind]+1;
      if(offer.error)return;
      s.ask(labels.upgrades[kind][0]+' · уровень '+next,labels.upgrades[kind][2]+'. Применяется сразу к '+s.uniqueName(c)+'.',
        async()=>{if(await s.send('upgrade',{car:c.id,kind}))s.notify('Улучшение установлено','check')},'Улучшить за '+fmt.money(offer.cost));
    }
  },
  template:`
    <div class="drawer-scroll car-details scroll" :key="car.id">
      <div class="spread"><tariff :tier="model.tier"/><car-status :car="car"/></div>
      <div class="car-stage" :style="{'--model-tint':s.detail.level?'var(--blue)':''}"><vehicle-image :model="car.model"/></div>
      <div class="spread"><h3>{{model.personality}}</h3><span class="dim">№{{fmt.pad(car.id)}}</span></div>
      <p class="bio">{{model.bio}}</p>
      <div class="specialties">
        <span v-for="w in model.specialty" :key="w"><glyph :name="labels.wishIcon[w]" :size="14"/>{{labels.wishes[w]}}</span>
      </div>
      <metric-row :car="car"/>
      <button v-if="car.order" class="service-progress" @click="s.openOrder(car.order)">
        <span class="spread"><b>Заказ №{{car.order}} · {{fmt.min(statusTime)}}</b><glyph name="arrow-up-right" :size="17"/></span>
        <gauge-bar :value="100*(s.game.tick-car.since)/Math.max(1,car.until-car.since)"/>
      </button>
      <div v-else-if="car.status>=3&&car.status<7" class="service-progress">
        <div class="spread"><b>{{labels.status[car.status]}} · {{fmt.min(statusTime)}}</b>
          <button class="link" v-if="!s.playing" @click="s.togglePlay()">Запустить</button></div>
        <gauge-bar :value="100*(s.game.tick-car.since)/Math.max(1,car.until-car.since)"/>
      </div>
      <div v-else class="location-info"><glyph name="map-pin" :size="15"/>{{s.place(car.place)}}</div>
      <div class="segments">
        <button :class="{active:pane===0}" @click="pane=0">Сервис</button>
        <button :class="{active:pane===1}" @click="pane=1">Улучшения</button>
      </div>
      <div class="service-list" v-if="pane===0">
        <button v-for="i in services" :key="i" class="service-row" :disabled="!!info.service[i].error"
                :data-service="i" @click="service(i)" :data-tip="info.service[i].error||labels.service[i][2]">
          <glyph :name="labels.service[i][1]" :size="19"/>
          <span class="grow"><b>{{labels.service[i][0]}}</b>
            <small>{{info.service[i].error||fmt.min(info.service[i].ticks)}}</small></span>
          <b>{{fmt.money(info.service[i].cost)}}</b>
        </button>
      </div>
      <div class="service-list" v-else>
        <button v-for="([name,icon,description],i) in labels.upgrades" :key="name" class="service-row" :data-upgrade="i"
                :disabled="!!info.upgrades[i].error" @click="upgrade(i)" :data-tip="info.upgrades[i].error||description">
          <glyph :name="icon" :size="18"/>
          <span class="grow"><b>{{name}} · {{car.upgrades[i]}}/3</b>
            <small>{{info.upgrades[i].error||description}}</small></span>
          <b v-if="info.upgrades[i].cost">{{fmt.money(info.upgrades[i].cost)}}</b>
          <glyph v-else name="check" :size="15"/>
        </button>
      </div>
      <div class="drawer-note spread"><span>Поездки · {{car.rides}}</span><span>Доход · {{fmt.money(car.earned)}}</span></div>
      <div v-if="locationPeers.length>1" class="peers"><h4>По этому адресу</h4>
        <div class="row"><button class="btn muted inline" v-for="peer in locationPeers" :key="peer.id" @click="s.openCar(peer.id)">
          {{s.uniqueName(peer)}}</button></div>
      </div>
    </div>`
};
