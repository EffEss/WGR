async function globe() {
  const $=id=>document.getElementById(id), canvas=document.querySelector('canvas');
  const gl=canvas.getContext('webgl',{alpha:false,depth:false,antialias:false});
  if(!gl) throw Error('WebGL is unavailable');
  const program=gl.createProgram();
  function shader(type,src,target=program) {
    const s=gl.createShader(type); gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(target,s);
  }
  shader(gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}');
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    uniform vec2 screen,cam,extent,maskExtent;
    uniform vec4 grid, transform, adjust, landBounds;
    uniform float zoom,mode,opacity,phase;
    uniform sampler2D tex, geographyMap, coverageMap, landDetail, weatherResult;
    const float pi=3.14159265359;
    vec2 opera(float lon,float lat){
      // EPSG method 9820, ellipsoidal Lambert Azimuthal Equal Area.
      float s=sin(lat),e=.08181919084,t=e*s;
      float q=(1.-e*e)*(s/(1.-t*t)-log((1.-t)/(1.+t))/(2.*e));
      float sb=clamp(q/1.9955310875,-1.,1.), cb=sqrt(1.-sb*sb), dl=lon-radians(10.);
      float k=6371007.18*sqrt(2./max(.000001,1.+.817942543*sb+.575299919*cb*cos(dl)));
      return vec2(1950000.+k*1.00036931*cb*sin(dl),
        -2100000.+k/1.00036931*(.575299919*sb-.817942543*cb*cos(dl)));
    }
    vec3 palette(float v){
      if(v<15.)return mix(vec3(.24,.41,.60),vec3(.30,.76,.65),clamp(v/15.,0.,1.));
      if(v<30.)return mix(vec3(.25,.63,.36),vec3(.53,.85,.27),(v-15.)/15.);
      if(v<45.)return mix(vec3(.98,.84,.30),vec3(.98,.49,.15),(v-30.)/15.);
      if(v<60.)return mix(vec3(.98,.33,.19),vec3(.77,.09,.18),(v-45.)/15.);
      return mix(vec3(.75,.38,.74),vec3(.95,.74,.97),clamp((v-60.)/10.,0.,1.));
    }
    vec3 operaPalette(float v){
      if(v<0.)return vec3(10.,130.,200.)/255.;
      if(v<6.)return vec3(10.,155.,180.)/255.;
      if(v<12.)return vec3(10.,185.,175.)/255.;
      if(v<18.)return vec3(5.,205.,170.)/255.;
      if(v<24.)return vec3(140.,230.,20.)/255.;
      if(v<30.)return vec3(240.,240.,20.)/255.;
      if(v<36.)return vec3(255.,205.,20.)/255.;
      if(v<42.)return vec3(255.,150.,50.)/255.;
      if(v<48.)return vec3(255.,80.,60.)/255.;
      if(v<54.)return vec3(250.,120.,255.)/255.;
      return vec3(190.,255.,255.)/255.;
    }
    vec3 terrainAt(vec2 baseUv,vec2 degrees){
      vec3 terrain=texture2D(geographyMap,baseUv).rgb;
      if(landBounds.z<=0.)return terrain;
      vec2 uv=vec2(mod(degrees.x-landBounds.x,360.),landBounds.y-degrees.y)/landBounds.zw;
      vec2 edge=min(uv,1.-uv);
      float weight=smoothstep(0.,.085,min(edge.x,edge.y));
      return mix(terrain,texture2D(landDetail,uv).rgb,weight);
    }
    vec4 weather(vec4 echo,float weight){
      if(phase<.5)return vec4(0.,0.,0.,weight);
      float alpha=echo.a*weight;
      return vec4(echo.rgb*alpha,alpha);
    }
    void main(){
      if(mode>6.5){gl_FragColor=texture2D(weatherResult,gl_FragCoord.xy/screen);return;}
      vec2 p=(2.*gl_FragCoord.xy-screen)/(min(screen.x,screen.y)*zoom);
      float d=dot(p,p);
      if(d>1.){if(mode>.5)discard;gl_FragColor=vec4(.043,.067,.094,1.);return;}
      float z=sqrt(1.-d), lat=asin(clamp(p.y*cos(cam.y)+z*sin(cam.y),-1.,1.));
      float lon=cam.x+atan(p.x,z*cos(cam.y)-p.y*sin(cam.y));
      vec2 baseUv=vec2(fract(.5+lon/(2.*pi)),.5-lat/pi);
      vec2 geo=vec2(degrees(lon),degrees(lat));
      if(mode<.5){
        float land=clamp((terrainAt(baseUv,geo).r*255.-20.)/41.,0.,1.);
        vec3 base=mix(vec3(21.,55.,83.),vec3(125.,108.,88.),land)/255.;
        gl_FragColor=vec4(base*(.78+.22*z),1.);return;
      }
      if(mode>5.5){
        vec2 uv;
        if(mode>6.35){
          float y=.5-log(tan(pi*.25+clamp(lat,-1.484,1.484)*.5))/(2.*pi);
          uv=vec2(fract(.5+lon/(2.*pi))-grid.x,y-grid.y)/grid.zw;
        }else if(mode>6.1){
          float phi=radians(grid.y), dl=lon-radians(grid.x);
          float q=clamp(sin(phi)*sin(lat)+cos(phi)*cos(lat)*cos(dl),-1.,1.);
          if(q<.99)discard;
          float arc=acos(q), k=arc>0.0001?arc/sin(arc):1.;
          vec2 meters=6371000.*k*vec2(cos(lat)*sin(dl),
            cos(phi)*sin(lat)-sin(phi)*cos(lat)*cos(dl));
          uv=vec2(.5)+meters*vec2(1.,-1.)/(2.*grid.z);
        }else uv=vec2(mod(geo.x-grid.x,360.),grid.y-geo.y)/grid.zw;
        if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
        gl_FragColor=weather(texture2D(tex,uv),1.);
        return;
      }
      if(mode>2.5){
        vec2 uv;
        float longitude=degrees(lon);
        if(mode<3.5){
          float merc=degrees(log(tan(pi*.25+clamp(lat,-1.566,1.566)*.5)));
          uv=(vec2(mod(longitude-grid.x,360.)*grid.y,grid.z-merc*grid.w)+transform.xy)/vec2(640.,480.);
        } else if(mode<4.5){
          float delta=mod(lon-grid.x+pi,2.*pi)-pi;
          float rho=grid.z/pow(tan(pi*.25+clamp(lat,-1.566,1.566)*.5),grid.y);
          vec2 xy=vec2(rho*sin(grid.y*delta),grid.w-rho*cos(grid.y*delta));
          float s=sin(adjust.x),c=cos(adjust.x);
          vec2 center=transform.xy+.5*transform.zw;
          xy=center+mat2(c,s,-s,c)*(xy-center);
          vec2 p=(xy-transform.xy)/transform.zw;
          p=(p-.5)*adjust.y+.5+adjust.zw;
          uv=vec2(p.x,1.-p.y);
        } else {
          float dx=mod(longitude-grid.x+180.,360.)-180.;
          // The WGR state calibration increases Y northward from the bottom of the GIF.
          vec2 pixel=vec2(dx*grid.z,(degrees(lat)-grid.y)*grid.w)+vec2(320.,240.)+transform.xy;
          uv=vec2(pixel.x,480.-pixel.y)/vec2(640.,480.);
        }
        if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
        float horizontal=mode<3.5 && transform.z>0.?1.:smoothstep(0.,.055,min(uv.x,1.-uv.x));
        float edge=horizontal*smoothstep(0.,.045,min(uv.y,1.-uv.y));
        vec4 echo=texture2D(tex,uv);
        // Feather the dry coverage edge. A real echo retains its full opacity.
        float weight=mode>3.5?mix(edge,1.,echo.a):edge;
        gl_FragColor=weather(echo,opacity*weight);
        return;
      }
      vec2 xy=mode>1.5?opera(lon,lat):vec2(grid.x+mod(degrees(lon)-grid.x,360.),degrees(lat));
      vec2 uv=(xy-grid.xy)/vec2(grid.z,-grid.w);
      if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,extent)))discard;
      float code=floor(texture2D(tex,uv).r*255.+.5);
      float covered=texture2D(coverageMap,uv*maskExtent/extent).r;
      if(code<.5)discard;
      float dbz=(code-2.)*.5-32.;
      float weight=covered>0.?1.:0.;
      if(code<1.5 || dbz<(mode>1.5?-6.:0.)){
        gl_FragColor=weather(vec4(0.),weight);
        return;
      }
      if(mode>1.5)gl_FragColor=weather(vec4(operaPalette(dbz),clamp(.48+dbz*.023,.36,1.)),1.);
      else gl_FragColor=weather(vec4(palette(dbz),clamp(.40+dbz*.025,.40,.96)),1.);
    }`);
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u=Object.fromEntries(['screen','cam','extent','maskExtent','grid','zoom','mode','transform','adjust','opacity','phase','landBounds'].map(n=>[n,gl.getUniformLocation(program,n)]));
  const fullscreen=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,fullscreen);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const p=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(p);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  function texture(linear=false) {
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,linear?gl.LINEAR:gl.NEAREST);
    for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
    return t;
  }
  const base=new Image();base.src=geography;await base.decode();
  gl.uniform1i(gl.getUniformLocation(program,'geographyMap'),1);
  gl.uniform1i(gl.getUniformLocation(program,'coverageMap'),2);
  gl.uniform1i(gl.getUniformLocation(program,'landDetail'),3);
  gl.uniform1i(gl.getUniformLocation(program,'weatherResult'),4);
  gl.activeTexture(gl.TEXTURE1);texture(true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,base);
  gl.activeTexture(gl.TEXTURE3);texture(true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,1,1,0,gl.RGB,gl.UNSIGNED_BYTE,new Uint8Array([20,36,51]));
  gl.activeTexture(gl.TEXTURE4);const weatherTarget=texture();
  const weatherFramebuffer=gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE0);
  gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  const rad=Math.PI/180, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  async function unzip(encoded){
    if(window.desktopFeeds && encoded.startsWith('/')){
      const response=await fetch(encoded);
      if(!response.ok)throw Error('Missing geography '+encoded);
      return new Uint8Array(await response.arrayBuffer());
    }
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    return new Uint8Array(await new Response(new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const boundaries={
    countries:[],
    states:window.__US_STATES_GEOJSON__.features.flatMap(({geometry:g,properties:p})=>g?
      [{name:p.name,polygons:g.type==='Polygon'?[g.coordinates]:g.coordinates}]:[])
  };
  function prepareBoundaries(features){
    return features.map(({name,polygons})=>({name,polygons:polygons.map(rings=>{
      const bounds=[180,90,-180,-90];
      for(const [x,y] of rings[0]){
        bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
        bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
      }
      return {bounds,rings};
    })}));
  }
  async function countryShapes(payload,precision=100){
    const data=await unzip(payload);
    let offset=0;
    function number(){
      let value=0,shift=0,b;
      do {b=data[offset++];value|=(b&127)<<shift;shift+=7;} while(b&128);
      return value;
    }
    const items=[];const names=new TextDecoder();
    for(let n=number();n>0;n--){
      const len=number(), name=names.decode(data.subarray(offset,offset+len));
      offset+=len;const polygons=[];
      for(let p=number();p>0;p--){
        const rings=[];
        for(let r=number();r>0;r--){
          const points=[];let x=0,y=0;
          for(let i=number();i>0;i--){
            const dx=number(),dy=number();
            x+=(dx>>1)^-(dx&1);y+=(dy>>1)^-(dy&1);
            points.push([x/precision,y/precision]);
          }
          rings.push(points);
        }
        polygons.push(rings);
      }
      items.push({name,polygons});
    }
    return items;
  }
  boundaries.states=prepareBoundaries(boundaries.states);
  const screenProgram=gl.createProgram();
  shader(gl.VERTEX_SHADER,`
    attribute vec3 position;
    uniform vec2 aspect;
    uniform vec4 camera;
    varying float facing;
    void main(){
      float x=position.x*camera.y-position.z*camera.x;
      float middle=position.x*camera.x+position.z*camera.y;
      float y=position.y*camera.w-middle*camera.z;
      facing=middle*camera.w+position.y*camera.z;
      gl_Position=vec4(vec2(x,y)*aspect,0.,1.);
    }`,screenProgram);
  shader(gl.FRAGMENT_SHADER,`
    precision mediump float;
    uniform float strength;
    varying float facing;
    void main(){
      if(facing<0.)discard;
      gl_FragColor=vec4(.54,.92,1.,strength*smoothstep(0.,.12,facing));
    }`,screenProgram);
  gl.linkProgram(screenProgram);
  if(!gl.getProgramParameter(screenProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(screenProgram));
  const lineLocations=Object.fromEntries(['aspect','camera','strength'].map(n=>[n,gl.getUniformLocation(screenProgram,n)]));
  const linePosition=gl.getAttribLocation(screenProgram,'position');
  function boundaryMesh(paths){
    const points=[],seen=new Set();
    function push(x,y){
      const c=Math.cos(y*rad);
      points.push(Math.sin(x*rad)*c,Math.sin(y*rad),Math.cos(x*rad)*c);
    }
    for(const path of paths)
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i];
        if(Math.abs(a[0]-b[0])>180 || (Math.abs(a[0])>=179.99 && a[0]===b[0]))continue;
        const keys=[a.join(','),b.join(',')].sort(),key=keys.join('/');
        if(seen.has(key))continue;
        seen.add(key);
        // Preserve long geographic parallels on the sphere. A straight segment
        // between distant projected endpoints can move the border at close zoom.
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const count=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/.22));
        for(let j=0;j<count;j++){
          push(a[0]+dx*j/count,a[1]+dy*j/count);
          push(a[0]+dx*(j+1)/count,a[1]+dy*(j+1)/count);
        }
      }
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(points),gl.STATIC_DRAW);
    return {buffer,count:points.length/3};
  }
  async function sharedBoundaryMeshes(payload){
    const groups=await countryShapes(payload,1000);
    return Object.fromEntries(groups.map(({name,polygons})=>[name,boundaryMesh(polygons.flat())]));
  }
  let overviewLines, detailedLines, detailedCountries, loadingGeography;
  let landCanvas, landKey='', landBounds=[0,0,0,0];
  const positions={jp:[138,37,13],ca:[-94,52,5],sg:[103.97,1.35,20],world:[-49,42,.91],us:[-98,38,2.8],il:[-89,40,17],chi:[-87.65,41.88,44],la:[-91.8,30.9,15],
    ne:[-74,42.5,6.4],ny:[-75,42.7,16],eu:[11,51,3.6],
    asia:[104,39,2.2],india:[79,21,3.7],mide:[46,27,3.7],sam:[-64,-4,2.6],afr:[20,18,2.7],aus:[136,-28,3.2],
    gu:[144.8,13.4,16],hi:[-157,21,12],ak:[-151,63,6],cam:[-89.6,20.2,8],car:[-70,19,7]};
  const snapshotCatalog=window.siroccoCatalog;
  const catalog={...snapshotCatalog};
  const gifTextures=new Map(), gifJobs=new Map(), gifBytes=new Map();
  const livePayloads=new Map(), liveChecks=new Map(), retiredTextures=[];
  let lastLiveContact=0;
  let gifSelection=[];
  function withinRing(x,y,ring){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [ax,ay]=ring[i], [bx,by]=ring[j];
      if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
    }
    return inside;
  }
  function placeAt(features,x,y){
    return features.find(f=>f.polygons.some(({bounds:[west,south,east,north],rings:[outer,...holes]})=>
      x>=west && x<=east && y>=south && y<=north && withinRing(x,y,outer) &&
      !holes.some(ring=>withinRing(x,y,ring))))?.name || '';
  }
  const stateRedirects={
    Connecticut:'NY',Delaware:'VA',Massachusetts:'NY',Maryland:'VA',Maine:'NH',
    'North Carolina':'SC','New Jersey':'PA','Rhode Island':'NY',Vermont:'NH','West Virginia':'VA'
  };
  function nearestCoastalState(x,y){
    const latitudeScale=Math.cos(y*rad);
    let closest=.95,name='';
    for(const feature of boundaries.states)for(const {bounds,rings} of feature.polygons){
      if(x<bounds[0]-2 || x>bounds[2]+2 || y<bounds[1]-1 || y>bounds[3]+1)continue;
      for(let i=1;i<rings[0].length;i++){
        const [ax,ay]=rings[0][i-1], [bx,by]=rings[0][i];
        const vx=(bx-ax)*latitudeScale,vy=by-ay;
        const px=(x-ax)*latitudeScale,py=y-ay;
        const t=clamp((px*vx+py*vy)/(vx*vx+vy*vy || 1),0,1);
        const distance=Math.hypot(px-t*vx,py-t*vy);
        if(distance<closest){closest=distance;name=feature.name;}
      }
    }
    return name;
  }
  let [lon,lat,zoom]=positions.world, archiveTicks=[],europeTicks=[],ticks=[],index=0,playing=true,clock,revision=0;
  let raf=0,layers=[],active=new Set(),displayedTick=null,displayedGifs=[],coverageGrids=new Map(),displayedIndia;
  let europeHistory=false, warmingWindow;
  const previews=new Set();
  const europeInView=()=>lat>=33 && lat<=71 && lon>=-23 && lon<=44 && zoom>=1.55;
  const indiaInView=()=>lat>=6 && lat<=36 && lon>=67 && lon<=98 && zoom>=2.15;
  let indiaTicks=[], indiaManifest;
  let regionalKey='',regionalTicks=[],regionalJob=null,regionalChecked=0,regionalIssue='';
  // Only the phone build inlines mobile.js (decodeMobileGif); desktop and the browser
  // preview do not. Phones can't decode the giant native CONUS grid smoothly, so they
  // ride the lighter Sirocco level-of-detail pyramid and cap concurrent feed downloads.
  const mobile=typeof decodeMobileGif==='function';
  function desktopRegion(){
    if(!window.desktopFeeds)return '';
    if(indiaInView())return 'INDIA';
    if(zoom>=5 && lat>=24 && lat<=47 && lon>=122 && lon<=147 &&
       placeAt(detailedCountries || boundaries.countries,lon,lat)==='Japan')return 'JAPAN';
    if(zoom>=6 && lat>=-3 && lat<=6 && lon>=99.5 && lon<=108.5)return 'SINGAPORE';
    if(zoom>=2.15 && lat>=41 && lat<=72 && lon>=-141 && lon<=-52 &&
       placeAt(detailedCountries || boundaries.countries,lon,lat)==='Canada')return 'CANADA';
    if(europeInView())return 'EUROPE';
    if(zoom<2)return '';
    const east=(lon+360)%360;
    if(lat>=10 && lat<=25 && east>=270 && east<=300)return 'CARIB';
    if(lat>=15 && lat<=26 && east>=196 && east<=209)return 'HAWAII';
    if(lat>=9 && lat<=18 && east>=140 && east<=150)return 'GUAM';
    if(lat>=50 && lat<=72 && east>=184 && east<=234)return 'ALASKA';
    // Phones stay on the lightweight Sirocco US pyramid instead of the 24.5M-cell MRMS grid.
    if(lat>=20 && lat<=55 && east>=230 && east<=300 && !mobile &&
       !gifSelection.some(f=>catalog[f.key].mode>3 && gifTextures.has(f.key)))return 'CONUS';
    return '';
  }
  function requestRegional(){
    const region=desktopRegion(),key=region+(region==='EUROPE' && europeHistory?'2h':'');
    if(regionalKey!==key){
      regionalKey=key;regionalTicks=[];regionalJob=null;regionalChecked=0;regionalIssue='';
    }
    if(!region || regionalJob || Date.now()-regionalChecked<60000)return;
    regionalChecked=Date.now();
    const job=desktopRegional.list(region,europeHistory).then(({frames,offline})=>{
      if(regionalJob!==job)return;
      const enteringRegion=['EUROPE','CANADA','SINGAPORE','JAPAN'].includes(region) && !regionalTicks.length;
      regionalTicks=frames;
      if(enteringRegion){ticks=frames;index=frames.length-1;}regionalIssue=offline?'Offline · cached '+region+' radar':'';
    }).catch(()=>{
      if(regionalJob===job)regionalIssue=region+' feed unavailable';
    }).finally(()=>{
      if(regionalJob!==job)return;
      regionalJob=null;refreshView();
    });
    regionalJob=job;
  }
  const indiaImages=new Map(), indiaDownloads=new Map();
  const projectedLon=x=>((x+540)%360+360)%360-180;
  const raw=new Map(),loaded=new Map(),pending=new Map(),maxTexture=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const budget=128*1024*1024;
  let held=0;
  function script(src,timeout=15000) {
    return new Promise((res,rej)=>{
      const s=document.createElement('script');s.src=src;
      function finish(error){clearTimeout(timer);s.remove();if(error)rej(error);else res();}
      const timer=setTimeout(()=>finish(Error('Timed out '+src)),timeout);
      s.onload=()=>finish();s.onerror=()=>finish(Error('Missing '+src));
      document.head.append(s);
    });
  }
  function requestIndia(){
    if(window.desktopFeeds)return;
    if(!indiaInView() || indiaManifest)return;
    indiaManifest=script('imagery/india-observations.js').then(()=>{
      indiaTicks=(window.indiaObservations || []).map(india=>({time:india.time,india,layers:[]}));
      if(indiaInView())refreshView();
    }).catch(error=>console.warn('IMD timeline',error));
  }
  window.receiveIndia=(key,payload)=>indiaImages.set(key,payload);
  function japanFrame(frame){
    const z=zoom>=48?8:zoom>=24?7:zoom>=12?6:5, n=2**z;
    const x=Math.floor((lon+180)/360*n);
    const y=Math.floor((.5-Math.log(Math.tan(Math.PI/4+lat*rad/2))/(2*Math.PI))*n);
    const left=Math.max(0,x-2),top=Math.max(0,y-2),width=Math.min(5,n-left),height=Math.min(5,n-top);
    return {...frame,key:[frame.key,z,left,top].join('-'),bounds:[left/n,top/n,width/n,height/n],tiles:{z,left,top,width,height}};
  }
  async function loadJapan(frame){
    const {z,left,top,width,height}=frame.tiles;
    const surface=new OffscreenCanvas(width*256,height*256),ctx=surface.getContext('2d');
    const loads=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)
      loads.push(desktopRegional.japanTile(frame.stamp,z,left+x,top+y).then(tile=>{
        if(!tile)return;
        ctx.drawImage(tile,x*256,y*256);tile.close();
      }));
    const results=await Promise.allSettled(loads);
    if(results.some(r=>r.status==='rejected'))throw Error('Incomplete JMA radar frame');
    return surface.transferToImageBitmap();
  }
  function loadIndia(frame){
    if(!frame || frame.empty)return Promise.resolve(null);
    if(frame.region==='JAPAN')frame=japanFrame(frame);
    if(!indiaDownloads.has(frame.key)){
      const job=(async()=>{
        let im,bounds=frame.bounds;
        if(frame.region==='JAPAN')im=await loadJapan(frame);
        else if(frame.endpoint){
          const file=await desktopRegional.frame(frame.endpoint,frame.remote);
          im=await createImageBitmap(new Blob([file.bytes],{type:'image/png'}));
          if(frame.region==='CANADA' || frame.region==='SINGAPORE'){
            const [w,h]=frame.region==='CANADA'?[4000,3000]:[480,480];
            if(im.width!==w || im.height!==h){im.close();throw Error('Regional raster dimensions changed');}
            desktopRegional.remember(frame.endpoint,file);
          }else{
            if(im.width!==3400 || im.height!==3300){im.close();throw Error('IMD raster dimensions changed');}
            // Preserve every echo while avoiding a 45 MB mostly transparent GPU texture per frame.
            const ctx=new OffscreenCanvas(im.width,im.height).getContext('2d',{willReadFrequently:true});
            ctx.drawImage(im,0,0);
            const {data}=ctx.getImageData(0,0,im.width,im.height);
            let left=im.width,top=im.height,right=-1,bottom=-1;
            for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){
              if(!data[(y*im.width+x)*4+3])continue;
              if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;bottom=y;
            }
            desktopRegional.remember(frame.endpoint,file);
            if(right<0){im.close();return null;}
            const w=right-left+1,h=bottom-top+1;
            const crop=await createImageBitmap(im,left,top,w,h);im.close();im=crop;
            bounds=[66+left*.01,38-top*.01,w*.01,h*.01];
          }
        }else{
          await script('imagery/'+frame.key+'.js');
          im=new Image();im.src='data:image/png;base64,'+indiaImages.get(frame.key);
          indiaImages.delete(frame.key);await im.decode();
        }
        const t=texture();
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
        im.close?.();
        return {frame:{...frame,bounds},t};
      })().then(result=>{
        for(const [key,old] of indiaDownloads){
          if(indiaDownloads.size<=7)break;
          if(key===frame.key || key===displayedIndia?.frame.key)continue;
          indiaDownloads.delete(key);old.then(item=>{if(item)gl.deleteTexture(item.t);}).catch(()=>{});
        }
        return result;
      }).catch(error=>{indiaDownloads.delete(frame.key);throw error;});
      indiaDownloads.set(frame.key,job);
    }
    return indiaDownloads.get(frame.key);
  }
  async function requestGeography(preload=false){
    if((zoom<2.2 && !preload) || detailedCountries || loadingGeography)return;
    loadingGeography=true;
    try{
      if(!window.countryDetail || !window.boundaryLines_detail)
        await Promise.all([script('country-detail.js'),script('boundary-lines-detail.js')]);
      const [countries,lines]=await Promise.all([countryShapes(window.countryDetail),sharedBoundaryMeshes(window.boundaryLines_detail)]);
      detailedCountries=prepareBoundaries(countries);
      detailedLines=lines;
      if(window.desktopFeeds){
        boundaries.countries=detailedCountries;
        overviewLines=lines;
      }
      updateLand();
      repaint();
    }catch(error){console.warn('Detailed geography',error);}
    finally{loadingGeography=false;}
  }
  function updateLand(){
    if(zoom<2.2 || !detailedCountries){landBounds=[0,0,0,0];landKey='';return;}
    const tier=2**Math.floor(Math.log2(zoom));
    const h=205/tier, w=Math.min(359, h*canvas.width/canvas.height/Math.max(.22,Math.cos(lat*rad)));
    const centerX=Math.round(lon/(w/4))*(w/4), centerY=Math.round(lat/(h/4))*(h/4);
    const west=centerX-w/2, north=centerY+h/2;
    const key=[west,north,w,h].map(x=>x.toFixed(3)).join('/');
    if(landKey===key)return;
    landKey=key;
    landBounds=[west,north,w,h];
    if(!landCanvas){
      landCanvas=document.createElement('canvas');landCanvas.width=1536;landCanvas.height=1024;
    }
    const ctx=landCanvas.getContext('2d'), nx=landCanvas.width, ny=landCanvas.height;
    ctx.fillStyle='#142433';ctx.fillRect(0,0,nx,ny);ctx.fillStyle='#3d565d';
    for(const feature of detailedCountries)for(const {bounds:[x0,y0,x1,y1],rings} of feature.polygons){
      if(y1<north-h || y0>north)continue;
      for(const shift of [-360,0,360]){
        if(x1+shift<west || x0+shift>west+w)continue;
        ctx.beginPath();
        for(const ring of rings){
          ring.forEach(([x,y],i)=>{
            const px=(x+shift-west)*nx/w,py=(north-y)*ny/h;
            if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
          });
          ctx.closePath();
        }
        ctx.fill('evenodd');
      }
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,landCanvas);
    gl.activeTexture(gl.TEXTURE0);
  }
  window.receiveSirocco=(key,data)=>gifBytes.set(key,data);
  window.receiveLiveSirocco=(key,metadata,payload)=>{
    lastLiveContact=Date.now();
    if(metadata && payload)livePayloads.set(key,{metadata,payload});
  };
  async function decodeGif(payload,satellite,readTime){
    const input=typeof payload==='string'?Uint8Array.from(atob(payload),c=>c.charCodeAt(0)):payload;
    if(!window.ImageDecoder && typeof decodeMobileGif==='function'){
      const gif=decodeMobileGif(input),frames=[];
      try{
        for(let i=0;i<gif.count;i++){
          const frame=gif.frame(i);
          if(readTime)readTime(frame);
          const pixels=extractSiroccoWeather(frame,satellite);
          frames.push(texture(satellite));
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        }
        return frames;
      }catch(error){frames.forEach(t=>gl.deleteTexture(t));throw error;}
    }
    const decoder=new ImageDecoder({type:'image/gif',data:input});
    const frames=[];
    const imageCanvas=new OffscreenCanvas(640,480);
    const context=imageCanvas.getContext('2d',{willReadFrequently:true});
    try{
      await decoder.tracks.ready;
      for(let i=0;i<decoder.tracks.selectedTrack.frameCount;i++){
        const {image}=await decoder.decode({frameIndex:i});
        const t=texture(satellite);
        frames.push(t);
        try{
          context.clearRect(0,0,640,480);context.drawImage(image,0,0,640,480);
          const raw=context.getImageData(0,0,640,480);
          if(readTime)readTime(raw);
          const pixels=extractSiroccoWeather(raw,satellite);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        }finally{image.close();}
      }
    }catch(error){frames.forEach(t=>gl.deleteTexture(t));throw error;}
    finally{decoder.close();}
    return frames;
  }
  function cacheGif(key,frames){
    gifTextures.set(key,frames);
    for(const [old,items] of gifTextures){
      if(gifTextures.size<=9)break;
      if(old===key || gifSelection.some(f=>f.key===old) || displayedGifs.some(f=>f.key===old))continue;
      items.forEach(t=>gl.deleteTexture(t));
      gifTextures.delete(old);liveChecks.delete(old);
      catalog[old]=snapshotCatalog[old];
    }
  }
  function prepareGif(key) {
    if(window.desktopFeeds)return;
    if(gifTextures.has(key) || !window.ImageDecoder)return;
    if(gifJobs.has(key))return gifJobs.get(key);
    const job=(async()=>{
      await script('imagery/'+key+'.js');
      const payload=gifBytes.get(key);
      gifBytes.delete(key);
      cacheGif(key,await decodeGif(payload,catalog[key].mode===3));
      if(gifSelection.some(f=>f.key===key))refreshView();
    })().catch(error=>console.warn('Sirocco '+key,error)).finally(()=>gifJobs.delete(key));
    gifJobs.set(key,job);
    return job;
  }
  // allSettled with a worker-pool cap. Phones throttle to two parallel feed fetches so a
  // zoom that pulls several Sirocco GIFs at once doesn't trip the CDN's rate limiting.
  async function settledPool(items,limit,task){
    const results=new Array(items.length);
    let next=0;
    async function worker(){
      while(next<items.length){
        const i=next++;
        try{results[i]={status:'fulfilled',value:await task(items[i])};}
        catch(reason){results[i]={status:'rejected',reason};}
      }
    }
    await Promise.all(Array.from({length:Math.max(1,Math.min(limit,items.length))},worker));
    return results;
  }
  async function refreshSirocco(keys=gifSelection.map(f=>f.key)){
    if(!window.ImageDecoder && typeof decodeMobileGif!=='function')return;
    const interval=window.desktopFeeds?295000:55000;
    const available=[...new Set(keys)].filter(key=>catalog[key] && Date.now()-(liveChecks.get(key)||0)>=interval);
    if(!available.length)return;
    // Reserve every target up front so overlapping refreshes don't re-queue the same feed.
    available.forEach(key=>liveChecks.set(key,Date.now()));
    const origin=location.protocol==='file:'?'http://127.0.0.1:8776':'';
    const loaded=await settledPool(available,mobile?2:available.length,async key=>{
      if(window.desktopFeeds){
        try{
          const next=await desktopFeeds.radar(key,catalog[key],decodeGif,t=>gl.deleteTexture(t));
          if(next.live)lastLiveContact=Date.now();
          if(!next.frames)return false;
          retiredTextures.push(...(gifTextures.get(key)||[]));
          cacheGif(key,next.frames);catalog[key]=next.metadata;
          return true;
        }catch(error){
          liveChecks.set(key,Date.now()-interval+55000);
          throw error;
        }
      }
      // Complete any snapshot decode before replacing both its frames and timestamps.
      await prepareGif(key);
      await script(origin+'/live/'+key+'.js?'+encodeURIComponent(catalog[key].version || ''));
      const next=livePayloads.get(key);
      livePayloads.delete(key);
      if(!next)return false;
      if(next.metadata.version===catalog[key].version)return false;
      const previous=catalog[key].times.filter(Boolean).sort().at(-1);
      if(Date.parse(next.metadata.version)<Date.parse(previous))return false;
      const frames=await decodeGif(next.payload,next.metadata.mode===3);
      retiredTextures.push(...(gifTextures.get(key) || []));
      cacheGif(key,frames);
      catalog[key]=next.metadata;
      return true;
    });
    if(loaded.some(r=>r.status==='fulfilled' && r.value))await timeline(true);
    else if(loaded.some(r=>r.status==='fulfilled') && displayedTick)updateStatus('');
  }
  const distance=([x,y])=>Math.hypot(((((lon-x+540)%360+360)%360)-180)*Math.cos(lat*rad),lat-y);
  function regionalSatellite(){
    if(zoom<1.25)return null;
    const target=Math.min(canvas.clientWidth,canvas.clientHeight)*zoom*rad/2;
    const mercator=Math.asinh(Math.tan(lat*rad))/rad;
    const options=Object.entries(catalog).flatMap(([key,f])=>{
      if(key==='world'||f.mode!==3 || !f.times.some(Boolean))return [];
      const [west,sx,equator,sy]=f.a;
      const x=((lon-west+360)%360)*sx, y=equator-mercator*sy;
      if(x<35 || x>605 || y<25 || y>455)return [];
      const pixels=Math.min(sx,sy)/Math.cos(lat*rad);
      const edge=Math.min(x,640-x,y,480-y);
      const score=Math.abs(Math.log2(pixels/target))+.35*(1-edge/240);
      return [{key,score,edge}];
    });
    options.sort((a,b)=>a.score-b.score || b.edge-a.edge);
    return options[0]?.key;
  }
  function chooseGifs() {
    const candidates=Object.entries(catalog);
    const result=[];
    function add(key,opacity=1){if(catalog[key] && opacity>0)result.push({key,opacity});}
    add('world');
    const overUs=lon> -135 && lon< -60 && lat>=24 && lat<54;
    const satellite=!overUs && regionalSatellite();
    if(satellite)add(satellite,clamp((zoom-1.25)/.65,0,1));
    if(zoom<1.55)add('USA');
    else if(overUs)add('USA',clamp((zoom-1.25)/.7,0,1));
    if(zoom>2.7 && overUs){
      const sectors=candidates.filter(([key,f])=>key!=='USA' && f.mode===4);
      sectors.sort((a,b)=>distance(a[1].center)-distance(b[1].center));
      if(sectors.length)add(sectors[0][0],clamp((zoom-2.7)/2.5,0,1));
      if(zoom>7){
        const state=placeAt(boundaries.states,lon,lat) || nearestCoastalState(lon,lat);
        const states=candidates.filter(([,f])=>f.mode===5 && state && f.name===state);
        let local=states[0]?.[0] || stateRedirects[state];
        if(state==='California')local=lat>=39?'NORCAL':lat>=36?'CENTRALCAL':'SOCAL';
        if(state==='Texas')local=lat<29.3?'TXS':lon< -100?'TXW':'TXE';
        if(local)add(local,clamp((zoom-7)/4,0,1));
      }
    }
    gifSelection=result;
    result.forEach(({key})=>prepareGif(key));
  }
  function gifFrame(key,time,allowEarliest=false) {
    const f=catalog[key], frames=gifTextures.get(key);
    if(!frames || !time)return null;
    const selected=Date.parse(time);
    let best=-1,bestTime=-Infinity;
    f.times.forEach((utc,i)=>{
      if(!utc || !frames[i])return;
      const t=Date.parse(utc);
      if(t<=selected && t>bestTime){best=i;bestTime=t;}
    });
    if(best<0 && allowEarliest)best=f.times.findIndex((utc,i)=>utc && frames[i]);
    if(best<0)return null;
    return {frame:frames[best], time:f.times[best]};
  }
  function playbackGifs(){
    if(!archiveTicks.length)return [];
    const latest=Date.parse(archiveTicks.at(-1).time);
    let oldestCommon=-Infinity;
    return gifSelection.filter(({key})=>{
      if(!gifTextures.has(key))return false;
      const scans=catalog[key].times.filter(Boolean).map(Date.parse);
      if(catalog[key].mode===3)return scans.length>0;
      if(scans.length<2 || latest-Math.max(...scans)>15*60000)return false;
      const start=Math.max(oldestCommon,Math.min(...scans));
      const end=Math.max(...scans);
      if(archiveTicks.filter(({time})=>Date.parse(time)>=start && Date.parse(time)<=end).length<2)return false;
      oldestCommon=start;
      return true;
    });
  }
  function updatePlaybackWindow(gifs){
    const previous=ticks[index]?.time;
    if(regionalKey && regionalTicks.length){
      ticks=regionalTicks;index=ticks.findIndex(t=>t.time===previous);
      if(index<0)index=ticks.length-1;
      $('time').max=ticks.length-1;return;
    }
    if(indiaInView() && indiaTicks.length>1){
      ticks=indiaTicks;
      index=ticks.findIndex(t=>t.time===previous);
      if(index<0)index=ticks.length-1;
      $('time').max=ticks.length-1;
      return;
    }
    if(europeHistory && europeTicks.length){
      ticks=europeTicks;
      index=ticks.findIndex(t=>t.time===previous);
      if(index<0)index=ticks.length-1;
      $('time').max=ticks.length-1;
      return;
    }
    if(!archiveTicks.length)return;
    const radar=gifs.filter(({key})=>catalog[key].mode>3 && zoom>=1.55);
    const bounds=radar.map(({key})=>catalog[key].times.filter(Boolean).map(Date.parse));
    const oldest=bounds.length?Math.max(...bounds.map(times=>Math.min(...times))):-Infinity;
    const newest=bounds.length?Math.max(...bounds.at(-1)):Infinity;
    const selection=archiveTicks.filter(t=>Date.parse(t.time)>=oldest && Date.parse(t.time)<=newest);
    ticks=selection.length>1?selection:archiveTicks;
    index=ticks.findIndex(t=>t.time===previous);
    if(index<0)index=ticks.length-1;
    $('time').max=ticks.length-1;
  }
  function drawGifs(satellite) {
    for(const {key,opacity,image} of displayedGifs){
      const f=catalog[key];
      if((f.mode===3)!==satellite)continue;
      const detail=satellite? satelliteDetail(key):1;
      if(detail<=0)continue;
      const transform=f.mode===3?[f.offset || 0,f.offset || 0,key==='world'?1:0,0]:f.b;
      gl.uniform1f(u.mode,f.mode);gl.uniform4fv(u.grid,f.a);
      gl.uniform4fv(u.transform,[transform[0],transform[1],transform[2] || 0,transform[3] || 0]);
      if(f.c)gl.uniform4fv(u.adjust,f.c);
      gl.uniform1f(u.opacity,opacity*detail);
      gl.bindTexture(gl.TEXTURE_2D,image.frame);
      drawWeatherSource();
    }
  }
  function satelliteDetail(key){
    const f=catalog[key];
    const scale=Math.min(canvas.clientWidth,canvas.clientHeight)*zoom*rad/2;
    const pixelsPerDegree=Math.min(f.a[1],f.a[3])/Math.max(.3,Math.cos(lat*rad));
    return clamp((21-scale/pixelsPerDegree)/12,0,1);
  }
  window.receiveGrid=(key,data)=>raw.set(key,data);
  function prune() {
    for(const [key,item] of loaded){
      if(held<=budget)break;
      if(active.has(key))continue;
      gl.deleteTexture(item.t);held-=item.size;loaded.delete(key);
    }
  }
  function load(f,step) {
    const key=f.id+'-'+step;
    if(loaded.has(key)){
      const value=loaded.get(key);loaded.delete(key);loaded.set(key,value);return Promise.resolve(value);
    }
    if(pending.has(key))return pending.get(key);
    const fetchGrid=(async()=>{
      let data;
      if(f.endpoint)data=await desktopRegional.grid(f,step);
      else{
        await script('observations/'+key+'.js');
        const encoded=raw.get(key);raw.delete(key);data=await unzip(encoded);
      }
      const w=Math.ceil(f.width/step),h=Math.ceil(f.height/step);
      if(data.length!==w*h)throw Error('Incomplete grid '+key);
      const t=texture();gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,w,h,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,data);
      const item={t,size:data.length,step,w,h};loaded.set(key,item);held+=item.size;prune();return item;
    })().finally(()=>pending.delete(key));
    pending.set(key,fetchGrid);return fetchGrid;
  }
  async function warmEuropeanFrames(){
    if(warmingWindow===ticks || !europeInView() || zoom>=6)return;
    const windowToWarm=ticks;
    warmingWindow=windowToWarm;
    try{
      const nearby=ticks.slice(index).concat(ticks.slice(0,index)).flatMap(t=>t.layers)
        .filter(f=>f.region==='EUROPE' && previews.has(f.id));
      for(let i=0;i<nearby.length && warmingWindow===windowToWarm && europeInView() && zoom<6;i+=2)
        await Promise.allSettled(nearby.slice(i,i+2).map(f=>load(f,4)));
    }finally{if(warmingWindow===windowToWarm)warmingWindow=null;}
  }
  function drawWeatherSource(){
    // A clear pixel from a finer covered scan removes the coarser echo below it.
    gl.uniform1f(u.phase,0);
    gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.uniform1f(u.phase,1);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  const annotations=globeAnnotations(script,unzip,repaint);
  function draw(){
    raf=0;
    gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,fullscreen);
    gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
    gl.uniform2f(u.cam,lon*rad,lat*rad);gl.uniform1f(u.zoom,zoom);
    gl.uniform4fv(u.landBounds,landBounds);
    gl.bindFramebuffer(gl.FRAMEBUFFER,weatherFramebuffer);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    drawGifs(true);
    for(const {grid:f,item,mask} of layers){
      const width=item.w*item.step,height=item.h*item.step;
      gl.uniform2f(u.extent,f.width/width,f.height/height);
      gl.uniform2f(u.maskExtent,f.width/(mask.w*mask.step),f.height/(mask.h*mask.step));
      gl.uniform4f(u.grid,f.west,f.north,f.dx*width,f.dy*height);
      gl.uniform1f(u.mode,f.projection==='opera-laea'?2:1);
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,mask.t);gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,item.t);drawWeatherSource();
    }
    drawGifs(false);
    if(displayedIndia){
      gl.uniform1f(u.phase,1);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(u.mode,displayedIndia.frame.region==='JAPAN'?6.4:displayedIndia.frame.region==='SINGAPORE'?6.25:6);gl.uniform4fv(u.grid,displayedIndia.frame.bounds);
      gl.bindTexture(gl.TEXTURE_2D,displayedIndia.t);gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(u.mode,0);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,weatherTarget);
    gl.uniform1f(u.mode,7);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindTexture(gl.TEXTURE_2D,null);gl.activeTexture(gl.TEXTURE0);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    if(linePosition!==p)gl.disableVertexAttribArray(p);
    gl.useProgram(screenProgram);
    const min=Math.min(canvas.width,canvas.height)*zoom;
    gl.uniform2f(lineLocations.aspect,min/canvas.width,min/canvas.height);
    gl.uniform4f(lineLocations.camera,Math.sin(lon*rad),Math.cos(lon*rad),Math.sin(lat*rad),Math.cos(lat*rad));
    gl.enableVertexAttribArray(linePosition);
    function outline(mesh,alpha){
      if(!mesh)return;
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);gl.vertexAttribPointer(linePosition,3,gl.FLOAT,false,0,0);
      gl.uniform1f(lineLocations.strength,alpha);gl.drawArrays(gl.LINES,0,mesh.count);
    }
    const visibleLines=(zoom>=2.2 && detailedLines) || overviewLines;
    if(visibleLines){
      outline(visibleLines.coast,.58);
      outline(visibleLines.international,.72);
      if(zoom>1.35)outline(visibleLines.states,clamp((zoom-1.35)*.7,0,.56));
    }
    if(linePosition!==p)gl.disableVertexAttribArray(linePosition);
    annotations.render(lon,lat,zoom,displayedTick?.time);
  }
  function repaint(){if(!raf)raf=requestAnimationFrame(draw);}
  function wantsNative(f){
    if(zoom<2 || Math.max(f.width,f.height)>maxTexture)return false;
    const eu=f.projection==='opera-laea';
    const midLat=eu?53:f.north-f.height*f.dy/2,midLon=eu?12:f.west+f.width*f.dx/2;
    const halfLat=eu?23:f.height*f.dy/2,halfLon=eu?44:f.width*f.dx/2;
    const radius=Math.asin(Math.min(1,Math.hypot(canvas.width,canvas.height)/(Math.min(canvas.width,canvas.height)*zoom)))/rad;
    return Math.abs(lat-midLat)<halfLat+radius && Math.abs(((lon-midLon+540)%360+360)%360-180)<halfLon+radius/Math.max(.12,Math.cos(lat*rad));
  }
  let clockZone,displayClock,displaySeconds,displayDate,lastStatusFailure='';
  function updateClockZone(){
    const zone=zoom<1.55?'UTC':tzlookup(lat,projectedLon(lon));
    if(zone===clockZone)return false;
    const options={timeZone:zone,hour:'numeric',minute:'2-digit',timeZoneName:'short'};
    if(zone==='UTC')options.hourCycle='h23';
    // Older system runtimes may not yet recognize a newly created IANA zone.
    try{displayClock=new Intl.DateTimeFormat(undefined,options);}
    catch{options.timeZone='UTC';options.hourCycle='h23';displayClock=new Intl.DateTimeFormat(undefined,options);}
    displaySeconds=new Intl.DateTimeFormat(undefined,{...options,second:'2-digit'});
    displayDate=new Intl.DateTimeFormat('sv-SE',{timeZone:options.timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
    clockZone=zone;return true;
  }
  function updateStatus(failure){
    lastStatusFailure=failure;
    updateClockZone();
    const tick=displayedTick;
    const local=t=>displayClock.format(new Date(t));
    const first=new Date(ticks[0].time),last=new Date(ticks.at(-1).time);
    const firstDate=displayDate.format(first),lastDate=displayDate.format(last);
    const range=firstDate===lastDate?firstDate+' · '+local(first)+'–'+local(last):
      firstDate+' '+local(first)+'–'+lastDate+' '+local(last);
    $('time').value=index;
    $('stamp').textContent=local(tick.time);
    $('stamp').dateTime=tick.time;
    $('stamp').title=displayClock.resolvedOptions().timeZone+' · '+new Date(tick.time).toISOString();
    const opera=layers.find(({grid})=>grid.region==='EUROPE' && europeInView());
    const detail=layers.filter(f=>f.item.step===1 && f.grid.region!=='EUROPE').map(({grid:f})=>f.region+' '+displaySeconds.format(new Date(f.utc))).join(' · ');
    const radar=displayedGifs.filter(f=>catalog[f.key].mode>3).at(-1);
    const satellite=displayedGifs.filter(f=>catalog[f.key].mode===3 && satelliteDetail(f.key)>.03).at(-1);
    const infraredTooCoarse=!satellite && !radar && !opera && !tick.india && zoom>=7 &&
      displayedGifs.some(f=>catalog[f.key].mode===3 && satelliteDetail(f.key)<=.03);
    const sourceLabels={world:'World',eurm:'Europe',eur3:'Europe West',asia:'Asia',afrn:'North Africa',
      afrs:'Southern Africa',nsam:'N. South America',ssam:'S. South America',aust:'Australia',car:'Caribbean',
      mide:'Middle East',india:'India',easia:'East Asia',indo:'Indonesia',canm:'Canada',
      cam:'Central America',mex:'Mexico',nz:'New Zealand',hatl:'Atlantic',epac:'Eastern Pacific',uk:'UK & Ireland'};
    const sirocco=[radar,satellite].filter(Boolean).map(({key,image})=>{
      const source=catalog[key];
      return (source.mode===3?'Satellite IR · ':'Sirocco radar · ')+(source.name || sourceLabels[key] || key)+' '+local(image.time)+
        (key==='world'?' (hourly)':'');
    }).join(' · ');
    const europeLabel=opera?'OPERA · '+(opera.item.step===1?'Native 1 km':opera.item.step+' km overview')+
      ' · '+local(opera.grid.utc):'';
    document.body.classList.toggle('europe',Boolean(opera));
    const imageRegion=tick.india?.region;
    const imageLabel=imageRegion==='JAPAN'?'JMA precipitation analysis':imageRegion==='CANADA'?'ECCC rain rate':imageRegion==='SINGAPORE'?'NEA rain intensity':'IMD CAPPI';
    $('japan-credit').hidden=imageRegion!=='JAPAN';
    $('canada-credit').hidden=imageRegion!=='CANADA';
    $('singapore-credit').hidden=imageRegion!=='SINGAPORE';
    $('legend').textContent=tick.india?imageLabel+' · observed radar':opera?'OPERA reflectivity':'NOAA / OPERA reflectivity';
    $('scale-row').hidden=Boolean(tick.india);
    $('imd-credit').hidden=!tick.india || Boolean(imageRegion);
    $('ir-note').hidden=!satellite;
    $('scale-min').textContent=opera?'−6':'0';
    $('scale-max').textContent=opera?'54+':'65+';
    const published=regionalTicks.at(-1)?.time;
    const age=published?Math.floor((Date.now()-Date.parse(published))/60000):0;
    $('status').textContent=[range,
      tick.india?(imageRegion?imageLabel:'IMD ground radar')+' · '+local(tick.time):'',
      Date.now()-lastLiveContact<420000?'Sirocco live refresh':
        window.desktopFeeds && sirocco?'Cached Sirocco imagery':'',
      europeLabel,sirocco,detail?'Native grid '+detail:'',
      regionalIssue || (regionalJob && !published?'Checking '+regionalKey+' radar…':''),
      age>20?'Latest '+desktopRegion()+' scan '+age+' min old':'',
      infraredTooCoarse?'Satellite imagery too coarse at this zoom':'',failure].filter(Boolean).join(' · ');
  }
  async function show(){
    if(!ticks.length)return;
    const version=++revision,tick=ticks[index];
    const gifs=playbackGifs();
    const nextGifs=gifs.flatMap(layer=>{
      const image=gifFrame(layer.key,tick.time,catalog[layer.key].mode===3);
      return image?[{...layer,image}]:[];
    });
    const useSirocco=gifs.some(f=>f.key==='USA' && f.opacity>=.99);
    const next=tick.layers.filter(f=>f.region!=='CONUS'||!useSirocco)
      .map(grid=>({
        grid,
        step:grid.region==='EUROPE' && europeInView() && zoom<6 && (grid.endpoint || previews.has(grid.id))
          ?grid.endpoint && zoom>=3.5?2:4:wantsNative(grid)?1:8,
        reference:grid.endpoint?grid:coverageGrids.get(grid.region) || grid
      }));
    active=new Set([...next.flatMap(({grid,step,reference})=>[grid.id+'-'+step,reference.id+'-8']),
      ...layers.flatMap(({grid,item,reference})=>[grid.id+'-'+item.step,reference.id+'-8'])]);
    const [result,india]=await Promise.all([Promise.allSettled(next.map(async ({grid,step,reference})=>{
      const [item,mask]=await Promise.all([load(grid,step),load(reference,8)]);
      return {grid,item,reference,mask};
    })),loadIndia(tick.india).catch(()=>false)]);
    if(version!==revision)return;
    const failed=india===false || result.some(r=>r.status==='rejected');
    if(failed && regionalTicks.length && (tick.india?.endpoint || tick.india?.region==='JAPAN' || tick.layers.some(f=>f.endpoint))){
      regionalIssue=desktopRegion()+' scan unavailable · using fallback imagery';
      regionalTicks=[];regionalChecked=Date.now();
      return refreshView();
    }
    if(failed && displayedTick){
      index=Math.max(0,ticks.findIndex(t=>t.time===displayedTick.time));
      playing=false;
      $('play').textContent='Play';
      updateStatus('Next frame unavailable · held current image');
      return;
    }
    layers=result.filter(r=>r.status==='fulfilled').map(r=>r.value);
    displayedGifs=nextGifs;displayedTick=tick;displayedIndia=india;
    for(const texture of retiredTextures.splice(0))gl.deleteTexture(texture);
    updateStatus(failed?'Some grids unavailable':'');repaint();
  }
  async function refreshView(){
    if(!europeInView())europeHistory=false;
    requestRegional();
    $('history').hidden=!europeInView() || (window.desktopFeeds?regionalTicks:europeTicks).length<2;
    $('history').textContent=europeHistory?'45m':'2h Europe';
    $('history').setAttribute('aria-pressed',String(europeHistory));
    updatePlaybackWindow(playbackGifs());
    await show();
    schedule();
    warmEuropeanFrames();
  }
  function schedule(){
    clearTimeout(clock);
    if(playing && !document.hidden && ticks.length>1)clock=setTimeout(async()=>{
      index=(index+1)%ticks.length;await show();schedule();
    },index===ticks.length-1?1350:700);
  }
  async function timeline(force=false){
    const version=Date.now();
    if(!window.desktopFeeds)await Promise.allSettled([script('observations/timeline.js?v='+version),script('observations/europe-timeline.js?v='+version)]);
    const nextEurope=window.europeTimeline || [];
    const historyChanged=JSON.stringify(nextEurope)!==JSON.stringify(europeTicks);
    europeTicks=nextEurope;
    previews.clear();
    europeTicks.forEach(t=>t.layers.forEach(f=>previews.add(f.id)));
    const scans=window.radarTimeline?.ticks || [];
    const end=Object.values(catalog).filter(f=>window.desktopFeeds || f.mode>3).flatMap(f=>f.times)
      .filter(Boolean).map(Date.parse).concat(scans.map(t=>Date.parse(t.time))).reduce((a,b)=>Math.max(a,b),0);
    if(!end){
      if(window.desktopFeeds){$('status').textContent='Waiting for a radar scan…';repaint();return;}
      throw Error('No observations in the cache');
    }
    const last=Math.floor(end/300000)*300000;
    const next=Array.from({length:10},(_,i)=>{
      const t=last-(9-i)*300000;
      const scansAtTime=new Map();
      for(const scan of scans){
        if(Date.parse(scan.time)>t)break;
        for(const layer of scan.layers)scansAtTime.set(layer.region,layer);
      }
      return {time:new Date(t).toISOString(),layers:[...scansAtTime.values()]
        .filter(f=>t-Date.parse(f.utc)<=12*60000)};
    });
    if(!force && !historyChanged && JSON.stringify(next)===JSON.stringify(archiveTicks))return;
    coverageGrids=new Map(scans.flatMap(t=>t.layers.map(f=>[f.region,f])));
    archiveTicks=next;
    await refreshView();
  }
  let settle,cameraAnimation,finishCamera,tourRun;
  function refreshCamera(){
    if(displayedTick && ticks.length && updateClockZone())updateStatus(lastStatusFailure);
    requestGeography();requestIndia();updateLand();chooseGifs();
    refreshSirocco().catch(error=>console.warn('Sirocco refresh',error));
    return refreshView();
  }
  function cameraChanged(){
    $('place').hidden=true;
    repaint();clearTimeout(settle);settle=setTimeout(refreshCamera,130);
  }
  function cancelCamera(){
    cancelAnimationFrame(cameraAnimation);
    finishCamera?.(false);finishCamera=null;
  }
  function move(dx,dy,by){
    cancelCamera();
    lon=projectedLon(lon+dx);lat=clamp(lat+dy,-89,89);zoom=clamp(zoom*by,.60,120);
    cameraChanged();
  }
  function focus(x,y,targetZoom,{duration=350,turns=0,deferRefresh=false}={}) {
    cancelCamera();
    $('place').hidden=true;
    clearTimeout(settle);
    const start=performance.now(), fromLon=lon, fromLat=lat, fromZoom=zoom;
    const dx=projectedLon(x-fromLon)+360*turns, zoomRatio=targetZoom/fromZoom;
    let lastTerrainUpdate=start;
    function step(now){
      const progress=Math.min((now-start)/duration,1), amount=progress*progress*(3-2*progress);
      lon=projectedLon(fromLon+dx*amount);
      lat=fromLat+(y-fromLat)*amount;
      zoom=clamp(fromZoom*zoomRatio**amount,.60,120);
      if(now-lastTerrainUpdate>=120){updateLand();lastTerrainUpdate=now;}
      if(progress<1){repaint();cameraAnimation=requestAnimationFrame(step);}
      else{
        if(deferRefresh){cancelAnimationFrame(raf);draw();}
        else cameraChanged();
        const finish=finishCamera;finishCamera=null;finish?.(true);
      }
    }
    return new Promise(resolve=>{finishCamera=resolve;cameraAnimation=requestAnimationFrame(step);});
  }
  function setTourButton(active){
    $('tour').textContent=active?'Stop tour':'Chicago tour';
    $('tour').setAttribute('aria-pressed',String(active));
  }
  function stopTour(){
    if(!tourRun)return;
    tourRun=null;cancelCamera();cameraChanged();setTourButton(false);
  }
  async function chicagoTour(){
    if(tourRun){stopTour();return;}
    const run={};
    tourRun=run;setTourButton(true);
    const globeView=[-98,36,.89];
    const stages=[
      {region:'world',camera:globeView,duration:850},
      {region:'world',camera:globeView,duration:4650,turns:1},
      {region:'us',camera:[-98,38,2.35],duration:1450},
      {region:'us',camera:[-92,42,6.3],duration:1150},
      {region:'il',camera:positions.il,duration:1450},
      {region:'chi',camera:positions.chi,duration:1400}
    ];
    try{
      const feeds=['world','USA','NORTHCENTRAL','IL'];
      await Promise.all([annotations.setWind(true),requestGeography(true),refreshSirocco(feeds),...feeds.map(prepareGif)]);
      for(const {region,camera,duration,turns} of stages){
        if(tourRun!==run)return;
        const completed=await focus(...camera,{duration,turns,deferRefresh:true});
        if(!completed || tourRun!==run)return;
        $('region').value=region;
        await refreshCamera();
        if(region!=='world' && region!=='chi')await new Promise(resolve=>setTimeout(resolve,420));
      }
    }finally{
      if(tourRun===run){tourRun=null;setTourButton(false);}
    }
  }
  function resize(){
    const ratio=Math.min(devicePixelRatio,2,maxTexture/Math.max(canvas.clientWidth,canvas.clientHeight));
    canvas.width=Math.max(1,Math.round(canvas.clientWidth*ratio));canvas.height=Math.max(1,Math.round(canvas.clientHeight*ratio));
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,weatherTarget);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,canvas.width,canvas.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,weatherFramebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,weatherTarget,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Weather layer unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);
    gl.uniform2f(u.screen,canvas.width,canvas.height);cameraChanged();
  }
  function pointOnGlobe(e){
    const w=canvas.clientWidth,h=canvas.clientHeight,den=Math.min(w,h)*zoom;
    const x=(2*e.clientX-w)/den,y=(h-2*e.clientY)/den,d=x*x+y*y;
    if(d>1)return null;
    const z=Math.sqrt(1-d),a=lat*rad;
    const dx=Math.atan2(x,z*Math.cos(a)-y*Math.sin(a))/rad;
    return [projectedLon(lon+dx),Math.asin(clamp(y*Math.cos(a)+z*Math.sin(a),-1,1))/rad];
  }
  function hover(e){
    const point=pointOnGlobe(e), label=$('place');
    const countries=zoom>=2.2 && detailedCountries?detailedCountries:boundaries.countries;
    const name=point && ((zoom>1.35 && placeAt(boundaries.states,...point)) || placeAt(countries,...point));
    label.hidden=!name;
    if(!name)return;
    label.textContent=name;
    label.style.transform='translate('+Math.min(e.clientX+13,innerWidth-label.offsetWidth-5)+'px,'+
      Math.min(e.clientY+13,innerHeight-label.offsetHeight-5)+'px)';
  }
  let drag;
  const fingers=new Map();
  const fingerGap=()=>{const [a,b]=fingers.values();return Math.hypot(a.x-b.x,a.y-b.y);};
  canvas.onpointerdown=e=>{
    stopTour();$('place').hidden=true;canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    drag={x:e.clientX,y:e.clientY,moved:fingers.size>1};
  };
  canvas.onpointermove=e=>{
    const previous=fingers.get(e.pointerId);
    if(!previous){if(!drag)hover(e);return;}
    const pinching=fingers.size===2, before=pinching?fingerGap():0;
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinching){if(before>0)move(0,0,fingerGap()/before);return;}
    if(!drag || fingers.size!==1)return;
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;
    if(drag.moved)move(-(e.clientX-previous.x)*.23/zoom,(e.clientY-previous.y)*.23/zoom,1);
  };
  function endPointer(e){
    const single=fingers.size===1;
    fingers.delete(e.pointerId);
    if(single && drag&&!drag.moved && e.type==='pointerup'){
      const point=pointOnGlobe(e);
      if(point)focus(...point,zoom*2.3);
    }
    if(!fingers.size)drag=null;
  }
  canvas.onpointerup=endPointer;
  canvas.onpointercancel=endPointer;
  canvas.onpointerleave=()=>{$('place').hidden=true;};
  let wheelRemainder=0,lastWheel=0,scrubPaint=0;
  function seek(to){
    playing=false;$('play').textContent='Play';clearTimeout(clock);
    index=clamp(to,0,ticks.length-1);
    if(!scrubPaint)scrubPaint=requestAnimationFrame(()=>{scrubPaint=0;show();});
  }
  function wheelTime(e){
    e.preventDefault();
    if(ticks.length<2)return;
    const now=performance.now();
    if(now-lastWheel>240)wheelRemainder=0;
    lastWheel=now;
    const pixels=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*800:e.deltaY;
    wheelRemainder+=pixels;
    const count=Math.trunc(wheelRemainder/70);
    wheelRemainder-=count*70;
    if(count)seek(index+count);
  }
  canvas.onwheel=e=>{
    stopTour();
    if(e.shiftKey){wheelTime(e);return;}
    e.preventDefault();
    const scale=Math.exp(-e.deltaY*.0016);
    move(0,0,scale);
  };
  canvas.onkeydown=e=>{
    const step={ArrowLeft:[-8/zoom,0,1],ArrowRight:[8/zoom,0,1],ArrowUp:[0,8/zoom,1],ArrowDown:[0,-8/zoom,1],'+':[0,0,1.5],'=':[0,0,1.5],'-':[0,0,1/1.5]}[e.key];
    if(step){e.preventDefault();stopTour();move(...step);}
    else if(e.key==='Escape')stopTour();
  };
  $('region').onchange=e=>{
    stopTour();focus(...positions[e.target.value]);canvas.focus();
  };
  $('tour').onclick=()=>{chicagoTour().catch(error=>console.warn('Chicago tour',error));};
  $('history').onclick=()=>{europeHistory=!europeHistory;refreshView();};
  $('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'Pause':'Play';schedule();};
  $('time').oninput=e=>seek(Number(e.target.value));
  $('time').addEventListener('wheel',wheelTime,{passive:false});
  document.addEventListener('visibilitychange',schedule);
  addEventListener('resize',resize);resize();
  if(window.desktopFeeds)requestGeography(true);
  else{
    countryShapes(window.countryBoundaries).then(shapes=>{
      boundaries.countries=prepareBoundaries(shapes);
    }).catch(error=>console.warn('Country hover geometry',error));
    sharedBoundaryMeshes(window.boundaryLines_overview).then(lines=>{
      overviewLines=lines;repaint();
    }).catch(error=>console.warn('Boundary lines',error));
  }
  chooseGifs();
  await timeline();
  if(new URLSearchParams(location.search).get('tour')==='chicago' && !tourRun)
    chicagoTour().catch(error=>console.warn('Chicago tour',error));
  refreshSirocco().catch(()=>{});
  setInterval(()=>{
    requestRegional();
    timeline().catch(()=>{});
    refreshSirocco().catch(()=>{});
  },60000);
}
globe().catch(e=>{document.getElementById('status').textContent=e.message;});
