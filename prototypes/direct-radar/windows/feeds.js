// Windows transport returns original feed bytes through the app's private WebView origin.
// Count actual weather payloads for this viewer session, never cached reads,
// catalog lookups, uncompressed textures, or repeat playback of the same frames.
let downloaded=0;
async function readWeather(response){
  const bytes=new Uint8Array(await response.arrayBuffer());
  downloaded+=bytes.byteLength;
  document.getElementById('bytes').textContent=(downloaded<1048576?
    Math.ceil(downloaded/1024)+' KB':(downloaded/1048576).toFixed(1)+' MB')+' downloaded';
  return bytes;
}
const desktopFeeds=window.desktopFeeds=(()=>{
  const zones={EST:-5,EDT:-4,CST:-6,CDT:-5,MST:-7,MDT:-6,PST:-8,PDT:-7,AKST:-9,HST:-10};
  async function stored(path) {
    const cache=await caches.open('weather-v1').catch(()=>null);
    try {
      const response=await fetch(path,{cache:'no-store'});
      if(!response.ok)throw Error(response.statusText);
      return {bytes:await readWeather(response),anchor:Date.now(),cache,live:true};
    } catch(error) {
      const response=await cache?.match(path);
      if(!response)throw error;
      return {bytes:new Uint8Array(await response.arrayBuffer()),anchor:Number(response.headers.get('x-scan-anchor')),live:false};
    }
  }
  async function save(path,file) {
    if(file.cache)await file.cache.put(path,new Response(file.bytes,{headers:{'x-scan-anchor':String(file.anchor)}})).catch(()=>{});
  }
  function scanTime(image,anchor) {
    const groups=[];let word=[];
    for(let x=8;x<195;x++){
      let mask=0;
      for(let y=0;y<9;y++){
        const i=((13+y)*image.width+x)*4,d=image.data;
        if(Math.min(d[i],d[i+1],d[i+2])>235)mask|=1<<y;
      }
      if(mask)word.push(mask);
      else if(word.length){groups.push(word);word=[];}
    }
    const text=groups.map(g=>clockGlyphs[g]||([1,256].includes(g.at(-1))&&clockGlyphs[g.slice(0,-1)])||'?').join('');
    // Day of month can be one or two digits (Sirocco drops the leading zero on the 1st–9th).
    const m=/^(\d{1,2}):(\d{2})([AP])M([A-Z?]{3,4})(\d{1,2})-...-(\d{2})/.exec(text);
    if(!m)return null;
    // The daylight "D" (EDT/CDT/…) isn't in the glyph set, so a readable zone pins the offset and
    // an unreadable one tries every US offset; the day/year and "no later than the download" test
    // below still single out the real scan, so wrong offsets are discarded.
    const offsets=m[4] in zones?[zones[m[4]]]:[-4,-5,-6,-7,-8,-9,-10];
    let best=null;
    for(const offset of offsets){
      const shift=offset*3600000;
      for(let n=0;n<3;n++){
        const d=new Date(anchor+shift-n*86400000);
        if(d.getUTCDate()!==+m[5] || d.getUTCFullYear()%100!==+m[6])continue;
        const t=d.setUTCHours(+m[1]%12+12*(m[3]==='P'),+m[2],0,0)-shift;
        if(t<=anchor+120000 && (best===null || t>best))best=t;
      }
    }
    return best===null?null:new Date(best).toISOString();
  }
  async function radar(key,meta,decode,discard){
    const path='/feed/'+key,file=await stored(path);
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',file.bytes)).join('.');
    if(meta.digest===digest)return {live:file.live};
    const times=[];
    const frames=await decode(file.bytes,meta.mode===3,image=>times.push(scanTime(image,file.anchor)));
    const version=times.filter(Boolean).sort().at(-1);
    if(!version || Date.parse(version)<Date.parse(meta.version)){
      frames.forEach(discard);
      if(!version)throw Error('Unreadable Sirocco observation time');
      return {live:file.live};
    }
    await save(path,file);
    return {frames,metadata:{...meta,times,version,digest},live:file.live};
  }
  async function wind(history){
    const path='/feed/wind',file=await stored(path);
    const stream=new Blob([file.bytes]).stream();
    const text=await new Response(file.bytes[0]===31?stream.pipeThrough(new DecompressionStream('gzip')):stream).text();
    const lines=text.trim().split(/\r?\n/),fields=lines.shift().split(',');
    const columns=['station_id','longitude','latitude','observation_time','wind_dir_degrees','wind_speed_kt'].map(k=>fields.indexOf(k));
    if(columns.includes(-1))throw Error('Unknown METAR format');
    const cutoff=Date.now()/1000-10800;
    const rows=new Map(history.filter(r=>r[3]>=cutoff).map(r=>[r[0]+r[3],r]));
    for(const line of lines){
      // The quoted METAR text can contain commas. Only the first six required fields matter.
      const cells=line.match(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g);
      if(!cells)continue;
      const [id,x,y,t,dir,speed]=columns.map(i=>(cells[i]||'').replace(/,$/,''));
      const stamp=Date.parse(t)/1000;
      if(!id||!x||!y||!dir||!speed||!(stamp>=cutoff)||!(+dir>=0&&+dir<=360&&+speed>=0)||(+speed&&!+dir))continue;
      rows.set(id+stamp,[id,+x,+y,stamp,+dir,+speed]);
    }
    await save(path,file);
    return [...rows.values()];
  }
  return {radar,wind};
})();
