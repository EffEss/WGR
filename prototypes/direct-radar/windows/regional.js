// Worker for the two encodings in Grid.cs. Transfer the decoded cells to the renderer.
function decodeRegionalGrid(){
  async function inflate(bytes,format){
    return new Uint8Array(await new Response(new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream(format))).arrayBuffer());
  }
  function echo(v){return !Number.isFinite(v)||v < -99?0:v===-99?1:Math.min(255,Math.max(2,2+Math.round((v+32)*2)));}
  async function europe(bytes,g){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=p=>view.getUint16(p,true), u32=p=>view.getUint32(p,true), dbl=p=>view.getFloat64(p,true);
    const tags={},dir=u32(4);
    if(u16(0)!==0x4949 || u16(2)!==42)throw Error('Unsupported OPERA TIFF');
    for(let i=0;i<u16(dir);i++){const p=dir+2+i*12;tags[u16(p)]=u32(p+8);}
    if(tags[256]!==g.width || tags[257]!==g.height || tags[259]!==8 || tags[277]!==2 ||
       tags[317]!==1 || tags[258]!==0x00200020 || tags[339]!==0x00030003 || tags[284]!==1)throw Error('OPERA grid changed');
    if([55,10,1950000,-2100000,298.257223563,6378137].some((v,i)=>Math.abs(dbl(tags[34736]+8*i)-v)>.0001) ||
       Math.abs(dbl(tags[33550])-g.dx)>.001 || Math.abs(dbl(tags[33550]+8)-g.dy)>.001 ||
       Math.abs(dbl(tags[33922]+24)-g.west)>.01 || Math.abs(dbl(tags[33922]+32)-g.north)>.01)throw Error('OPERA projection changed');
    const cells=new Uint8Array(g.width*g.height),tw=tags[322],th=tags[323];
    if(!tw||!th||tw*th>4000000)throw Error('Invalid OPERA tile');
    let tile=0;
    for(let y=0;y<g.height;y+=th)for(let x=0;x<g.width;x+=tw,tile++){
      const off=u32(tags[324]+tile*4),size=u32(tags[325]+tile*4);
      const raw=await inflate(bytes.subarray(off,off+size),'deflate');
      if(raw.length!==tw*th*8)throw Error('Incomplete OPERA tile');
      const values=new Float32Array(raw.buffer);
      for(let j=0;j<Math.min(th,g.height-y);j++)for(let i=0;i<Math.min(tw,g.width-x);i++)
        cells[(j+y)*g.width+x+i]=echo(values[(j*tw+i)*2]);
    }
    return cells;
  }
  async function mrms(bytes,g){
    const b=await inflate(bytes,'gzip'),v=new DataView(b.buffer);
    const u16=p=>v.getUint16(p),u32=p=>v.getUint32(p),signed=n=>n&32768?-(n&32767):n;
    let png=0,ref,binary,decimal;
    for(let p=16;p<b.length-4;){
      const n=u32(p);if(n<5 || n>b.length-p)throw Error('Invalid GRIB section');
      switch(b[p+4]){
        case 3:
          if(u16(p+12)!==0||b[p+71]!==0||u32(p+30)!==g.width||u32(p+34)!==g.height ||
            Math.abs(u32(p+63)*1e-6-g.dx)>1e-8||Math.abs(u32(p+67)*1e-6-g.dy)>1e-8||
            Math.abs(u32(p+50)*1e-6-g.dx/2-g.west)>.00001||Math.abs(u32(p+46)*1e-6+g.dy/2-g.north)>.00001)throw Error('MRMS grid changed');
          break;
        case 5:
          if(u16(p+9)!==41 || b[p+19]!==16)throw Error('Unsupported GRIB encoding');
          ref=v.getFloat32(p+11);binary=2**signed(u16(p+15));decimal=10**-signed(u16(p+17));break;
        case 6: if(b[p+5]!==255)throw Error('Unsupported GRIB bitmap');break;
        case 7: png=p+5;break;
      }
      p+=n;
    }
    if(!png || !binary || b[png+24]!==16 || b[png+25]!==0 || b[png+28]!==0 ||
       u32(png+16)!==g.width||u32(png+20)!==g.height)throw Error('Invalid MRMS PNG');
    const chunks=[];
    for(let p=png+8;p<b.length-12;){
      const size=u32(p),type=u32(p+4);
      if(type===0x49454e44)break;
      if(type===0x49444154)chunks.push(b.subarray(p+8,p+8+size));
      p+=size+12;
    }
    const rows=await inflate(await new Blob(chunks).arrayBuffer(),'deflate'),stride=2*g.width+1;
    if(rows.length!==stride*g.height)throw Error('Incomplete MRMS PNG');
    const lut=Uint8Array.from({length:65536},(_,i)=>echo((ref+i*binary)*decimal)),cells=new Uint8Array(g.width*g.height);
    for(let y=0;y<g.height;y++){
      const start=y*stride+1,filter=rows[start-1];if(filter>4)throw Error('Invalid PNG filter');
      for(let i=0;filter && i<stride-1;i++){
        const p=start+i,a=i<2?0:rows[p-2],c=i<2||!y?0:rows[p-2-stride],up=y?rows[p-stride]:0;
        let pred=a;
        if(filter===2)pred=up;
        if(filter===3)pred=(a+up)>>1;
        if(filter===4){const q=a+up-c,da=Math.abs(q-a),db=Math.abs(q-up),dc=Math.abs(q-c);pred=da<=db&&da<=dc?a:db<=dc?up:c;}
        rows[p]+=pred;
      }
      for(let x=0;x<g.width;x++){const p=start+2*x;cells[y*g.width+x]=lut[rows[p]*256+rows[p+1]];}
    }
    return cells;
  }
  onmessage=async({data:{g,bytes,packed}})=>{
    try{
      const cells=packed?await inflate(packed,'deflate'):
        g.region==='EUROPE'?await europe(bytes,g):await mrms(bytes,g);
      if(cells.length!==g.width*g.height)throw Error('Incomplete radar grid');
      const grids=overviews(cells,g);
      const transfer=Object.values(grids).map(a=>a.buffer);
      // Keep one lossless intensity plane per observation. Rebuild every zoom
      // level from it without parsing the TIFF/GRIB again after GPU eviction.
      let compressed;
      if(!packed && typeof CompressionStream==='function'){
        try{
          const stream=new Blob([cells]).stream().pipeThrough(new CompressionStream('deflate'));
          compressed=new Uint8Array(await new Response(stream).arrayBuffer());
          transfer.push(compressed.buffer);
        }catch{} // Keep the original file on runtimes without working DEFLATE.
      }
      postMessage({grids,packed:compressed},transfer);
    }catch(e){postMessage({error:String(e)});}
  };
  function overviews(cells,{width,height,region}){
    // A maximum of maxima retains the strongest echo in each original block.
    const grids={1:cells};
    if(region!=='EUROPE'){
      const stride=Math.ceil(width/8),out=grids[8]=new Uint8Array(stride*Math.ceil(height/8));
      for(let y=0;y<height;y++){
        const dst=(y>>3)*stride,start=y*width;
        for(let x=0;x<width;x++){
          const i=dst+(x>>3);
          if(cells[start+x]>out[i])out[i]=cells[start+x];
        }
      }
      return grids;
    }
    for(const step of [2,4,8]){
      const w=Math.ceil(width/2),h=Math.ceil(height/2),out=new Uint8Array(w*h);
      for(let y=0,k=0;y<height;y+=2){
        const a=y*width,b=Math.min(y+1,height-1)*width;
        for(let x=0;x<width;x+=2){
          const r=Math.min(x+1,width-1);
          out[k++]=Math.max(cells[a+x],cells[a+r],cells[b+x],cells[b+r]);
        }
      }
      grids[step]=cells=out;width=w;height=h;
    }
    return grids;
  }
}

