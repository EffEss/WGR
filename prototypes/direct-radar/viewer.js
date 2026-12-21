async function globe() {
  const $=id=>document.getElementById(id), canvas=document.querySelector('canvas');
  const details=$('details');
  const launch=new URLSearchParams(location.search);
  const clip=location.protocol==='app:' && launch.get('clip')==='1';
  let tourRequested=launch.get('tour')==='chicago', ready=false;
  if(location.protocol==='app:')addEventListener('drizzle-tour',()=>{
    if(ready)launchTour();else tourRequested=true;
  });
  if(clip){
    // Keep Stop/Replay directly accessible throughout the Clip. The picker
    // and the full app's install action remain available under Info.
    const picker=document.querySelector('.picker'), tour=$('tour');
    const install=document.createElement('a');
    install.href='app://local/install';install.textContent='Get iDrizzle';
    const tools=tour.parentElement;
    picker.replaceWith(tour);
    tools.append(picker,install);
    tour.disabled=true;
  }
  if(window.chrome?.webview)for(const link of details.querySelectorAll('a')){
    link.target='_blank';link.rel='noopener noreferrer';
  }
  $('info').onclick=()=>details.showModal();
  $('close').onclick=()=>details.close();
  details.onclick=e=>{
    const box=details.getBoundingClientRect();
    if(e.target!==details)return;
    if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom)details.close();
  };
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
    uniform vec2 screen,cam,extent,maskExtent,texSize;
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
    // sinc(x) * sinc(x/2) at the four offsets, sharing one trig pair.
    vec4 lanczosWeights(float f){
      if(f<.0001)return vec4(0.,1.,0.,0.);
      if(f>.9999)return vec4(0.,0.,1.,0.);
      float s=sin(.5*pi*f),c=cos(.5*pi*f);
      vec4 d=vec4(1.+f,f,1.-f,2.-f);
      return (4.*s*c/(pi*pi))*vec4(-c,s,c,-s)/(d*d);
    }
    vec4 tap(vec2 cell){
      vec2 uv=cell/texSize;
      if(mode==3. && transform.z>0.)uv.x=fract(uv.x);
      vec4 v=texture2D(tex,uv);
      if(mode>2.5)return v.a>0.?v:vec4(0.);
      // Scalar reflectivity stays in half-dBZ codes until after interpolation.
      float code=floor(v.r*255.+.5),dbz=(code-66.)*.5;
      if(dbz<(mode>1.5?-6.:0.))return vec4(0.);
      float a=mode>1.5?clamp(.48+dbz*.023,.36,1.):clamp(.40+dbz*.025,.40,.96);
      return vec4(vec3(code),a);
    }
    vec4 premul(vec4 v){return vec4(v.rgb*v.a,v.a);}
    // Sirocco radar has discrete colors (including different precipitation
    // types), not a reflectivity channel. Filter membership in each local
    // color band so the interior of a return keeps the original GIF color.
    vec4 matches(vec4 v,vec4 a,vec4 b,vec4 c,vec4 d){
      return vec4(float(all(equal(v,a))),float(all(equal(v,b))),
                  float(all(equal(v,c))),float(all(equal(v,d))));
    }
    vec4 gifRadar(vec2 uv,float scale){
      if(scale<=1.)return tap(uv*texSize);
      vec2 p=uv*texSize-.5,origin=floor(p)+.5,f=fract(p);
      vec4 a=tap(origin),b=tap(origin+vec2(1.,0.));
      vec4 c=tap(origin+vec2(0.,1.)),d=tap(origin+vec2(1.));
      if(all(equal(a,b)) && all(equal(a,c)) && all(equal(a,d)))return a;
      vec4 wx=lanczosWeights(f.x),wy=lanczosWeights(f.y);
      vec4 votes=wy.y*(wx.y*matches(a,a,b,c,d)+wx.z*matches(b,a,b,c,d))+
                 wy.z*(wx.y*matches(c,a,b,c,d)+wx.z*matches(d,a,b,c,d));
      for(int j=0;j<4;j++){
        for(int i=0;i<4;i++){
          if(i==0||i==3||j==0||j==3){
            vec4 neighbor=tap(origin+vec2(float(i)-1.,float(j)-1.));
            votes+=wx[i]*wy[j]*matches(neighbor,a,b,c,d);
          }
        }
      }
      // Count repeated colors once. Only antialias the contour itself,
      // tapering the transition as the source cell grows on screen.
      if(all(equal(b,a)))votes.y=-2.;
      if(all(equal(c,a)) || all(equal(c,b)))votes.z=-2.;
      if(all(equal(d,a)) || all(equal(d,b)) || all(equal(d,c)))votes.w=-2.;
      float best=max(max(votes.x,votes.y),max(votes.z,votes.w));
      vec4 w=max(vec4(0.),vec4(1.)+(votes-best)*scale);
      vec4 v=(a*w.x+b*w.y+c*w.z+d*w.w)/dot(w,vec4(1.));
      if(scale<2.){
        vec4 nearest=f.y<.5?(f.x<.5?a:b):(f.x<.5?c:d);
        v=mix(nearest,v,smoothstep(1.,2.,scale));
      }
      return vec4(v.rgb/max(.000001,v.a),v.a);
    }
    vec3 visibleMin(vec4 v){return v.a>0.?v.rgb:vec3(256.);}
    vec4 lanczos2(vec2 uv){
      vec2 p=uv*texSize-.5, origin=floor(p)+.5, f=fract(p);
      vec4 a=tap(origin),b=tap(origin+vec2(1.,0.));
      vec4 c=tap(origin+vec2(0.,1.)),d=tap(origin+vec2(1.));
      vec4 lo=min(min(a,b),min(c,d)),hi=max(max(a,b),max(c,d));
      // Most of a weather texture is transparent. Do not pull echoes in
      // from the negative lobes or pay for 12 more taps in uniform areas.
      if(all(equal(lo,hi)))return a;
      vec4 wx=lanczosWeights(f.x),wy=lanczosWeights(f.y);
      vec4 center=mix(mix(premul(a),premul(b),f.x),mix(premul(c),premul(d),f.x),f.y);
      vec4 sum=wy.y*(wx.y*premul(a)+wx.z*premul(b))+
               wy.z*(wx.y*premul(c)+wx.z*premul(d));
      for(int j=0;j<4;j++){
        for(int i=0;i<4;i++){
          if(i==0||i==3||j==0||j==3)
            sum+=wx[i]*wy[j]*premul(tap(origin+vec2(float(i)-1.,float(j)-1.)));
        }
      }
      // Limit ringing to local colors and opacity. A transparent neighbor
      // contributes no color, even if its GIF pixel held a city or border.
      vec3 low=min(min(visibleMin(a),visibleMin(b)),min(visibleMin(c),visibleMin(d)));
      vec4 color=sum.a>.045 && center.a>.002?sum:center;
      float alpha=center.a>.002?clamp(sum.a,lo.a,hi.a):center.a;
      return vec4(clamp(color.rgb/max(.000001,color.a),low,hi.rgb),alpha);
    }
    void main(){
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
        vec4 wx=texture2D(weatherResult,gl_FragCoord.xy/screen);
        gl_FragColor=vec4(wx.rgb+base*(.78+.22*z)*(1.-wx.a),1.);return;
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
        gl_FragColor=weather(lanczos2(uv),1.);
        return;
      }
      if(mode>2.5){
        vec2 uv;
        float cellAngle=0.;
        float longitude=degrees(lon);
        if(mode<3.5){
          float merc=degrees(log(tan(pi*.25+clamp(lat,-1.566,1.566)*.5)));
          uv=(vec2(mod(longitude-grid.x,360.)*grid.y,grid.z-merc*grid.w)+transform.xy)/vec2(640.,480.);
        } else if(mode<4.5){
          float delta=mod(lon-grid.x+pi,2.*pi)-pi;
          float rho=grid.z/pow(tan(pi*.25+clamp(lat,-1.566,1.566)*.5),grid.y);
          cellAngle=cos(lat)*min(transform.z/texSize.x,transform.w/texSize.y)/(rho*grid.y*adjust.y);
          vec2 xy=vec2(rho*sin(grid.y*delta),grid.w-rho*cos(grid.y*delta));
          float s=sin(adjust.x),c=cos(adjust.x);
          vec2 center=transform.xy+.5*transform.zw;
          xy=center+mat2(c,s,-s,c)*(xy-center);
          vec2 p=(xy-transform.xy)/transform.zw;
          p=(p-.5)*adjust.y+.5+adjust.zw;
          uv=vec2(p.x,1.-p.y);
        } else {
          float dx=mod(longitude-grid.x+180.,360.)-180.;
          cellAngle=radians(min(cos(lat)/grid.z,1./grid.w));
          // The WGR state calibration increases Y northward from the bottom of the GIF.
          vec2 pixel=vec2(dx*grid.z,(degrees(lat)-grid.y)*grid.w)+vec2(320.,240.)+transform.xy;
          uv=vec2(pixel.x,480.-pixel.y)/vec2(640.,480.);
        }
        if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
        float horizontal=mode<3.5 && transform.z>0.?1.:smoothstep(0.,.055,min(uv.x,1.-uv.x));
        float edge=horizontal*smoothstep(0.,.045,min(uv.y,1.-uv.y));
        if(phase<.5 && (mode<3.5 || edge>=1.)){
          gl_FragColor=vec4(0.,0.,0.,opacity*edge);
          return;
        }
        // Projected screen pixels per GIF cell, accounting for latitude,
        // the selected mosaic's calibration and the actual viewport size.
        float scale=.5*min(screen.x,screen.y)*zoom*cellAngle;
        vec4 echo=mode<3.5?lanczos2(uv):gifRadar(uv,scale);
        // Feather the dry coverage edge. A real echo retains its full opacity.
        float weight=mode>3.5?mix(edge,1.,echo.a):edge;
        gl_FragColor=weather(echo,opacity*weight);
        return;
      }
      vec2 xy=mode>1.5?opera(lon,lat):vec2(grid.x+mod(degrees(lon)-grid.x,360.),degrees(lat));
      vec2 uv=(xy-grid.xy)/vec2(grid.z,-grid.w);
      if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,extent)))discard;
      if(phase<.5){
        // Keep clear vs missing coverage discrete. Only the sub-cell echo
        // fringe can attenuate an underlying layer outside this coverage.
        float code=floor(texture2D(tex,uv).r*255.+.5);
        float covered=texture2D(coverageMap,uv*maskExtent/extent).r;
        float weight=1.;
        if(code<.5 || (covered<=0. && code<(mode>1.5?54.:66.)))weight=lanczos2(uv).a;
        gl_FragColor=vec4(0.,0.,0.,weight);
        return;
      }
      vec4 echo=lanczos2(uv);
      float dbz=(echo.r-66.)*.5;
      gl_FragColor=weather(vec4(mode>1.5?operaPalette(dbz):palette(dbz),echo.a),1.);
    }`);
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u=Object.fromEntries(['screen','cam','extent','maskExtent','texSize','grid','zoom','mode','transform','adjust','opacity','phase','landBounds'].map(n=>[n,gl.getUniformLocation(program,n)]));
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
  // WebGL validates all samplers, including inactive shader branches.
  // Never sample the framebuffer we are drawing into.
  gl.activeTexture(gl.TEXTURE2);const empty=texture();
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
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
    countries:null,
    states:window.__US_STATES_GEOJSON__.features.flatMap(({geometry:g,properties:p})=>g?
      [{name:p.name,polygons:g.type==='Polygon'?[g.coordinates]:g.coordinates}]:[])
  };
  function prepareBoundaries(features){
    const cells=new Map(),all=[];
    for(const {name,polygons} of features)for(const rings of polygons){
      const bounds=[180,90,-180,-90],shape={name,bounds,rings};
      for(const [x,y] of rings[0]){
        bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
        bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
      }
      all.push(shape);
      for(let y=Math.floor(bounds[1]/5);y<=Math.floor(bounds[3]/5);y++)
        for(let x=Math.floor(bounds[0]/5);x<=Math.floor(bounds[2]/5);x++){
          const key=y*100+x;
          if(!cells.has(key))cells.set(key,[]);
          cells.get(key).push(shape);
        }
    }
    return {cells,all};
  }
  async function countryShapes(payload,precision=100){
    let data=await unzip(payload);
    // A zero group count marks split byte streams in packaged builds.
    if(data[0]===0){
      let first=5,more=first+new DataView(data.buffer).getUint32(1,true),previous=0;
      const joined=new Uint8Array(data.length-first);
      for(let i=0;i<joined.length;i++)joined[i]=previous=data[previous&128?more++:first++];
      data=joined;
    }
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
    varying vec2 screenPos;
    void main(){
      float x=position.x*camera.y-position.z*camera.x;
      float middle=position.x*camera.x+position.z*camera.y;
      float y=position.y*camera.w-middle*camera.z;
      facing=middle*camera.w+position.y*camera.z;
      screenPos=vec2(x,y)*aspect;
      gl_Position=vec4(screenPos,0.,1.);
    }`,screenProgram);
  shader(gl.FRAGMENT_SHADER,`
    precision mediump float;
    uniform float strength;
    varying float facing;
    varying vec2 screenPos;
    void main(){
      if(facing<0.)discard;
      float focus=1.-.32*smoothstep(.5,1.3,length(screenPos));
      gl_FragColor=vec4(.54,.92,1.,focus*strength*smoothstep(0.,.18,facing));
    }`,screenProgram);
  gl.linkProgram(screenProgram);
  if(!gl.getProgramParameter(screenProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(screenProgram));
  const lineLocations=Object.fromEntries(['aspect','camera','strength'].map(n=>[n,gl.getUniformLocation(screenProgram,n)]));
  const linePosition=gl.getAttribLocation(screenProgram,'position');
  function boundaryMesh(paths){
    // Pack nearby line segments together so a close-up submits only visible cells.
    const cells=new Map(),ranges=[];
    function push(points,x,y){
      const c=Math.cos(y*rad);
      points.push(Math.sin(x*rad)*c,Math.sin(y*rad),Math.cos(x*rad)*c);
    }
    for(const path of paths)
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i];
        if(Math.abs(a[0]-b[0])>180 || (Math.abs(a[0])>=179.99 && a[0]===b[0]))continue;
        // Preserve long geographic parallels on the sphere. A straight segment
        // between distant projected endpoints can move the border at close zoom.
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const count=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/.22));
        for(let j=0;j<count;j++){
          const x=a[0]+dx*j/count,y=a[1]+dy*j/count;
          const col=Math.floor(x/10),row=Math.floor(y/10),key=row*40+col;
          if(!cells.has(key)){
            const l=(col*10+5)*rad,b=(row*10+5)*rad;
            cells.set(key,{x:Math.sin(l)*Math.cos(b),y:Math.sin(b),z:Math.cos(l)*Math.cos(b),points:[]});
          }
          const {points}=cells.get(key);
          push(points,x,y);
          push(points,a[0]+dx*(j+1)/count,a[1]+dy*(j+1)/count);
        }
      }
    const buffer=gl.createBuffer(),points=new Float32Array([...cells.values()].reduce((n,c)=>n+c.points.length,0));
    let offset=0;
    for(const {x,y,z,points:part} of cells.values()){
      points.set(part,offset);
      ranges.push({x,y,z,start:offset/3,count:part.length/3});
      offset+=part.length;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW);
    return {buffer,count:points.length/3,ranges};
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
  const entries=Object.entries(snapshotCatalog);
  const satellites=entries.filter(([key,f])=>key!=='world' && f.mode===3);
  const sectors=entries.filter(([,f])=>f.mode===4 && f.center);
  const statesByName=new Map(entries.filter(([,f])=>f.mode===5).map(([key,f])=>[f.name,key]));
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
    const nearby=features?.cells.get(Math.floor(y/5)*100+Math.floor(x/5));
    if(nearby)for(const {bounds:b,rings,name} of nearby){
      if(x<b[0] || x>b[2] || y<b[1] || y>b[3])continue;
      if(withinRing(x,y,rings[0]) && !rings.some((ring,i)=>i && withinRing(x,y,ring)))return name;
    }
    return '';
  }
  const stateRedirects={
    Connecticut:'NY',Delaware:'VA',Massachusetts:'NY',Maryland:'VA',Maine:'NH',
    'North Carolina':'SC','New Jersey':'PA','Rhode Island':'NY',Vermont:'NH','West Virginia':'VA'
  };
  function nearestCoastalState(x,y){
    const latitudeScale=Math.cos(y*rad);
    let closest=.95,name='';
    for(const {name:state,bounds,rings} of boundaries.states.all){
      if(x<bounds[0]-2 || x>bounds[2]+2 || y<bounds[1]-1 || y>bounds[3]+1)continue;
      for(let i=1;i<rings[0].length;i++){
        const [ax,ay]=rings[0][i-1], [bx,by]=rings[0][i];
        const vx=(bx-ax)*latitudeScale,vy=by-ay;
        const px=(x-ax)*latitudeScale,py=y-ay;
        const t=clamp((px*vx+py*vy)/(vx*vx+vy*vy || 1),0,1);
        const distance=Math.hypot(px-t*vx,py-t*vy);
        if(distance<closest){closest=distance;name=state;}
      }
    }
    return name;
  }
  let [lon,lat,zoom]=positions.world, archiveTicks=[],europeTicks=[],ticks=[],index=0,playing=true,clock,revision=0;
  let raf=0,layers=[],active=new Set(),displayedTick=null,displayedGifs=[],coverageGrids=new Map(),displayedRaster;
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
       !gifSelection.some(f=>catalog[f.key].mode>3 && refreshingGifs.has(f.key)) &&
       !playbackGifs().some(f=>catalog[f.key].mode>3))return 'CONUS';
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
  const indiaImages=new Map(), rasterJobs=new Map(), rasters=new Map();
  let rasterBytes=0;
  const projectedLon=x=>((x+540)%360+360)%360-180;
  const raw=new Map(),loaded=new Map(),pending=new Map(),maxTexture=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const budget=(mobile?64:128)*1024*1024;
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
  // Conservative longitude and latitude limits for the orthographic viewport.
  function viewBounds(){
    const size=Math.min(canvas.width,canvas.height)*zoom;
    const x=canvas.width/size,y=canvas.height/size,z=Math.sqrt(Math.max(0,1-x*x-y*y));
    const c=Math.cos(lat*rad),s=Math.sin(lat*rad);
    return {
      dx:Math.atan2(x,z*c-y*Math.abs(s))/rad,
      south:Math.asin(Math.max(-1,Math.min(s,z*s)-y*c))/rad,
      north:Math.asin(Math.min(1,Math.max(s,z*s)+y*c))/rad
    };
  }
  function japanFrame(frame){
    // JMA hrpns can return transparent placeholder PNGs at levels 5 and 7.
    const z=zoom>=48?8:zoom>=12?6:4, n=2**z;
    const {dx,north,south}=viewBounds();
    const col=x=>Math.floor((x+180)/360*n);
    const row=y=>Math.floor((.5-Math.asinh(Math.tan(y*rad))/(2*Math.PI))*n);
    const x=col(lon),y=row(lat);
    const left=Math.max(0,x-2,col(lon-dx)),top=Math.max(0,y-2,row(north));
    const width=Math.min(n-1,x+2,col(lon+dx))-left+1,height=Math.min(n-1,y+2,row(south))-top+1;
    return {...frame,key:[frame.key,z,left,top,width,height].join('-'),bounds:[left/n,top/n,width/n,height/n],
      tiles:{z,left,top,width,height,cx:x-left,cy:y-top}};
  }
  async function loadJapan(frame){
    const {z,left,top,width,height,cx,cy}=frame.tiles;
    const surface=new OffscreenCanvas(width*256,height*256),ctx=surface.getContext('2d');
    const loads=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)loads.push({x,y,d:(x-cx)**2+(y-cy)**2});
    loads.sort((a,b)=>a.d-b.d);
    const results=await settledPool(loads,mobile?3:6,async({x,y})=>{
      const tile=await desktopRegional.japanTile(frame.stamp,z,left+x,top+y);
      if(!tile)return;
      ctx.drawImage(tile,x*256,y*256);tile.close();
    });
    const failed=results.find(r=>r.status==='rejected');
    if(failed)throw failed.reason;
    return surface.transferToImageBitmap();
  }
  async function loadRaster(frame){
    if(!frame || frame.empty)return null;
    if(frame.region==='JAPAN')frame=japanFrame(frame);
    const key=frame.key;
    if(rasters.has(key)){
      const hit=rasters.get(key);
      rasters.delete(key);rasters.set(key,hit);return hit;
    }
    if(rasterJobs.has(key))return rasterJobs.get(key);
    const job=decodeRaster(frame).then(item=>{
      // Keep complete small loops, without retaining hundreds of MB of large PNGs.
      rasters.set(key,item);rasterBytes+=item?.size || 0;
      for(const [id,old] of rasters){
        if(rasters.size<=12 && rasterBytes<=budget)break;
        if(id===key || id===displayedRaster?.frame.key)continue;
        rasters.delete(id);
        if(old){gl.deleteTexture(old.t);rasterBytes-=old.size;}
      }
      return item;
    }).finally(()=>rasterJobs.delete(key));
    rasterJobs.set(key,job);
    return job;
  }
  async function decodeRaster(frame){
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
    const {width,height}=im,t=texture(),size=width*height*4;
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
    im.close?.();
    return {frame:{...frame,bounds},t,size,width,height};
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
    // The camera scales from the shorter side. Leave room for the snapped
    // center and edge blend on tall screens as well as wide ones.
    const tier=2**Math.floor(Math.log2(zoom)),span=205/tier;
    const aspect=canvas.width/canvas.height,portrait=aspect<1;
    const h=span/Math.min(1,aspect),centerY=Math.round(lat/(span/4))*(span/4);
    const w=Math.min(359,span*Math.max(1,aspect)/Math.max(.22,Math.cos(centerY*rad)));
    const centerX=Math.round(lon/(w/4))*(w/4);
    const west=centerX-w/2, north=centerY+h/2;
    const key=[west,north,w,h,Number(portrait)].map(x=>x.toFixed(3)).join('/');
    if(landKey===key)return;
    landKey=key;
    landBounds=[west,north,w,h];
    if(!landCanvas)landCanvas=document.createElement('canvas');
    if(landCanvas.width!==(portrait?1024:1536)){
      landCanvas.width=portrait?1024:1536;
      landCanvas.height=portrait?1536:1024;
    }
    const ctx=landCanvas.getContext('2d'), nx=landCanvas.width, ny=landCanvas.height;
    ctx.fillStyle='#142433';ctx.fillRect(0,0,nx,ny);ctx.fillStyle='#3d565d';
    for(const {bounds:[x0,y0,x1,y1],rings} of detailedCountries.all){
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
          frames.push(texture());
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
        const t=texture();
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
      if(gifTextures.size<=(mobile?5:9))break;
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
  // Keep the request ordering while limiting parallel transfers on phones.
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
  async function browserGif(key){
    // Finish the preview's local decode before replacing its frames and times.
    await prepareGif(key);
    const origin=location.protocol==='file:'?'http://127.0.0.1:8776':'';
    await script(origin+'/live/'+key+'.js?'+encodeURIComponent(catalog[key].version || ''));
    const next=livePayloads.get(key);
    livePayloads.delete(key);
    if(!next || next.metadata.version===catalog[key].version)return;
    const previous=catalog[key].times.filter(Boolean).sort().at(-1);
    if(Date.parse(next.metadata.version)<Date.parse(previous))return;
    const frames=await decodeGif(next.payload,next.metadata.mode===3);
    return {frames,metadata:next.metadata};
  }
  const refreshingGifs=new Set();
  async function refreshSirocco(keys=gifSelection.map(f=>f.key).reverse()){
    if(!window.ImageDecoder && typeof decodeMobileGif!=='function')return;
    const interval=window.desktopFeeds?295000:55000;
    const available=[...new Set(keys)].filter(key=>catalog[key] && Date.now()-(liveChecks.get(key)||0)>=interval);
    if(!available.length)return;
    // Reserve every target up front so overlapping refreshes don't re-queue the same feed.
    available.forEach(key=>{liveChecks.set(key,Date.now());refreshingGifs.add(key);});
    const loaded=await settledPool(available,mobile?2:available.length,async key=>{
      let next;
      try{
        next=window.desktopFeeds?await desktopFeeds.radar(key,catalog[key],decodeGif,t=>gl.deleteTexture(t)):await browserGif(key);
      }catch(error){
        if(window.desktopFeeds)liveChecks.set(key,Date.now()-interval+55000);
        throw error;
      }finally{refreshingGifs.delete(key);}
      if(next?.live)lastLiveContact=Date.now();
      if(!next?.frames)return false;
      retiredTextures.push(...(gifTextures.get(key)||[]));
      cacheGif(key,next.frames);catalog[key]=next.metadata;
      // Don't hold the first usable frame for a slow background feed.
      if(window.desktopFeeds && !archiveTicks.length && gifSelection.some(f=>f.key===key)){
        await timeline(true);
        return false;
      }
      return true;
    });
    if(loaded.some(r=>r.status==='fulfilled' && r.value))await timeline(true);
    else if(window.desktopFeeds && desktopRegion()==='CONUS')requestRegional();
    else if(loaded.some(r=>r.status==='fulfilled') && displayedTick)updateStatus('');
  }
  const distance=([x,y])=>Math.hypot(projectedLon(lon-x)*Math.cos(lat*rad),lat-y);
  function regionalSatellite(){
    if(zoom<1.25)return null;
    const target=Math.min(canvas.clientWidth,canvas.clientHeight)*zoom*rad/2;
    const mercator=Math.asinh(Math.tan(lat*rad))/rad;
    const options=satellites.flatMap(([key,f])=>{
      // Packaged catalogs only acquire timestamps after the first request.
      if(!window.desktopFeeds && !f.times.some(Boolean))return [];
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
    const result=[];
    function add(key,opacity=1){if(catalog[key] && opacity>0)result.push({key,opacity});}
    add('world');
    const overUs=lon> -135 && lon< -60 && lat>=24 && lat<54;
    const satellite=!overUs && regionalSatellite();
    if(satellite)add(satellite,clamp((zoom-1.25)/.65,0,1));
    if(zoom<1.55)add('USA');
    else if(overUs)add('USA',clamp((zoom-1.25)/.7,0,1));
    if(zoom>2.7 && overUs){
      const nearest=sectors.reduce((a,b)=>distance(a[1].center)<=distance(b[1].center)?a:b);
      add(nearest[0],clamp((zoom-2.7)/2.5,0,1));
      if(zoom>7){
        const state=placeAt(boundaries.states,lon,lat) || nearestCoastalState(lon,lat);
        let local=statesByName.get(state) || stateRedirects[state];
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
    const local=regionalKey && regionalTicks.length?regionalTicks:
      indiaInView() && indiaTicks.length>1?indiaTicks:europeHistory && europeTicks.length?europeTicks:null;
    if(local){
      ticks=local;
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
  // Only skip lower layers when the entire viewport fits inside the state's
  // fully opaque coverage mask, including the feathered margins in the shader.
  function coversView(layer){
    if(!layer || layer.opacity<1)return false;
    const f=catalog[layer.key];
    if(f.mode!==5)return false;
    const {dx,south,north}=viewBounds();
    const [cx,cy,sx,sy]=f.a,[ox,oy]=f.b;
    return Math.abs(projectedLon(lon-cx)*sx+ox)+dx*Math.abs(sx)<284 &&
      Math.max(Math.abs((south-cy)*sy+oy),Math.abs((north-cy)*sy+oy))<217;
  }
  function drawGifs(satellite,only) {
    for(const {key,opacity,image} of displayedGifs){
      if(only && key!==only.key)continue;
      const f=catalog[key];
      if((f.mode===3)!==satellite)continue;
      const detail=satellite? satelliteDetail(key):1;
      if(detail<=0)continue;
      const transform=f.mode===3?[f.offset || 0,f.offset || 0,key==='world'?1:0,0]:f.b;
      gl.uniform1f(u.mode,f.mode);gl.uniform4fv(u.grid,f.a);
      gl.uniform4fv(u.transform,[transform[0],transform[1],transform[2] || 0,transform[3] || 0]);
      if(f.c)gl.uniform4fv(u.adjust,f.c);
      gl.uniform1f(u.opacity,opacity*detail);
      gl.uniform2f(u.texSize,640,480);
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
  let hasWeather;
  function drawWeatherSource(){
    // A clear pixel from a finer covered scan removes the coarser echo below it.
    if(hasWeather){
      gl.uniform1f(u.phase,0);
      gl.blendFunc(gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    hasWeather=true;
    gl.uniform1f(u.phase,1);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  // Wind transitions only invalidate the transparent annotation canvas.
  let labelRaf=0;
  function drawLabels(){
    labelRaf=0;
    if(!raf)annotations.render(lon,lat,zoom,displayedTick?.time);
  }
  const annotations=globeAnnotations(script,unzip,()=>{
    if(!raf && !labelRaf)labelRaf=requestAnimationFrame(drawLabels);
  });
  function draw(){
    raf=0;
    gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,fullscreen);
    gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
    gl.uniform2f(u.cam,lon*rad,lat*rad);gl.uniform1f(u.zoom,zoom);
    gl.uniform4fv(u.landBounds,landBounds);
    gl.bindTexture(gl.TEXTURE_2D,empty);
    if(!layers.length){
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,empty);gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,weatherFramebuffer);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    hasWeather=false;
    const topLayer=displayedGifs.at(-1),only=coversView(topLayer)?topLayer:null;
    if(!only)drawGifs(true);
    if(!only)for(const {grid:f,item,mask} of layers){
      const width=item.w*item.step,height=item.h*item.step;
      gl.uniform2f(u.extent,f.width/width,f.height/height);
      gl.uniform2f(u.texSize,item.w,item.h);
      gl.uniform2f(u.maskExtent,f.width/(mask.w*mask.step),f.height/(mask.h*mask.step));
      gl.uniform4f(u.grid,f.west,f.north,f.dx*width,f.dy*height);
      gl.uniform1f(u.mode,f.projection==='opera-laea'?2:1);
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,mask.t);gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,item.t);drawWeatherSource();
    }
    drawGifs(false,only);
    if(displayedRaster){
      gl.uniform2f(u.texSize,displayedRaster.width,displayedRaster.height);
      gl.uniform1f(u.phase,1);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(u.mode,displayedRaster.frame.region==='JAPAN'?6.4:displayedRaster.frame.region==='SINGAPORE'?6.25:6);gl.uniform4fv(u.grid,displayedRaster.frame.bounds);
      gl.bindTexture(gl.TEXTURE_2D,displayedRaster.t);gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,weatherTarget);
    gl.uniform1f(u.mode,0);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindTexture(gl.TEXTURE_2D,empty);gl.activeTexture(gl.TEXTURE0);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    if(linePosition!==p)gl.disableVertexAttribArray(p);
    gl.useProgram(screenProgram);
    const min=Math.min(canvas.width,canvas.height)*zoom;
    gl.uniform2f(lineLocations.aspect,min/canvas.width,min/canvas.height);
    const sl=Math.sin(lon*rad),cl=Math.cos(lon*rad),sb=Math.sin(lat*rad),cb=Math.cos(lat*rad);
    gl.uniform4f(lineLocations.camera,sl,cl,sb,cb);
    gl.enableVertexAttribArray(linePosition);
    function outline(mesh,alpha){
      if(!mesh)return;
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);gl.vertexAttribPointer(linePosition,3,gl.FLOAT,false,0,0);
      gl.uniform1f(lineLocations.strength,alpha);
      if(zoom<5){gl.drawArrays(gl.LINES,0,mesh.count);return;}
      // The endpoints of a subdivided segment are within 5.22 degrees of
      // the cell center on each axis. Orthographic projection cannot enlarge
      // the corresponding unit-sphere distance (under 0.13).
      const w=canvas.width/min+.13,h=canvas.height/min+.13;
      for(const cell of mesh.ranges){
        const middle=cell.x*sl+cell.z*cl;
        if(middle*cb+cell.y*sb<-.13 || Math.abs(cell.x*cl-cell.z*sl)>w ||
           Math.abs(cell.y*cb-middle*sb)>h)continue;
        gl.drawArrays(gl.LINES,cell.start,cell.count);
      }
    }
    const visibleLines=(zoom>=2.2 && detailedLines) || overviewLines;
    if(visibleLines){
      outline(visibleLines.coast,.58);
      outline(visibleLines.international,.72);
      if(zoom>1.35)outline(visibleLines.states,clamp((zoom-1.35)*.7,0,.56));
    }
    if(linePosition!==p)gl.disableVertexAttribArray(linePosition);
    if(labelRaf)cancelAnimationFrame(labelRaf);
    drawLabels();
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
    const range=firstDate===lastDate?firstDate+' · '+(displayClock.formatRange?.(first,last) || local(first)+'–'+local(last)):
      firstDate+' '+local(first)+'–'+lastDate+' '+local(last);
    $('time').value=index;
    $('time').style.setProperty('--progress',100*index/Math.max(1,ticks.length-1)+'%');
    $('time').setAttribute('aria-valuetext',local(tick.time));
    $('stamp').textContent=local(tick.time);
    $('stamp').dateTime=tick.time;
    $('stamp').title=displayClock.resolvedOptions().timeZone+' · '+new Date(tick.time).toISOString();
    const opera=layers.find(({grid})=>grid.region==='EUROPE' && europeInView());
    const detail=layers.filter(f=>f.item.step===1 && f.grid.region!=='EUROPE').map(({grid:f})=>f.region+' '+displaySeconds.format(new Date(f.utc))).join(' · ');
    const radar=displayedGifs.filter(f=>catalog[f.key].mode>3).at(-1);
    const satellite=displayedGifs.filter(f=>catalog[f.key].mode===3 && satelliteDetail(f.key)>.03).at(-1);
    const infraredTooCoarse=!satellite && !radar && !opera && !tick.india && zoom>=7 &&
      displayedGifs.some(f=>catalog[f.key].mode===3 && satelliteDetail(f.key)<=.03);
    const sourceLabels={NORTHWEST:'Northwest',NORTHCENTRAL:'North Central',NORTHEAST:'Northeast',
      SOUTHWEST:'Southwest',SOUTHCENTRAL:'South Central',SOUTHEAST:'Southeast',world:'World',eurm:'Europe',eur3:'Europe West',asia:'Asia',afrn:'North Africa',
      afrs:'Southern Africa',nsam:'N. South America',ssam:'S. South America',aust:'Australia',car:'Caribbean',
      mide:'Middle East',india:'India',easia:'East Asia',indo:'Indonesia',canm:'Canada',
      cam:'Central America',mex:'Mexico',nz:'New Zealand',hatl:'Atlantic',epac:'Eastern Pacific',uk:'UK & Ireland'};
    const sirocco=[radar,satellite].filter(Boolean).map(({key,image})=>{
      const source=catalog[key];
      const stamp=Date.parse(image.time)===Date.parse(tick.time)?'':' '+local(image.time);
      return (source.mode===3?'Satellite IR · ':'Sirocco radar · ')+(source.name || sourceLabels[key] || key)+stamp+
        (key==='world'?' (hourly)':'');
    }).join(' · ');
    const europeLabel=opera?'OPERA · '+(opera.item.step===1?'Native 1 km':opera.item.step+' km overview')+
      (Date.parse(opera.grid.utc)===Date.parse(tick.time)?'':' · '+local(opera.grid.utc)):'';
    document.body.classList.toggle('europe',Boolean(opera));
    const imageRegion=tick.india?.region;
    const imageLabel=imageRegion==='JAPAN'?'JMA precipitation analysis':imageRegion==='CANADA'?'ECCC rain rate':imageRegion==='SINGAPORE'?'NEA rain intensity':'IMD CAPPI';
    $('japan-credit').hidden=imageRegion!=='JAPAN';
    $('canada-credit').hidden=imageRegion!=='CANADA';
    $('singapore-credit').hidden=imageRegion!=='SINGAPORE';
    $('legend').textContent=tick.india?imageLabel+' · observed radar':opera?'OPERA reflectivity':
      layers.length?'NOAA MRMS reflectivity':radar && satellite?'Satellite IR + US Doppler':
      radar?'Sirocco Doppler radar':satellite?'Satellite infrared':'No imagery at this scale';
    $('scale-row').hidden=!layers.length;
    $('imd-credit').hidden=!tick.india || Boolean(imageRegion);
    $('ir-note').hidden=!satellite;
    $('scale-min').textContent=opera?'−6':'0';
    $('scale-max').textContent=opera?'54+':'65+';
    const published=regionalTicks.at(-1)?.time;
    const age=published?Math.floor((Date.now()-Date.parse(published))/60000):0;
    const label=f=>catalog[f.key].name || sourceLabels[f.key] || f.key;
    const cached=sirocco && window.desktopFeeds && Date.now()-lastLiveContact>=420000;
    const area={JAPAN:'Japan',CANADA:'Canada',SINGAPORE:'Singapore',CONUS:'USA',CARIB:'Caribbean',GUAM:'Guam',HAWAII:'Hawaii',ALASKA:'Alaska'};
    const grid=layers.at(-1)?.grid.region;
    const ground=tick.india?(area[imageRegion] || 'India'):opera?'Europe':grid?(area[grid] || grid):radar?(zoom<3.5 && displayedGifs.some(f=>f.key==='USA')?'USA':label(radar)):'';
    const mixed=ground && satellite && zoom<1.55;
    $('view').textContent=mixed?'Radar + satellite':ground?ground+' radar':
      satellite?label(satellite)+' satellite':'No coverage';
    const span=Math.round((last-first)/60000);
    const summary=ground?(span?span+' min':'Single scan')+' · Latest '+local(last):
      satellite?'Clouds · '+local(satellite.image.time):'No weather at this zoom';
    const issue=failure || (regionalIssue?(regionalIssue.startsWith('Offline')?'Offline · cached radar':'Regional radar unavailable'):
      cached && !grid && !tick.india?'Cached imagery':infraredTooCoarse?'Zoom out for satellite':
      age>20?'Scan '+age+' min old':'');
    $('brief').textContent=issue || summary;
    $('brief').classList.toggle('warning',!!issue);
    $('status').textContent=[range,
      tick.india?(imageRegion?imageLabel:'IMD ground radar'):'',
      cached?'Cached Sirocco imagery':'',
      europeLabel,sirocco,detail?'Native grid '+detail:'',
      regionalIssue || (regionalJob && !published?'Checking '+regionalKey+' radar…':''),
      age>20?'Latest '+desktopRegion()+' scan '+age+' min old':'',
      infraredTooCoarse?'Satellite imagery too coarse at this zoom':'',failure].filter(Boolean).join(' · ');
  }
  async function show(){
    if(!ticks.length)return;
    const version=++revision,tick=ticks[index];
    const gifs=playbackGifs();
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
    let evicted=false;
    const [result,raster]=await Promise.all([Promise.allSettled(next.map(async ({grid,step,reference})=>{
      const [item,mask]=await Promise.all([load(grid,step),load(reference,8)]);
      return {grid,item,reference,mask};
    })),loadRaster(tick.india).catch(error=>{evicted=error?.evicted;return false;})]);
    if(version!==revision)return;
    // A very large history without disk backing may exceed the replay budget.
    // Keep playing the available observations instead of losing all radar.
    if(ticks===regionalTicks && ticks.length>1 && (evicted || result.some(r=>r.reason?.evicted))){
      regionalTicks=ticks.filter(t=>t!==tick);
      return refreshView();
    }
    const failed=raster===false || result.some(r=>r.status==='rejected');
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
    // A transparent rain pixel is not a place to paint a colored cloud top.
    // Keep IR as the fallback until the selected regional scan has decoded.
    const regionalScan=tick.india || layers.some(f=>f.grid.endpoint);
    displayedGifs=gifs.flatMap(layer=>{
      const infrared=catalog[layer.key].mode===3;
      if(regionalScan && infrared)return [];
      const image=gifFrame(layer.key,tick.time,infrared);
      return image?[{...layer,image}]:[];
    });
    displayedTick=tick;displayedRaster=raster;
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
    if(!window.desktopFeeds)warmEuropeanFrames();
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
      if(window.desktopFeeds){$('brief').textContent=$('status').textContent='Waiting for a radar scan…';repaint();return;}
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
  const maxZoom=800; // Allow a ~34 km wide view even on a widescreen monitor.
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
    lon=projectedLon(lon+dx);lat=clamp(lat+dy,-89,89);zoom=clamp(zoom*by,.60,maxZoom);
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
      zoom=clamp(fromZoom*zoomRatio**amount,.60,maxZoom);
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
    $('tour').textContent=active?'Stop tour':clip?'Replay tour':'Chicago tour';
    $('tour').setAttribute('aria-pressed',String(active));
    if(clip)$('tour').setAttribute('aria-label',active?'Stop Chicago tour':'Replay Chicago tour');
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
      annotations.setWind(true);
      const preload=Promise.all([requestGeography(true),refreshSirocco(feeds),...feeds.map(prepareGif)]);
      // The Clip can fly over the bundled map while observations arrive.
      if(clip)await Promise.race([preload,new Promise(resolve=>setTimeout(resolve,1200))]);
      else await preload;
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
  let sized=false;
  function resize(){
    const ratio=Math.min(devicePixelRatio,2,maxTexture/Math.max(canvas.clientWidth,canvas.clientHeight));
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(sized && canvas.width===w && canvas.height===h)return;
    sized=true;canvas.width=w;canvas.height=h;
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,weatherTarget);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,canvas.width,canvas.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,weatherFramebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,weatherTarget,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Weather layer unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,empty);gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);
    gl.uniform2f(u.screen,canvas.width,canvas.height);cameraChanged();
  }
  function pointOnGlobe(e){
    const w=canvas.clientWidth,h=canvas.clientHeight,den=Math.min(w,h)*zoom;
    const rect=canvas.getBoundingClientRect();
    const x=(2*(e.clientX-rect.left)-w)/den,y=(h-2*(e.clientY-rect.top))/den,d=x*x+y*y;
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
    if(clip)details.close();
    stopTour();focus(...positions[e.target.value]);canvas.focus();
  };
  $('tour').onclick=()=>{details.close();chicagoTour().catch(error=>console.warn('Chicago tour',error));};
  function launchTour(){
    if(tourRun)return;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      details.close();$('region').value='chi';focus(...positions.chi,{duration:1});
    }else $('tour').click();
  }
  $('history').onclick=()=>{details.close();europeHistory=!europeHistory;refreshView();};
  $('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'Pause':'Play';schedule();};
  $('time').oninput=e=>seek(Number(e.target.value));
  $('time').addEventListener('wheel',wheelTime,{passive:false});
  document.addEventListener('visibilitychange',schedule);
  // Only restore an in-memory camera snapshot passed by the Android activity.
  if(mobile && location.host==='app.local'){
    window.drizzleState=()=>[lon,lat,zoom,$('region').value,$('wind').getAttribute('aria-pressed')==='true',playing];
    if(location.hash.length>1)try{
      const [x,y,z,key,wind,play]=JSON.parse(decodeURIComponent(location.hash.slice(1)));
      if([x,y,z].every(Number.isFinite) && Math.abs(x)<=180 && Math.abs(y)<=89 &&
          z>=.6 && z<=maxZoom && Object.hasOwn(positions,key)){
        lon=x;lat=y;zoom=z;$('region').value=key;
        annotations.setWind(wind===true);
        playing=play===true;$('play').textContent=playing?'Pause':'Play';
      }
    }catch{/* A malformed snapshot starts at the world view. */}
  }
  addEventListener('resize',resize);resize();
  // A wrapped label or warning can resize the map without a window resize.
  new ResizeObserver(resize).observe(canvas);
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
  ready=true;
  if(clip)$('tour').disabled=false;
  if(tourRequested)launchTour();
  refreshSirocco().catch(()=>{});
  setInterval(()=>{
    if(document.hidden)return;
    requestRegional();
    timeline().catch(()=>{});
    refreshSirocco().catch(()=>{});
  },60000);
}
globe().catch(e=>{
  document.getElementById('brief').textContent='Could not load the map. See Info for details.';
  document.getElementById('status').textContent=e.message;
});
