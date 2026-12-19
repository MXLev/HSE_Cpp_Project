'use strict';

// The map texture, pin positions and route polylines share the city's projected
// pixel coordinates. We draw the static layer only when its camera changes.
const mapArt = {
  width:1600, height:1344,
  labels:[
    [-115,-149,'Северный'],[-148,51,'Центр'],[115,173,'Заречье'],
    [-442,68,'Портовый'],[410,-156,'Восточный'],[33,-388,'Высотный'],
    [-368,359,'Кедровый'],[348,342,'Новый город'],[29,489,'Парковый'],
    [-505,-391,'Олимпийский'],[498,-429,'Сосновка'],[-610,-116,'Авиационный']
  ],
  streets:[
    [-18,-287,'проспект Солнца',-18],[302,-166,'ул. Мира',73],
    [-259,122,'ул. Радио',-20],[-93,112,'б-р Искр',-20],[95,-124,'Звёздная ул.',-18],
    [149,289,'Окружное ш.',-6],[-104,-42,'р. Лира',34,1],
    [283,94,'р. Лира',-2,1],[-300,-187,'р. Лира',28,1],
    [-25,-220,'просп. Науки',72],[-312,266,'Звёздное ш.',-18],
    [-523,14,'Портовая ул.',7],[458,269,'ул. Машиностроителей',14],
    [500,-258,'Северное ш.',-41],[-462,-328,'ул. Теслы',13]
  ],
  poi:[
    [-65,-262,'trees','park'],[263,-145,'building-2','tower'],[-282,-182,'train-front','station'],
    [-188,119,'trees','park'],[93,86,'coffee','cafe'],[238,172,'shopping-bag','shop'],
    [-42,297,'train-front','station'],[-278,31,'landmark','culture'],[19,-100,'landmark','culture'],
    [320,245,'trophy','shop'],[-536,152,'plane','station'],[342,-448,'university','culture'],
    [538,293,'building','tower'],[-349,-493,'landmark','culture'],[-406,-32,'sailboat','station'],
    [-210,-354,'university','culture'],[512,113,'coffee','cafe'],[-408,377,'shopping-bag','shop'],
    [97,420,'trees','park'],[-271,382,'ferris-wheel','cafe']
  ],
  cars:['#f4fcff','#66adff','#ffe8d5','#ff8a43','#f2faff','#66e4de','#b1bfdb','#fff8ed','#bc86e6'],
  // Headings of the street adjacent to each of the 36 stops.
  bearings:[-20,72,-71,81,72,-18,69,-18,-20,-20,14,-20,72,72,-20,-18,2,81,-20,-42,-20,-18,7,5,-42,49,-20,15,-20,14,-9,50,5,14,-18,70],
  // Vehicle is modelled nose-first along the positive x axis.
  sprite:`<svg xmlns="http://www.w3.org/2000/svg" width="72" height="38" viewBox="0 0 72 38" fill="none">
    <g>
      <rect x="14" y="5" width="11" height="28" rx="3" fill="#060911"/>
      <rect x="49" y="5" width="10" height="28" rx="3" fill="#060911"/>
      <path d="M8 11Q9 6 18 6L53 5Q64 6 66 12L67 25Q65 32 53 33L17 32Q8 31 7 26Z" fill="#05090d" stroke="#131d29"/>
      <path d="M7 11Q8 6 17 6L54 6Q64 6 66 12L66 25Q64 31 53 32L17 32Q8 31 7 26Z" fill="currentColor"/>
      <path d="M12 8L53 7Q63 7 64 11L58 10L47 10L43 8L14 10Z" fill="white" opacity=".8"/>
      <path d="M49 10L58 11Q64 12 64 16L64 22Q64 27 58 27L49 28Q54 20 49 10" fill="#fff" opacity=".25"/>
      <path d="M8 24Q10 30 18 29H54Q63 28 65 23L64 28L57 31H18Q9 31 8 24" fill="#172539" opacity=".55"/>
      <path d="M20 9L40 9L52 11Q55 19 52 27L40 29L21 29L13 26Q10 19 13 12Z" fill="#17232e" stroke="#d7e5ed" stroke-opacity=".67" stroke-width=".8"/>
      <path d="M23 11L39 11L43 13L43 25L39 27H23L20 24V14Z" fill="#060e18"/>
      <path d="M39 10L52 12Q55 19 52 26L39 28Q44 19 39 10" fill="#0c1a28"/>
      <path d="M39 10L51 12C52 13 52 18 52 19L42 15Z" fill="#668397" opacity=".6"/>
      <path d="M13 13L21 10Q19 19 21 28L13 25Q11 19 13 13" fill="#0d1a26"/>
      <path d="M23 11L37 11L24 25L22 23Z" fill="#3c5265" opacity=".4"/>
      <path d="M24 9.5H39M24 28.5H39" stroke="#f8ffff" stroke-width="1.5" stroke-linecap="round"/>
      <rect x="28" y="15.5" width="9" height="7" rx="2.2" fill="#cfeef4"/>
      <rect x="30" y="16.5" width="5" height="5" rx="1.5" fill="#0c7177"/>
      <path d="M64 11L65 14V24L64 27" stroke="#e0ffff" stroke-width="2.3" stroke-linecap="round"/>
      <path d="M8.5 11Q7 19 8.5 27" stroke="#770d21" stroke-width="2.7"/>
      <path d="M8.5 10V14M8.5 24V28" stroke="#ff535c" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M45 6L43 3M45 32L43 35" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    </g></svg>`
};
function roundedLine(points){
  if(points.length<2)return '';
  let d='M'+points[0].join(' ');
  for(let i=1;i<points.length-1;i++){
    const [x,y]=points[i],a=points[i-1],b=points[i+1];
    const l=Math.hypot(x-a[0],y-a[1]),r=Math.hypot(x-b[0],y-b[1]);
    if(l<.2||r<.2)continue;
    const k=Math.min(11,.44*l,.44*r);
    d+=' L'+(x+(a[0]-x)*k/l)+' '+(y+(a[1]-y)*k/l)+' Q'+x+' '+y+' '+(x+(b[0]-x)*k/r)+' '+(y+(b[1]-y)*k/r);
  }
  return d+' L'+points[points.length-1].join(' ');
}
// Distances are used only to interpolate the authoritative C++ positions
// between clock events. The renderer never advances game time.
const lengths=new WeakMap();
function samplePath(points,frac){
  if(points.length===1)return [points[0][0],points[0][1],-20];
  let track=lengths.get(points);
  if(!track){
    track=[0];
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      track.push(track[i-1]+Math.hypot(a[0]-b[0],a[1]-b[1]));
    }
    lengths.set(points,track);
  }
  const pos=track[track.length-1]*Math.min(1,Math.max(0,frac));
  let i=1;
  while(i<points.length-1&&track[i]<pos)i++;
  const [x,y]=points[i-1],dx=points[i][0]-x,dy=points[i][1]-y;
  const ratio=(pos-track[i-1])/Math.max(.0001,track[i]-track[i-1]);
  return [x+ratio*dx,y+ratio*dy,Math.atan2(dy,dx)*180/Math.PI];
}

