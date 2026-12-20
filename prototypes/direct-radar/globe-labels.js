/* Geographic annotations share the radar's orthographic camera. */
function globeAnnotations(loadScript, unzip, repaint) {
  const canvas=document.getElementById('annotations'), ctx=canvas.getContext('2d');
  const toggle=document.getElementById('wind'), note=document.getElementById('wind-note');
  const scale=document.getElementById('wind-scale'), rad=Math.PI/180;
  let cities,cityJob,windJob,reports=[],enabled=toggle.getAttribute('aria-pressed')==='true',checked=0,revision=0,lastView='';
  let fading=false,lastPaint=0;
  const targetCount=100, recentMinutes=20, maxAgeMinutes=75, fields=new Map(), arrows=new Map();
  async function unpack(data){return JSON.parse(new TextDecoder().decode(await unzip(data)));}
  function location(x,y){
    return {sl:Math.sin(x*rad),cl:Math.cos(x*rad),sb:Math.sin(y*rad),cb:Math.cos(y*rad)};
  }
  function cityRows(bytes){
    const decoder=new TextDecoder();
    if(bytes[0]!==0)return JSON.parse(decoder.decode(bytes));
    const view=new DataView(bytes.buffer),count=view.getUint16(1,true);
    const names=decoder.decode(bytes.subarray(3+count*5)).split('\0');
    return names.map((name,i)=>{
      const start=3+count+4*i;
      return [bytes[3+i],name,(view.getUint16(start,true)-18000)/100,(view.getUint16(start+2,true)-9000)/100];
    });
  }
  function loadCities(){
    cityJob=(window.cityCatalog?Promise.resolve():loadScript('cities.js')).then(async()=>{
      cities=cityRows(await unzip(window.cityCatalog)).map(([rank,name,x,y])=>({rank,name,...location(x,y)}));
      delete window.cityCatalog; revision++; repaint();
    }).catch(()=>setTimeout(()=>{cityJob=null; repaint();},60000));
  }
  function loadWind(){
    checked=Date.now();
    const origin=window.location.protocol==='file:'?'http://127.0.0.1:8776':'';
    const source=window.desktopFeeds?desktopFeeds.wind(reports):
      loadScript(origin+'/live/wind.js?t='+checked).then(()=>unpack(window.stationWind));
    windJob=source.then(rows=>{
      reports=rows.sort((a,b)=>b[3]-a[3]);
      delete window.stationWind; fields.clear();
    }).catch(()=>{}).finally(()=>{windJob=null;revision++;repaint();});
  }
  function setWind(on){
    enabled=on;toggle.setAttribute('aria-pressed',String(enabled));note.hidden=!enabled;
    document.getElementById('wind-help').hidden=!enabled;
    if(!enabled){scale.hidden=true;arrows.clear();fading=false;}
    if(enabled && !windJob && Date.now()-checked>=60000)loadWind();
    revision++;repaint();
    return windJob;
  }
  toggle.onclick=()=>setWind(!enabled);
  function fieldFor(time){
    if(fields.has(time))return fields.get(time);
    const bins=new Map(), ids=new Set(), stamp=Date.parse(time)/1000;
    for(const [id,x,y,t,dir,speed] of reports){
      const age=(stamp-t)/60;
      if(!(age>=0 && age<maxAgeMinutes) || ids.has(id))continue;
      const freshness=Math.min(1,(maxAgeMinutes-age)/(maxAgeMinutes-recentMinutes));
      ids.add(id);
      const key=Math.floor((y+90)/2)*180+Math.floor((x+180)/2)%180;
      if(!bins.has(key))bins.set(key,[]);
      bins.get(key).push({...location(x,y),freshness,u:-speed*Math.sin(dir*rad),v:-speed*Math.cos(dir*rad)});
    }
    const field={bins,samples:new Map()};
    if(fields.size>=12)fields.delete(fields.keys().next().value);
    fields.set(time,field);return field;
  }
  function sample(field,x,y,p){
    // Taper inverse-distance weights to zero at 120 km; average vector components.
    const reach=120/6371/rad, limit=1-Math.cos(reach*rad);
    const dx=Math.abs(y)+reach>=90?180:Math.asin(Math.sin(reach*rad)/p.cb)/rad;
    const west=Math.floor((x-dx+180)/2), east=Math.min(west+179,Math.floor((x+dx+180)/2));
    let u=0,v=0,sum=0,support=0;
    for(let j=Math.max(0,Math.floor((y-reach+90)/2));j<=Math.min(90,Math.floor((y+reach+90)/2));j++){
      for(let i=west;i<=east;i++){
        const stations=field.bins.get(j*180+(i+180)%180);
        if(!stations)continue;
        for(const station of stations){
          const dot=p.sb*station.sb+p.cb*station.cb*(p.cl*station.cl+p.sl*station.sl);
          const distance=Math.max(0,1-dot)/limit;
          if(distance>=1)continue;
          support=Math.max(support,Math.min(1,(1-distance)*4)*station.freshness);
          const weight=(1-distance)**2/(distance+.004)*station.freshness;
          u+=station.u*weight;v+=station.v*weight;sum+=weight;
        }
      }
    }
    return sum?{u:u/sum,v:v/sum,confidence:support}:null;
  }
  function candidates(lon,lat,radius,w,h,field,project){
    const area=Math.min(2*Math.PI,w*h/(radius*radius)*1.1);
    // A whole hemisphere also needs enough candidates to find small areas of station coverage.
    const level=Math.min(14,Math.max(6,Math.ceil(Math.log2(Math.PI/Math.sqrt(area/(targetCount*4))))));
    const rows=2**level,result=[];
    const cap=Math.asin(Math.min(1,Math.hypot(w,h)/(2*radius)))/rad;
    const halfLon=cap+Math.abs(lat)>=90?180:Math.asin(Math.sin(cap*rad)/Math.cos(lat*rad))/rad;
    const cache=field.samples;
    if(cache.size>8000)cache.clear();
    for(let row=Math.max(1,Math.ceil((lat-cap+90)*rows/180));row<=Math.min(rows-1,Math.floor((lat+cap+90)*rows/180));row++){
      const y=row*180/rows-90;
      const power=Math.max(2,Math.round(Math.log2(2*rows*Math.cos(y*rad))));
      const cols=2**power,left=Math.ceil((lon-halfLon)*cols/360);
      const right=Math.min(left+cols-1,Math.floor((lon+halfLon)*cols/360));
      for(let col=left;col<=right;col++){
        // Nested power-of-two grids share exact coordinates. Even the finest
        // adjacent rows are 720 key units apart, wider than 360 degrees.
        const j=col&(cols-1),x=j*360/cols,key=y*65536+x,hit=cache.get(key);
        if(hit!==undefined){
          if(hit && project(hit.p))result.push(hit);
          continue;
        }
        const p=location(x,y);
        if(!project(p))continue;
        const wind=sample(field,x>=180?x-360:x,y,p);
        if(!wind){cache.set(key,null);continue;}
        // Retain parent vertices when subdividing. Equal-ranked anchors have a stable order.
        const rowDepth=level-Math.log2(row & -row),colDepth=j?level-Math.log2(j & -j):0;
        const hash=Math.sin(x*17.31+y*83.17)*43758.5453;
        const anchor={key,p,wind,priority:Math.max(rowDepth,colDepth)+hash-Math.floor(hash)};
        cache.set(key,anchor);result.push(anchor);
      }
    }
    return result.sort((a,b)=>a.priority-b.priority).slice(0,targetCount);
  }
  // Most of the available length and hue range goes to typical riding winds.
  const windStops=[
    [0,5,[195,222,230]], [5,8,[132,246,244]], [10,12,[85,199,255]],
    [15,17,[143,157,255]], [20,22,[206,137,255]], [25,27,[255,106,193]],
    [40,31,[255,176,205]]
  ];
  const styles=Array.from({length:81},(_,index)=>{
    const mph=index/2;
    const upper=windStops.findIndex((stop,i)=>i>0 && mph<=stop[0]);
    const [low,start,a]=windStops[upper-1], [high,end,b]=windStops[upper];
    const f=(mph-low)/(high-low);
    return {length:start+(end-start)*f,color:'rgb('+a.map((v,i)=>Math.round(v+(b[i]-v)*f)).join(',')+')'};
  });
  function glyph(context,mph){
    const {length,color}=styles[Math.min(80,Math.round(mph*2))];
    const head=2.5+length*.09;
    context.beginPath();
    if(mph<.58){context.arc(0,0,1.6,0,2*Math.PI);}
    else{
      context.moveTo(-length/2,0);context.lineTo(length/2,0);context.lineTo(length/2-head,-head*.7);
      context.moveTo(length/2,0);context.lineTo(length/2-head,head*.7);
    }
    context.strokeStyle='#182128';context.lineWidth=3.5;context.stroke();
    context.strokeStyle=color;context.lineWidth=1.25+length*.04;context.stroke();
  }
  for(const [mph] of windStops){
    const item=document.createElement('span'), sample=document.createElement('canvas');
    sample.width=68;sample.height=24;sample.setAttribute('aria-hidden','true');
    const brush=sample.getContext('2d');brush.setTransform(2,0,0,2,34,12);
    glyph(brush,mph);item.append(sample,mph===40?'40+':String(mph));scale.append(item);
  }
  function render(lon,lat,zoom,time){
    if(zoom>=5 && !cities && !cityJob)loadCities();
    if(enabled && !windJob && Date.now()-checked>=60000)loadWind();
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2);
    const key=[lon,lat,zoom,enabled&&time,w,h,dpr,revision].join('/');
    const changed=key!==lastView;
    if(!changed && !fading)return;
    lastView=key;
    const W=Math.round(w*dpr),H=Math.round(h*dpr);
    if(canvas.width!==W || canvas.height!==H){canvas.width=W;canvas.height=H;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const center=location(lon,lat),radius=Math.min(w,h)*zoom/2;
    function project(p){
      const cd=p.cl*center.cl+p.sl*center.sl,sd=p.sl*center.cl-p.cl*center.sl;
      const depth=p.sb*center.sb+p.cb*cd*center.cb;
      if(depth<=0)return;
      const x=w/2+radius*p.cb*sd,y=h/2-radius*(p.sb*center.cb-p.cb*cd*center.sb);
      if(x<0 || y<0 || x>w || y>h)return;
      return {x,y,cd,sd,depth};
    }
    if(enabled){
      if(changed){
        for(const arrow of arrows.values())arrow.target=0;
        const field=fieldFor(time);
        if(field.bins.size)for(const {key:id,p,wind} of candidates(lon,lat,radius,w,h,field,project)){
          const arrow=arrows.get(id)||{p,alpha:0};
          Object.assign(arrow,wind,{target:wind.confidence});arrows.set(id,arrow);
        }
      }
      // Fade from orbital context to full strength at county scale. Keep
      // the mph colors and lengths identical to the legend at every zoom.
      const t=Math.min(1,Math.max(0,Math.log(zoom)/Math.log(44)));
      const visibility=.22+.78*t*t*(3-2*t);
      const now=performance.now(),step=Math.min(changed&&!fading?16:260,Math.max(1,now-lastPaint))/260;
      lastPaint=now;fading=false;
      const visible=[];
      for(const [id,a] of arrows){
        a.alpha+=Math.sign(a.target-a.alpha)*Math.min(step,Math.abs(a.target-a.alpha));
        if(!a.alpha && !a.target){arrows.delete(id);continue;}
        if(a.alpha!==a.target)fading=true;
        const point=project(a.p);
        if(!point)continue;
        const edge=Math.min(1,point.depth*3,point.x/20,(w-point.x)/20,point.y/20,(h-point.y)/20);
        visible.push({a,point,opacity:a.alpha*edge});
      }
      // During a handoff, departing and arriving anchors share the same drawing budget.
      if(visible.length>targetCount){
        visible.sort((first,second)=>second.opacity-first.opacity);
        visible.length=targetCount;
      }
      for(const {a,point,opacity} of visible){
        const {x,y,cd,sd}=point,mph=Math.hypot(a.u,a.v)*1.15077945;
        const dx=a.u*cd-a.v*a.p.sb*sd,dy=-(a.u*center.sb*sd+a.v*(a.p.cb*center.cb+a.p.sb*center.sb*cd));
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx));
        ctx.globalAlpha=opacity*visibility;
        glyph(ctx,mph);ctx.restore();
      }
      if(fading)repaint();
      const message=visible.length?'Downwind (mph)':windJob&&!reports.length?'Loading winds…':'No recent winds in view';
      if(note.textContent!==message)note.textContent=message;
      scale.hidden=!visible.length;
    }
    if(cities && zoom>=5){
      const rank=1.65+2*Math.log2(zoom/5),boxes=[];
      ctx.font='12px system-ui';ctx.lineJoin='round';
      for(const city of cities){
        if(city.rank>Math.min(10,rank))break;
        const point=project(city);if(!point)continue;
        const {x,y}=point,right=x+(city.width??=ctx.measureText(city.name).width)+12;
        if(x<3||y<11||right>w||y+6>h||boxes.some(b=>x-4<b[2]&&right>b[0]&&y-10<b[3]&&y+6>b[1]))continue;
        const offset=Math.hypot(x/w-.5,y/h-.5);
        ctx.globalAlpha=Math.min(1,Math.max(0,(rank-city.rank-.4*offset)*2.5));
        if(!ctx.globalAlpha)continue;
        boxes.push([x-4,y-10,right,y+6]);
        // Center the marker on the geographic point, even over a bright echo.
        const left=Math.round((x-2.5)*dpr)/dpr,top=Math.round((y-2.5)*dpr)/dpr;
        ctx.fillStyle='#13232b';ctx.fillRect(left-1,top-1,7,7);
        ctx.fillStyle='#ffebc7';ctx.fillRect(left,top,5,5);
        ctx.strokeStyle='#13232b';ctx.lineWidth=3;ctx.strokeText(city.name,x+7,y+4);
        ctx.fillStyle='#f2e7cf';ctx.fillText(city.name,x+7,y+4);
      }
      ctx.globalAlpha=1;
    }
  }
  return {render,setWind};
}