const desktopRegional=(()=>{
  const meta={
    EUROPE:[3800,4400,0,0,1000],CONUS:[7000,3500,230,55,.01],CARIB:[3000,1500,270,25,.01],
    ALASKA:[5000,2200,184,72,.01],HAWAII:[2600,2200,196,26,.005],GUAM:[2000,1800,140,18,.005]
  };
  const cache=new Map(),inflight=new Map(),decoded=new Map(),jobs=new Map(),prefetches=new Map();
  const disk=(async()=>{try{return await caches.open('regional-radar-v1');}catch{return null;}})();
  // CacheStorage is optional (notably on iOS app://). The renderer can drop
  // textures freely without making playback a network operation.
  const replay=new Map(),evicted=new Map();
  const limit=64*1024*1024;
  let replayBytes=0;
  const keyFor=path=>path.replace('/EUROPE2/','/EUROPE/');
  function recall(key){
    const hit=replay.get(key);
    if(hit){replay.delete(key);replay.set(key,hit);}
    return hit;
  }
  function retain(key,file){
    if(replay.has(key))return;
    evicted.delete(key);
    replay.set(key,file);
    replayBytes+=(file.packed || file.bytes).byteLength;
    while(replayBytes>limit || replay.size>512){
      let old=replay.keys().next().value;
      // The newest observation is displayed first. Prefer dropping old history
      // over evicting that newest scan when the loop barely exceeds the limit.
      if(old.startsWith('/regional/frame/')){
        const prefix=old.slice(0,old.lastIndexOf('/')+1);
        for(const id of replay.keys())if(id.startsWith(prefix) && id<old)old=id;
      }
      const value=replay.get(old);
      replay.delete(old);
      replayBytes-=(value.packed || value.bytes).byteLength;
      // If even compressed history overflows and disk is unavailable, don't
      // start downloading the entire loop again on the very next lap.
      evicted.set(old,Date.now());
      if(evicted.size>512)evicted.delete(evicted.keys().next().value);
    }
  }
  function checkEviction(key){
    if(Date.now()-evicted.get(key)<300000){
      evicted.set(key,Date.now());
      throw Object.assign(Error('Radar cache capacity reached'),{evicted:true});
    }
  }
  let worker,queue=Promise.resolve(),writes=Promise.resolve();
  const compact=t=>new Date(t).toISOString().replace(/\D/g,'').slice(0,14);
  function iso(s){return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8)+'T'+s.slice(8,10)+':'+s.slice(10,12)+':'+s.slice(12,14)+'Z';}
  async function response(path){
    const r=await fetch(path,{cache:'no-store'});
    if(!r.ok)throw Error(path.split('?')[0]+' unavailable');
    return r;
  }
  async function diskHit(path){
    try{return await (await disk)?.match(path);}
    catch{return null;}
  }
  // Published frames are immutable. Cache only successfully decoded publisher bytes.
  async function frame(path,remote){
    const key=keyFor(path),entry=recall(key);
    if(entry)return entry;
    const hit=await diskHit(key);
    if(hit)return {bytes:new Uint8Array(await hit.arrayBuffer()),hit:true};
    checkEviction(key);
    let r;
    try{r=await response(remote || path);}
    catch(e){
      if(!path.includes('/EUROPE'))throw e;
      r=await response(path.includes('/EUROPE2/')?path.replace('/EUROPE2/','/EUROPE/'):path.replace('/EUROPE/','/EUROPE2/'));
    }
    return {bytes:await readWeather(r),hit:false};
  }
  function remember(path,file,packed){
    path=keyFor(path);
    retain(path,packed?{packed,hit:true}:{bytes:file.bytes,hit:true});
    if(file.hit)return;
    writes=writes.then(async()=>{
      const store=await disk;if(!store)return;
      await store.put(path,new Response(file.bytes,{headers:{'x-bytes':String(file.bytes.length)}}));
      const keys=(await store.keys()).filter(k=>new URL(k.url).pathname.startsWith('/regional/frame/'));
      let total=0;
      for(const key of keys.reverse()){
        const item=await store.match(key);if(!item)continue;
        const size=Number(item.headers.get('x-bytes'));
        if(total+size>96*1024*1024)await store.delete(key);else total+=size;
      }
    }).catch(()=>{});
    return writes;
  }
  function prefetchEurope(stamps,now){
    const newest=stamps.filter(({s})=>Date.parse(iso(s))<=now+120000)
      .reduce((a,b)=>!a || b.s>a.s?b:a,null);
    if(!newest)return;
    const endpoint='/regional/frame/'+newest.host+'/'+newest.s;
    const key=keyFor(endpoint),id='EUROPE-'+newest.s;
    if(prefetches.has(key) || decoded.has(id) || jobs.has(id) || replay.has(key))return;
    // Overlap the latest raster download with listing the older playback hours.
    const request=frame(endpoint);
    prefetches.set(key,request);
    request.catch(()=>{if(prefetches.get(key)===request)prefetches.delete(key);});
    if(prefetches.size>2)prefetches.delete(prefetches.keys().next().value);
  }
  async function imageTimeline(region,now){
    const since=now-45*60000;
    if(region==='JAPAN'){
      const rows=await (await response('/regional/japan')).json();
      return rows.filter(r=>r.basetime===r.validtime && /^\d{14}$/.test(r.basetime) &&
        r.elements?.includes('hrpns') && Date.parse(iso(r.basetime))>=since && Date.parse(iso(r.basetime))<=now+120000)
        .sort((a,b)=>a.basetime.localeCompare(b.basetime)).map(r=>{
          const time=iso(r.basetime);
          return {time,india:{time,key:'JAPAN-'+r.basetime,region,stamp:r.basetime},layers:[]};
        });
    }
    if(region==='CANADA'){
      const xml=new DOMParser().parseFromString(await (await response('/regional/canada')).text(),'text/xml');
      const layer=[...xml.getElementsByTagName('Layer')].find(n=>
        [...n.children].some(c=>c.localName==='Name' && c.textContent==='RADAR_1KM_RRAI'));
      const interval=[...layer?.children || []].find(n=>n.localName==='Dimension' && n.getAttribute('name')==='time');
      const [start,end,period]=interval?.textContent.trim().split('/') || [];
      if(period!=='PT6M' || !Number.isFinite(Date.parse(end)) || !Number.isFinite(Date.parse(start)))throw Error('Unexpected ECCC time axis');
      const frames=[];
      for(let t=Date.parse(end);t>=Math.max(since,Date.parse(start));t-=360000){
        if(t>now+120000)continue;
        const time=new Date(t).toISOString(),key='CANADA-'+compact(t);
        frames.unshift({time,india:{time,key,region,endpoint:'/regional/frame/CANADA/'+compact(t),bounds:[-141,72,89,31]},layers:[]});
      }
      return frames;
    }
    const days=[...new Set([now,since].map(t=>new Date(t+8*3600000).toISOString().slice(0,10)))];
    const results=await Promise.allSettled(days.map(async day=>(await (await response('/regional/singapore/'+day)).json()).data));
    const frames=new Map();
    for(const result of results){
      if(result.status!=='fulfilled')continue;
      const data=result.value,center=data.projection?.center;
      if(data.projection?.type!=='Azimuthal Equidistant' || !Number.isFinite(center?.longitude) || !Number.isFinite(center?.latitude))continue;
      for(const record of data.records || []){
        const t=Date.parse(record.timestamp);
        if(!(t>=since && t<=now+120000))continue;
        const url=new URL(record.image.url);
        if(url.origin!=='https://dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com' ||
           !url.pathname.startsWith('/nea-rain-radar-images/png/480km/'))continue;
        const time=new Date(t).toISOString(),key='SINGAPORE-'+compact(t);
        frames.set(t,{time,india:{time,key,region,endpoint:'/regional/frame/SINGAPORE/'+compact(t),
          remote:'/regional/sg-image?'+encodeURIComponent(url.href),bounds:[center.longitude,center.latitude,480000,0]},layers:[]});
      }
    }
    return [...frames.entries()].sort(([a],[b])=>a-b).map(([,frame])=>frame);
  }
  async function recordCatalog(cacheKey,now,frames){
    const result={checked:now,frames,offline:false};cache.set(cacheKey,result);
    const store=await disk;
    const saved=frames.map(frame=>frame.india?.remote?{...frame,india:{...frame.india,remote:undefined}}:frame);
    await store?.put('/regional/catalog/'+cacheKey,new Response(JSON.stringify(saved))).catch(()=>{});
    return result;
  }
  async function list(region,history){
    const now=Date.now(),shelf=history?125:55,cacheKey=region+(history?'2h':'');
    const prev=cache.get(cacheKey);
    if(prev && now-prev.checked<60000)return prev;
    if(inflight.has(cacheKey))return inflight.get(cacheKey);
    const job=(async()=>{
      if(['CANADA','SINGAPORE','JAPAN'].includes(region)){
        const frames=await imageTimeline(region,now);
        if(!frames.length)throw Error('No recent '+region+' observations');
        return recordCatalog(cacheKey,now,frames);
      }
      let stamps=[];
      if(region==='INDIA'){
        const manifest=await (await response('/regional/india')).json();
        stamps=manifest.layers.layer.map(l=>/^mosaic_cappi_1km_(\d{8})_(\d{4})$/.exec(l.name)).filter(Boolean)
          .map(m=>({s:m[1]+m[2]+'00',host:region}));
      }else{
        const hours=[];
        for(let t=now;t>=now-(shelf+60)*60000;t-=3600000)hours.push(compact(t).slice(0,10));
        const results=await Promise.all(hours.map(async (hour,hourIndex)=>{
          for(const host of region==='EUROPE'?['EUROPE','EUROPE2']:[region]){
            try{
              const xml=new DOMParser().parseFromString(await (await response('/regional/index/'+host+'/'+hour)).text(),'text/xml');
              const rx=region==='EUROPE'?/OPERA@(\d{8})T(\d{4})@0@DBZH\.tiff$/:/_(\d{8})-(\d{6})\.grib2\.gz$/;
              const found=[...xml.getElementsByTagName('Key')].map(k=>rx.exec(k.textContent)).filter(Boolean)
                .map(m=>({s:m[1]+m[2].padEnd(6,'0'),host}));
              if(found.length){
                if(region==='EUROPE' && hourIndex===0)prefetchEurope(found,now);
                return found;
              }
            }catch{}
          }
          return [];
        }));
        stamps=results.flat();
      }
      stamps=stamps.filter(({s})=>Date.parse(iso(s))<=now+120000).sort((a,b)=>a.s.localeCompare(b.s));
      if(!stamps.length)throw Error('No published '+region+' observations');
      const latest=Date.parse(iso(stamps.at(-1).s)), horizon=latest-(history?120:45)*60000;
      const buckets=new Map();
      for(const item of stamps)if(Date.parse(iso(item.s))>=horizon)buckets.set(Math.floor(Date.parse(iso(item.s))/300000),item);
      const frames=[...buckets.values()].map(({s,host})=>{
        const time=iso(s),key=region+'-'+s,endpoint='/regional/frame/'+host+'/'+s;
        if(region==='INDIA')return {time,india:{time,key,endpoint,bounds:[66,38,34,33]},layers:[]};
        const [width,height,west,north,dx]=meta[region];
        return {time,layers:[{id:key,utc:time,region,width,height,west,north,dx,dy:dx,endpoint,
          projection:region==='EUROPE'?'opera-laea':'geographic'}]};
      });
      return recordCatalog(cacheKey,now,frames);
    })().catch(async error=>{
      const saved=prev?.frames || await (await diskHit('/regional/catalog/'+cacheKey))?.json();
      if(!saved)throw error;
      const frames=[];
      for(const tick of saved){
        const endpoint=tick.india?.endpoint || tick.layers[0]?.endpoint;
        if(endpoint && (replay.has(keyFor(endpoint)) || await diskHit(keyFor(endpoint))))frames.push(tick);
      }
      if(!frames.length)throw error;
      const result={checked:now,frames,offline:true};cache.set(cacheKey,result);return result;
    }).finally(()=>inflight.delete(cacheKey));
    inflight.set(cacheKey,job);return job;
  }
  async function grid(g,step){
    if(decoded.has(g.id))return decoded.get(g.id)[step];
    if(!jobs.has(g.id)){
      const key=keyFor(g.endpoint);
      const fileRequest=prefetches.get(key) || frame(g.endpoint);
      prefetches.delete(key);
      // Serialize decoding, not network and disk I/O.
      const work=fileRequest.then(file=>{
        const decode=queue.then(async()=>{
          if(!worker){
            const url=URL.createObjectURL(new Blob(['('+decodeRegionalGrid.toString()+')()'],{type:'text/javascript'}));
            worker=new Worker(url);URL.revokeObjectURL(url);
          }
          const {grids,packed}=await new Promise((resolve,reject)=>{
            worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
            worker.onerror=e=>{worker.terminate();worker=null;reject(Error(e.message));};
            worker.postMessage({g,bytes:file.bytes,packed:file.packed});
          });
          if(!file.packed)remember(g.endpoint,file,packed);
          decoded.set(g.id,grids);
          if(decoded.size>(typeof decodeMobileGif==='function'?1:3))decoded.delete(decoded.keys().next().value);
          return grids;
        });
        queue=decode.catch(()=>{});
        return decode;
      });
      jobs.set(g.id,work.finally(()=>jobs.delete(g.id)));
    }
    return (await jobs.get(g.id))[step];
  }
  async function japanTile(stamp,z,x,y){
    const path='/regional/japan-tile/'+stamp+'/'+z+'/'+x+'/'+y;
    // Bitmaps are closed after drawing, so share the PNG, not the bitmap.
    const decode=file=>file.empty?null:createImageBitmap(new Blob([file.bytes],{type:'image/png'}));
    const hit=recall(path);
    if(hit)return decode(hit);
    if(inflight.has(path))return decode((await inflight.get(path)).file);
    checkEviction(path);
    const job=(async()=>{
      const r=await fetch(path,{cache:'no-store'});
      if(!r.ok && r.status!==404)throw Error('JMA radar tile unavailable');
      const file=r.ok?{bytes:await readWeather(r)}:{bytes:new Uint8Array(0),empty:true};
      const tile=await decode(file);
      retain(path,file);
      return {tile,file};
    })();
    inflight.set(path,job);
    try{return (await job).tile;}
    finally{inflight.delete(path);}
  }
  return {list,grid,frame,remember,japanTile};
})();