OrbitComponents['city-map']={
  data:()=>({width:1,height:1,zoom:1,cx:0,cy:0,dragging:false,imageReady:false,guideLeft:0,guideWidth:1,
    labelsOn:true,vehiclesOn:true,lastTime:0,art:Vue.markRaw(mapArt)}),
  computed:{
    routeOrder(){return s.order&&(s.inspect||s.handheld)?s.order:null},
    routePath(){return this.routeOrder ? this.path(s.route(this.routeOrder).points):''},
    pickupPath(){
      const o=this.routeOrder,c=s.chosenCar;
      if(!o||!c||s.tab===2||c.status===2)return '';
      return this.path(s.catalog.routes[c.place][o.from].points);
    },
    others(){
      return s.active.filter(o=>o.id!==this.routeOrder?.id).map(o=>{
        const c=s.car(o.car);
        const points=c.status===1?s.catalog.routes[c.place][o.from].points:s.route(o).points;
        return {id:o.id,d:this.path(points)};
      });
    },
    tripBadge(){
      const points=s.route(this.routeOrder).points;
      const ends=[this.project(points[0]),this.project(points[points.length-1])];
      const mid=this.project(samplePath(points,.49));
      const left=this.guideLeft, right=left+this.guideWidth, h=this.height;
      // Try both sides of each section. Never hide a stop under the estimate.
      for(const ratio of [.49,.36,.63,.24,.75]){
        const p=samplePath(points,ratio),[x,y]=this.project(p);
        const side=[[-86,3],[86,3]], above=[[0,-36],[0,36]];
        const steep=Math.abs(Math.sin(p[2]*Math.PI/180))>.42;
        const positions=steep ? [...side,...above] : [...above,...side];
        for(const [dx,dy] of positions){
          const a=x+dx,b=y+dy;
          if(a<left+73||a>right-73||b<98||b>h-116||(a>right-128&&b>h-229))continue;
          if(ends.some(([px,py])=>Math.abs(a-px)<94&&b-py<42&&b-py>-84))continue;
          if(ratio!==.49 && Math.hypot(a-mid[0],b-mid[1])<35)continue;
          return this.atScreen(a,b);
        }
      }
      return this.atScreen(left+this.guideWidth/2,104);
    },
    mapLabels(){
      if(!this.labelsOn)return [];
      const near=(p,r)=>this.routeOrder&&[this.routeOrder.from,this.routeOrder.to].some(i=>{
        const [x,y]=s.catalog.places[i].point;
        return Math.hypot(p[0]-x,p[1]-y)*this.zoom<r;
      });
      return this.art.labels.filter(pt=>!near(pt,75));
    },
    POIs(){
      if(!this.labelsOn||s.prefs.graphics==='low')return [];
      return this.art.poi.filter(([x,y])=>!this.routeOrder||[this.routeOrder.from,this.routeOrder.to].every(i=>{
        const p=s.catalog.places[i].point;
        return Math.hypot(x-p[0],y-p[1])*this.zoom>52;
      }));
    },
    carGroups(){
      const groups=new Map();
      for(const car of s.game.cars){
        const id=car.order?'a'+car.id:'p'+car.place;
        if(!groups.has(id))groups.set(id,[]);
        groups.get(id).push(car);
      }
      return Array.from(groups.values()).map(group=>{
        const main=group.find(c=>c.id===s.chosenCar?.id)||group[0];
        return {main,count:group.length,group};
      });
    },
    zoomMin(){return s.handheld ? .06 : Math.max(.145,Math.min(.62,(this.guideWidth-112)/1160,(this.height-300)/1020))},
    updateKey(){return [s.focusRoute,s.scale,this.routeOrder?.id,!!s.drawer].join(':')},
    quality(){return s.prefs.graphics},
    theme(){return s.effectiveTheme},
    packet(){return s.packet},
    carId(){return s.chosenCar?.id??0}
  },
  watch:{
    updateKey(){this.$nextTick(this.resize)},
    carId(){this.$nextTick(this.updateVehicles)},
    quality(){this.loadMap()},
    theme(){this.loadMap()},
    packet(){this.$nextTick(this.updateVehicles)},
    vehiclesOn(){this.$nextTick(this.updateVehicles)}
  },
  mounted(){
    this.alive=true;
    this.positions=new Map();
    this.observer=new ResizeObserver(this.resize);
    this.observer.observe(this.$el);
    this.observer.observe(this.$refs.guide);
    this.loadMap();this.resize();this.updateVehicles();
  },
  beforeUnmount(){
    this.alive=false;
    this.observer.disconnect();
    cancelAnimationFrame(this.paintFrame);
    cancelAnimationFrame(this.moveFrame);
    if(this.mapImage)this.mapImage.onload=null;
    this.mapImage=null;
  },
  methods:{
    project(pt){return [this.cx+pt[0]*this.zoom,this.cy+pt[1]*this.zoom]},
    atScreen(x,y){return {left:x+'px',top:y+'px'}},
    at(pt){const pos=this.project(pt);return this.atScreen(...pos)},
    path(pts){return roundedLine(pts.map(pt=>this.project(pt)))},
    loadMap(){
      const image=new Image();
      const url='img/map-'+(s.effectiveTheme==='dark'?'night':'day')+(s.prefs.graphics==='low'?'-small':'')+'.webp';
      this.source=url;
      image.onload=()=>{
        if(!this.alive||this.source!==url)return;
        this.mapImage=image;
        this.imageReady=true;
        if(!this.paintFrame)this.paint();
      };
      image.onerror=()=>{if(this.alive)s.notify('Не удалось открыть карту города','circle-alert')};
      image.src=url;
    },
    resize(){
      if(!this.alive||!this.$refs.guide)return;
      const {clientWidth:w,clientHeight:h}=this.$el;
      const {offsetWidth:channel,offsetLeft:left}=this.$refs.guide;
      const geometry=[w,h,channel,left,this.updateKey,devicePixelRatio].join('/');
      if(this.lastGeometry===geometry)return;
      this.lastGeometry=geometry;
      this.width=w;this.height=h;
      this.guideLeft=left;this.guideWidth=channel;
      this.fit();
    },
    fit(){
      const w=this.guideWidth,h=this.height;
      let x=this.guideLeft+w/2,y=h/2-3;
      let centerX=0,centerY=0;
      this.overscanX=0;this.overscanY=0;
      let z=Math.min(1.32,w/631,h/754);
      const o=this.routeOrder;
      if(o){
        const pts=[...s.route(o).points];
        if(s.chosenCar && s.tab!==2 && s.chosenCar.status!==2)
          pts.push(...s.catalog.routes[s.chosenCar.place][o.from].points);
        const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
        const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
        const top=s.handheld?51:h<688?127:h<757?136:154,bottom=s.handheld?35:h<688?115:136;
        const onScreen=x1*z>=-w/2+35 && x2*z<=w/2-71 && y1*z+y>=top && y2*z+y<=h-bottom;
        const fillsView=z*Math.max((x2-x1)/w,(y2-y1)/h)>.47;
        if(!onScreen || !fillsView){
          centerX=(x1+x2)/2;centerY=(y1+y2)/2;
          z=Math.min(1.58,(w-110)/Math.max(x2-x1,1),(h-top-bottom)/Math.max(y2-y1,1));
          // Allow room for the checkered flag above and the zoom controls at lower right.
          x-=17;
          y=(h+top-bottom)/2;
          // On the outermost routes the texture can end under the controls.
          // Reserve just enough overscan to keep both stops and the car visible.
          const dx=Math.max(0,(mapArt.width*z-w)/2),dy=Math.max(0,(mapArt.height*z-h)/2);
          this.overscanX=Math.max(0,Math.abs(centerX*z+17)-dx);
          this.overscanY=Math.max(0,Math.abs(centerY*z-(top-bottom)/2)-dy);
        }
      }
      this.setCamera(x,y,z,centerX,centerY);
    },
    setCamera(viewX,viewY,zoom,worldX,worldY){
      this.zoom=Math.max(this.zoomMin,Math.min(2.85,zoom));
      const dx=mapArt.width*this.zoom/2,dy=mapArt.height*this.zoom/2;
      const middle=this.guideLeft+this.guideWidth/2;
      const rangeX=Math.max(0,dx-this.guideWidth/2)+this.overscanX;
      const rangeY=Math.max(0,dy-this.height/2)+this.overscanY;
      const x=viewX-worldX*this.zoom, y=viewY-worldY*this.zoom;
      this.cx=Math.max(middle-rangeX,Math.min(middle+rangeX,x));
      this.cy=Math.max(this.height/2-rangeY,Math.min(this.height/2+rangeY,y));
      this.redraw();
    },
    zoomBy(factor,x,y){
      this.overscanX=0;this.overscanY=0;
      if(x===undefined){x=this.$refs.guide.offsetLeft+this.$refs.guide.offsetWidth/2;y=this.height/2}
      this.setCamera(x,y,this.zoom*factor,(x-this.cx)/this.zoom,(y-this.cy)/this.zoom);
    },
    wheel(e){
      const box=this.$el.getBoundingClientRect();
      const rel=this.width/box.width;
      const dy=Math.max(-140,Math.min(140,e.deltaY*(e.deltaMode===1?20:1)));
      this.zoomBy(Math.exp(-dy*.00172),(e.clientX-box.left)*rel,(e.clientY-box.top)*rel);
    },
    startDrag(e){
      if(e.button!==0||e.target.closest('button,.map-controls'))return;
      this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,a:this.cx,b:this.cy};
      this.$el.setPointerCapture(e.pointerId);
      this.dragging=true;
    },
    move(e){
      if(!this.drag||e.pointerId!==this.drag.id)return;
      const k=this.width/this.$el.getBoundingClientRect().width;
      this.setCamera(this.drag.a+(e.clientX-this.drag.x)*k,this.drag.b+(e.clientY-this.drag.y)*k,this.zoom,0,0);
    },
    stopDrag(){this.drag=null;this.dragging=false},
    redraw(){
      if(this.paintFrame)return;
      this.paintFrame=requestAnimationFrame(()=>{
        this.paintFrame=0;
        this.paint();this.moveVehicles(false);
      });
    },
    paint(){
      const canvas=this.$refs.canvas;
      if(!this.alive||!canvas||!this.mapImage)return;
      const ctx=canvas.getContext('2d',{alpha:false});
      const dpr=s.prefs.graphics==='low'?1:Math.min(2,window.devicePixelRatio||1);
      const w=Math.round(this.width*dpr),h=Math.round(this.height*dpr);
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const sw=mapArt.width*this.zoom*dpr,sh=mapArt.height*this.zoom*dpr;
      ctx.imageSmoothingEnabled=true;
      const x=this.cx*dpr-sw/2,y=this.cy*dpr-sh/2;
      // Overscan below the side sheets. Mirroring the outside blocks avoids
      // seams on very wide windows and when fitting long cross-city routes.
      if(x>0||y>0||x+sw<w||y+sh<h){
        for(let i=Math.floor(-x/sw);i<Math.ceil((w-x)/sw);i++){
          for(let j=Math.floor(-y/sh);j<Math.ceil((h-y)/sh);j++){
            if(!i&&!j)continue;
            const hor=Math.abs(i%2),ver=Math.abs(j%2);
            ctx.setTransform(hor?-1:1,0,0,ver?-1:1,x+(i+hor)*sw,y+(j+ver)*sh);
            ctx.drawImage(this.mapImage,-.5,-.5,sw+1,sh+1);
          }
        }
        ctx.resetTransform();
      }
      ctx.drawImage(this.mapImage,x,y,sw,sh);
    },
    updateVehicles(){
      if(!this.alive)return;
      cancelAnimationFrame(this.moveFrame);
      // Do not restart interpolation when a settings command arrives mid-tick.
      this.lastTime=performance.now()-(s.playing?Math.max(0,1000/s.speed-s.packet.nextTickMs):0);
      this.moving=[];
      if(!this.vehiclesOn)return;
      this.$el.querySelectorAll('.map-car').forEach(el=>{
        const car=s.car(+el.dataset.id);
        const order=s.game.orders.find(o=>o.id===car.order);
        const route=order ? (car.status===1?s.catalog.routes[car.place][order.from]:s.route(order)) : null;
        this.moving.push({el,car,route});
      });
      this.moveVehicles(true,true);
    },
    moveVehicles(animate,all=!animate){
      if(!this.alive||!this.moving||!this.vehiclesOn)return;
      const dt=s.playing && s.motion ? Math.min(1,(performance.now()-this.lastTime)*s.speed/1000):0;
      let any=false;
      for(const {el,car,route} of this.moving){
        let data;
        if(route){
          const key=car.order+'-'+car.status;
          const previous=this.positions.get(car.id);
          const fraction=Math.max((s.game.tick+dt-car.since)/Math.max(1,car.until-car.since),previous?.key===key?previous.fraction:0);
          this.positions.set(car.id,{key,fraction});
          data=samplePath(route.points,fraction);
          any=true;
        }else{
          if(!all)continue;
          const pt=s.catalog.places[car.place].point;
          data=[pt[0],pt[1],mapArt.bearings[car.place]??-18];
        }
        const [x,y]=this.project(data);
        el.style.transform='translate3d('+(x-24)+'px,'+(y-24)+'px,0)';
        const sprite=el.children[0];
        sprite.style.transform='rotate('+data[2]+'deg)';
      }
      if(animate&&any&&s.playing&&s.motion&&dt<1)
        this.moveFrame=requestAnimationFrame(()=>this.moveVehicles(true));
    },
    carClick(group){
      const c=group.main;
      if(group.count>1){s.carId=c.id;s.drawer='car';return}
      if(c.order)s.openOrder(c.order);
      else if(s.tab===0&&s.order&&s.inspect&&!c.status&&s.chosenCar?.id!==c.id){
        s.chooseCar(c.id);
        this.$nextTick(()=>document.querySelector('.choice-card.selected')?.scrollIntoView({block:'nearest'}));
      }else s.openCar(c.id);
    },
    carTip(group){
      const c=group.main;
      return (group.count>1 ? fmt.unit(group.count)+' · ':'') + s.uniqueName(c)+' · '+labels.status[c.status]+
        '\nЗаряд '+c.battery+'% · Состояние '+c.health+'%';
    },
    pinClick(place){
      const point=s.catalog.places[place].point;
      const [x,y]=this.project(point);
      const center=this.guideLeft+this.guideWidth/2, middle=this.height/2+10;
      if(Math.hypot(x-center,y-middle)<3 && this.zoom>=2.1)return this.fit();
      this.setCamera(center,middle,2.1,...point);
      s.notify(s.place(place),'map-pin',1800);
    }
  },
  template:`
    <div class="city-map" :class="{dragging,loaded:imageReady}" @wheel.prevent="wheel" @pointerdown="startDrag"
       @pointermove="move" @pointerup="stopDrag" @pointercancel="stopDrag" @lostpointercapture="stopDrag" @dblclick.self="fit">
      <div class="map-guide" ref="guide"></div>
      <canvas ref="canvas" class="map-base" aria-hidden="true"></canvas>
      <div class="labels-layer" aria-hidden="true" v-if="imageReady && labelsOn">
        <span class="district" v-for="p in mapLabels" :key="p[2]" :style="at(p)">{{p[2]}}</span>
        <template v-if="zoom>.79 && s.prefs.graphics==='high'">
          <span v-for="(p,i) in art.streets" :key="i" class="street" :class="{water:p[4]}" :style="{...at(p),transform:'translate(-50%,-50%) rotate('+p[3]+'deg)'}">{{p[2]}}</span>
        </template>
        <span class="poi" v-for="(p,i) in POIs" :key="'p'+i" :class="p[3]" :style="at(p)">
          <glyph :name="p[2]" :size="zoom>.91?16:13" :weight="2.15"/>
        </span>
      </div>
      <svg class="route-layer" :viewBox="'0 0 '+width+' '+height" aria-hidden="true">
        <path v-for="t in others" :key="t.id" :d="t.d" class="secondary-line"/>
        <path v-if="pickupPath" :d="pickupPath" class="approach"/>
        <g v-if="routePath" :class="{past:s.tab===2}">
          <path :d="routePath" class="path-shadow"/>
          <path :d="routePath" class="path-glow outer"/>
          <path :d="routePath" class="path-glow"/>
          <path :d="routePath" class="path-main"/>
          <path :d="routePath" class="path-line"/>
        </g>
      </svg>
      <template v-if="vehiclesOn">
        <button v-for="g in carGroups" class="map-car" :key="g.main.id"
                :data-id="g.main.id" :class="{tracked:s.chosenCar?.id===g.main.id && routeOrder,offline:g.main.status>=3,
                  moving:g.main.order&&s.playing&&s.motion}"
                :style="{color:art.cars[g.main.model]}" :data-tip="carTip(g)" :aria-label="carTip(g)" @click="carClick(g)">
          <span class="car-art" v-html="art.sprite"></span>
          <span v-if="g.count>1" class="cluster">{{g.count}}</span>
          <span v-else-if="g.main.status>=3" class="cluster"><glyph :name="labels.statusIcon[g.main.status]" :size="11"/></span>
        </button>
      </template>
      <template v-if="routeOrder">
        <button class="map-pin from" :style="at(s.catalog.places[routeOrder.from].point)"
               :data-tip="'Посадка · '+s.place(routeOrder.from)" :aria-label="'Посадка · '+s.place(routeOrder.from)" @click="pinClick(routeOrder.from)">
          <span class="pin-base"></span>
          <span class="pin-face"><portrait :person="routeOrder.context.person" :size="41"/></span>
        </button>
        <button class="map-pin to" :style="at(s.catalog.places[routeOrder.to].point)"
               :data-tip="'Высадка · '+s.place(routeOrder.to)" :aria-label="'Высадка · '+s.place(routeOrder.to)" @click="pinClick(routeOrder.to)">
          <span class="pin-base"></span>
          <span class="pin-face">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
              <path d="M5 4v19" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
              <path d="M6 4h16v13H6V4Zm0 0h4v4H6V4Zm8 0h4v4h-4V4ZM10 8h4v5h-4V8Zm8 0h4v5h-4V8ZM6 13h4v4H6v-4Zm8 0h4v4h-4v-4Z" fill-rule="evenodd" fill="currentColor"/>
              <path d="M5 4h17v13H5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
            </svg>
          </span>
        </button>
        <div class="trip-badge" :style="tripBadge">
          <b>{{fmt.km(s.route(routeOrder).meters)}}</b><i></i>{{fmt.min(s.quote?.ride||routeOrder.duration)}}
        </div>
      </template>
      <div class="map-controls">
        <div class="zoom-buttons panel">
          <button :disabled="zoom>=2.85" @click="zoomBy(1.24)" data-tip="Приблизить" aria-label="Приблизить"><glyph name="plus" :size="20"/></button>
          <button :disabled="zoom<=zoomMin" @click="zoomBy(1/1.24)" data-tip="Отдалить" aria-label="Отдалить"><glyph name="minus" :size="20"/></button>
        </div>
        <button class="panel" @click="fit()" data-tip="Показать весь маршрут" aria-label="Центрировать"><glyph name="locate-fixed" :size="19"/></button>
        <div data-menu class="map-menu">
          <button class="panel" @click="s.togglePop('layers')" data-tip="Слои карты" aria-label="Слои карты"><glyph name="layers" :size="19"/></button>
          <div class="pop" v-if="s.pop==='layers'">
            <p>Слои карты</p>
            <button @click="vehiclesOn=!vehiclesOn">Машины<glyph v-if="vehiclesOn" name="check" :size="16"/></button>
            <button @click="labelsOn=!labelsOn">Названия и места<glyph v-if="labelsOn" name="check" :size="16"/></button>
          </div>
        </div>
      </div>
    </div>`
};
