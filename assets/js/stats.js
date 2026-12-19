'use strict';

OrbitComponents['income-plot']={
  props:['report'],
  data:()=>({byShift:false}),
  computed:{
    dataPoints(){
      if(this.byShift){
        return [...s.game.history,s.game.report].filter(r=>r.shift<=this.report.shift).slice(-8).map(r=>({
          caption:'№'+r.shift, title:'Смена '+r.shift,
          income:fmt.income(r),expenses:fmt.expenses(r),rides:r.rides
        }));
      }
      return this.report.hours.map((hour,i)=>({
        ...hour,caption:(18+i)+':00',title:(18+i)+':00 — '+(19+i)+':00'
      }));
    },
    empty(){return this.dataPoints.every(p=>!p.income&&!p.expenses)},
    ceiling(){
      const max=Math.max(1000,...this.dataPoints.map(h=>Math.max(h.income,h.expenses)));
      const step=Math.pow(10,Math.floor(Math.log10(max/4)));
      return Math.ceil(max/(step*4))*step*4;
    }
  },
  methods:{
    axis(n){return n>=1000?String(Number((n/1000).toFixed(2))).replace('.',',')+' тыс.':fmt.number(n)},
    hint(p){return p.title+'\nДоходы '+fmt.money(p.income)+'\nРасходы '+fmt.money(p.expenses)+'\nПоездок '+p.rides}
  },
  template:`
    <article class="surface chart-box">
      <div class="spread">
        <h3>Денежный поток</h3>
        <div class="segments">
          <button :class="{active:!byShift}" @click="byShift=false">По часам</button>
          <button :class="{active:byShift}" @click="byShift=true">По сменам</button>
        </div>
      </div>
      <div class="legend"><span>Доходы</span><span>Расходы</span></div>
      <div class="bar-plot" role="img" aria-label="Сравнение доходов и расходов в рублях">
        <div v-for="i in [0,1,2,3,4]" :key="i" class="chart-grid" :style="{bottom:(25*i)+'%'}"><span>{{axis(ceiling*i/4)}}</span></div>
        <div v-for="(p,i) in dataPoints" :key="p.caption" class="hour" :data-tip="hint(p)" :aria-label="hint(p)">
          <div class="bars">
            <i :style="{height:p.income/ceiling*100+'%'}"></i>
            <i :style="{height:p.expenses/ceiling*100+'%'}"></i>
          </div>
          <span>{{p.caption}}</span>
        </div>
        <p v-if="empty" class="plot-note">{{s.game.done||report.shift!==s.game.shift?'За этот период операций не было':'График появится после первой оплаты или траты'}}</p>
      </div>
    </article>`
};
OrbitComponents['shift-goal']={
  props:['report'],
  computed:{
    achieved(){return this.report.progress>=this.report.target},
    end(){return s.game.done||this.report.shift!==s.game.shift}
  },
  template:`
    <div class="shift-goal" :class="{won:achieved}">
      <div class="goal-medal"><glyph :name="achieved?'trophy':'target'" :size="26"/></div>
      <div class="grow">
        <div class="spread">
          <b>{{report.goal}}</b>
          <span class="num">{{fmt.goal(report,report.progress)}} / {{fmt.goal(report,report.target)}}</span>
        </div>
        <gauge-bar :value="100*report.progress/report.target"/>
        <small v-if="!end">{{achieved?'Цель выполнена. Премия в конце смены':'Премия за выполнение'}} · {{fmt.money(report.reward)}}</small>
        <small v-else>{{achieved?'Премия получена · +'+fmt.money(report.bonus):'Цель не выполнена, премии нет'}}</small>
      </div>
    </div>`
};
OrbitComponents['stats-view']={
  computed:{
    all(){return [s.game.report,...s.game.history.slice().reverse()]},
    report(){return this.all.find(r=>r.shift===s.reportShift)||s.game.report},
    current(){return this.report.shift===s.game.shift},
    end(){return !this.current||s.game.done},
    totals(){
      const r=this.report;
      return [
        ['wallet','Чистый доход',fmt.money(fmt.income(r)-fmt.expenses(r)),fmt.income(r)>=fmt.expenses(r)?'var(--accent)':'var(--pink)'],
        ['route','Поездки',fmt.number(r.rides),'var(--blue)'],
        ['star','Средняя оценка',r.rides?fmt.score(r.scoreSum/r.rides):'—','var(--gold)'],
        ['zap','Опыт за смену','+'+(r.endXP-r.startXP)+' XP','var(--violet)']
      ];
    },
    costs(){
      const r=this.report;
      return [['Зарядка',r.power],['Сервис и ремонт',r.service],['Покупки и улучшения',r.purchases],['Штрафы',r.penalties],['Поездки и решения',r.other]];
    },
    revenue(){
      const r=this.report;
      return [['Тарифы',r.fares],['Чаевые',r.tips],['Доплаты за решения',r.extra],['Премия',r.bonus]];
    },
    condition(){
      return [['Заряд','battery','var(--accent)'],['Состояние','health','var(--blue)'],['Чистота','clean','var(--violet)']].map(([label,key,color])=>
        [label,Math.round(s.game.cars.reduce((sum,c)=>sum+c[key],0)/s.game.cars.length),color]);
    }
  },
  methods:{
    listHistory(){s.filter=-1;s.navigate('dispatch');s.setTab(2)},
    async next(){await s.send('nextShift')}
  },
  template:`
    <section class="management stats scroll">
      <div class="page-width">
        <div class="section-bar">
          <div class="row"><h1>{{end?'Итоги смены':'Аналитика'}}</h1>
            <div class="filter-anchor" data-menu>
              <button class="btn muted report-pick" @click="s.togglePop('reports')">
                Смена {{report.shift}}<glyph name="chevron-down" :size="16"/>
              </button>
              <div v-if="s.pop==='reports'" class="pop report-list">
                <button v-for="r in all" :key="r.shift" :class="{active:r.shift===report.shift}" @click="s.reportShift=r.shift;s.pop=''">
                  Смена {{r.shift}}{{r.shift===s.game.shift?' · текущая':''}}<glyph v-if="r.shift===report.shift" name="check" :size="14"/>
                </button>
              </div>
            </div>
          </div>
          <time-controls v-if="!s.game.done"/>
          <button v-else class="btn primary big next-shift" @click="next">Начать смену {{s.game.shift+1}} <glyph name="arrow-right" :size="18"/></button>
        </div>
        <div class="report-goal surface">
          <shift-goal :report="report"/>
          <div class="goal-actions">
            <div class="reputation"><small>Рейтинг службы</small>
              <b>{{fmt.score(report.startRating)}} <glyph name="arrow-right" :size="15"/> {{fmt.score(report.endRating)}}</b>
            </div>
            <button v-if="!end && !s.game.closing" class="btn muted" @click="s.closeShift()">Завершить смену</button>
            <button class="btn muted" v-else-if="current" @click="listHistory">История заказов <glyph name="arrow-up-right" :size="16"/></button>
            <button v-else class="btn muted" @click="s.reportShift=0">К текущей смене</button>
          </div>
        </div>
        <div class="totals">
          <article class="surface funds" v-for="[icon,title,value,color] in totals" :key="title">
            <span class="row"><glyph :name="icon" :size="17" :style="{color}"/>{{title}}</span>
            <strong>{{value}}</strong>
          </article>
        </div>
        <div class="stats-grid">
          <income-plot :report="report"/>
          <article class="surface passengers-box">
            <h3>Сервис</h3>
            <div class="passenger-stats">
              <div class="ring" :style="{background:'conic-gradient(var(--solid) '+(report.rides?100*report.satisfied/report.rides:0)+'%, var(--line) 0)'}">
                <strong>{{report.rides?Math.round(100*report.satisfied/report.rides)+'%':'—'}}</strong>
              </div>
              <div><b>{{report.satisfied}} из {{report.rides}}</b><p>Поездки с оценкой от 4,50</p></div>
            </div>
            <div class="ledger">
              <div class="spread"><span>Пропущено заявок</span><b>{{report.missed}}</b></div>
              <div class="spread"><span>Отменено и сорвано</span><b>{{report.cancelled}}</b></div>
              <div class="spread"><span>Личные ответы на запросы</span><b>{{report.answered}} из {{report.incidents}}</b></div>
            </div>
          </article>
          <article class="surface breakdown">
            <div class="balance spread">
              <div><small>На начало смены</small><b>{{fmt.money(report.opening)}}</b></div>
              <glyph name="arrow-right" :size="21"/>
              <div><small>{{end?'На конец смены':'Сейчас'}}</small><b>{{fmt.money(report.opening+fmt.income(report)-fmt.expenses(report))}}</b></div>
            </div>
            <div class="receipt">
              <div class="ledger">
                <h4 class="spread">Доходы<span class="accent">{{fmt.money(fmt.income(report))}}</span></h4>
                <div class="spread" v-for="[k,value] in revenue" :key="k"><span>{{k}}</span><b>{{fmt.money(value)}}</b></div>
              </div>
              <div class="ledger">
                <h4 class="spread">Расходы<span>{{fmt.money(fmt.expenses(report))}}</span></h4>
                <div class="spread" v-for="[k,value] in costs" :key="k"><span>{{k}}</span><b>{{fmt.money(value)}}</b></div>
              </div>
            </div>
          </article>
          <article class="surface fleet-health">
            <div class="spread"><h3>Парк сейчас</h3><button class="link" @click="s.navigate('fleet')">К машинам<glyph name="arrow-up-right" :size="16"/></button></div>
            <p>Средние значения по парку · {{fmt.unit(s.game.cars.length)}}</p>
            <div class="condition" v-for="[name,value,color] in condition" :key="name">
              <div class="spread"><span>{{name}}</span><b>{{value}}%</b></div>
              <gauge-bar :value="value" :color="color"/>
            </div>
          </article>
        </div>
      </div>
    </section>`
};
