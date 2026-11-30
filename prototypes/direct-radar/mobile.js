// Native transport keeps the publisher requests off the WebView origin.
const globeFetch=async(path,options)=>{
  const [_,kind,action,region,stamp]=path.split('/');
  const imd='https://dss.imd.gov.in/dwr_img/GIS/marine.php?action=';
  const canada='https://geo.weather.gc.ca/geomet?SERVICE=WMS';
  const singapore='https://api-open.data.gov.sg/v2/real-time/api/weather-radar-images/480km?date=';
  let url,fallback;
  if(kind==='feed'){
    if(action==='wind')url='https://aviationweather.gov/data/cache/metars.cache.csv.gz';
    else if(feedPaths[action]){
      const base='https://sirocco.accuweather.com/', source=feedPaths[action];
      url=base+source+'.gif';
      if(source.includes('/ei/isae'))fallback=base+source.replace('/ei/isae','/ir/isa')+'.gif';
    }
  }else if(kind==='regional'){
    const jma='https://www.jma.go.jp/bosai/jmatile/data/nowc/';
    const tile=/^\/regional\/japan-tile\/(\d{14})\/(\d+\/\d+\/\d+)$/.exec(path);
    if(action==='japan')url=jma+'targetTimes_N1.json';
    else if(tile)url=jma+tile[1]+'/none/'+tile[1]+'/surf/hrpns/'+tile[2]+'.png';
    else if(path.startsWith('/regional/sg-image?'))url=decodeURIComponent(path.slice('/regional/sg-image?'.length));
    else if(action==='singapore' && /^\d{4}-\d{2}-\d{2}$/.test(region))url=singapore+region;
    else if(action==='canada')url=canada+'&VERSION=1.3.0&REQUEST=GetCapabilities&layer=RADAR_1KM_RRAI';
    else if(action==='india')url=imd+'get_radar_mosaic_layers';
    else if(stamp && /^\d{10}(\d{4})?$/.test(stamp)){
      const list=action==='index',day=stamp.slice(0,8),clock=stamp.slice(8);
      if(region==='CANADA' && !list){
        const time=day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)+'T'+clock.slice(0,2)+':'+clock.slice(2,4)+':00Z';
        url=canada+'&VERSION=1.1.1&REQUEST=GetMap&LAYERS=RADAR_1KM_RRAI&STYLES=&SRS=EPSG:4326&BBOX=-141,41,-52,72&WIDTH=4000&HEIGHT=3000&FORMAT=image/png&TRANSPARENT=true&TIME='+time;
      }else if(region==='INDIA'){
        url=imd+'radar_tile&service=WMS&request=GetMap&version=1.1.1&layers=radar:mosaic_cappi_1km_'+day+'_'+clock.slice(0,4)+'&styles=&srs=EPSG:4326&bbox=66,5,100,38&width=3400&height=3300&format=image/png&transparent=true';
      }else{
        const eu=region==='EUROPE'||region==='EUROPE2';
        const base=eu?(region==='EUROPE'?'https://object-store.os-api.cci1.ecmwf.int':'https://s3.waw3-1.cloudferro.com')+'/openradar-24h'+(region==='EUROPE'?'-backup':''):'https://noaa-mrms-pds.s3.amazonaws.com';
        const key=eu?day.slice(0,4)+'/'+day.slice(4,6)+'/'+day.slice(6)+'/OPERA/COMP/OPERA@'+day+'T'+clock.slice(0,4)+(list?'':'@0@DBZH.tiff'):
          region+'/MergedReflectivityQCComposite_00.50/'+day+'/MRMS_MergedReflectivityQCComposite_00.50_'+day+'-'+clock+(list?'':'.grib2.gz');
        url=base+(list?'/?list-type=2&prefix=':'/')+key;
      }
    }
  }
  if(!url)return fetch(path,options);
  const request=async remote=>{
    if(window.webkit?.messageHandlers.mrww){
      const result=await window.webkit.messageHandlers.mrww.postMessage(remote);
      return new Response(result.data?Uint8Array.from(atob(result.data),c=>c.charCodeAt(0)):null,{status:result.status});
    }
    return fetch('/mrww-fetch?url='+encodeURIComponent(remote),options);
  };
  const result=await request(url);
  return result.status===404&&fallback?request(fallback):result;
};
const decodeMobileGif=input=>{
  const gif=new GifReader(input);
  const screen=new ImageData(gif.width,gif.height);
  let previous, restore;
  return {
    count:gif.numFrames(),
    frame(index){
      if(previous?.disposal===2){
        for(let y=previous.y;y<previous.y+previous.height;y++)
          screen.data.fill(0,(y*gif.width+previous.x)*4,(y*gif.width+previous.x+previous.width)*4);
      }
      if(previous?.disposal===3)screen.data.set(restore);
      previous=gif.frameInfo(index);
      restore=previous.disposal===3?screen.data.slice():null;
      gif.decodeAndBlitFrameRGBA(index,screen.data);
      return screen;
    }
  };
};

function globeDigest(algorithm, bytes){
  if(crypto.subtle)return crypto.subtle.digest(algorithm,bytes);
  let hash=2166136261;
  for(const byte of bytes) hash=Math.imul(hash^byte,16777619);
  return Uint32Array.of(bytes.length,hash).buffer;
}
