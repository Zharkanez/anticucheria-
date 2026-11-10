(function(){
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine   = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* cinta */
  var items=['Desde 1949','Av. Sáenz Peña 1480','Al carbón','Callao, Perú','Av. Fernandini','Corazón de res','Porciones chalacas'];
  var h=''; for(var r=0;r<2;r++){ items.forEach(function(t){ h+='<span>'+t+' <i>&#9670;</i></span>'; }); }
  document.getElementById('cinta').innerHTML=h;

  /* nav fijo con transicion suave de fondo y sin tirones */
  var nav=document.getElementById('nav'), navbg=document.getElementById('navbg'), wa=document.getElementById('waFloat');
  var fijo=false, tickingScroll=false;
  function updateNavScroll(){
    var y = window.scrollY || document.documentElement.scrollTop;
    if(!fijo && y > 50){
      fijo = true;
      if(nav) nav.classList.add('scrolled');
      if(navbg) navbg.classList.add('on');
      if(wa) wa.classList.add('on');
    } else if(fijo && y < 20){
      fijo = false;
      if(nav) nav.classList.remove('scrolled');
      if(navbg) navbg.classList.remove('on');
      if(wa) wa.classList.remove('on');
    }
    tickingScroll = false;
  }
  addEventListener('scroll', function(){
    if(!tickingScroll){
      window.requestAnimationFrame(updateNavScroll);
      tickingScroll = true;
    }
  }, {passive:true});

  /* ═══ canvas de brasas ═══ */
  var cv=document.getElementById('fx'), ctx=cv.getContext('2d');
  var aro=document.getElementById('aro'), nucleo=document.getElementById('nucleo');
  var W=0,H=0,dpr=Math.min(devicePixelRatio||1,2), ps=[];
  function fit(){ W=innerWidth; H=innerHeight; cv.width=W*dpr; cv.height=H*dpr; ctx.setTransform(dpr,0,0,dpr,0,0); }
  fit(); addEventListener('resize', fit);
  function push(x,y,n,o){
    o=o||{};
    for(var i=0;i<n;i++){
      var a=(o.a0||0)+Math.random()*(o.spread||6.2832), sp=(o.sp||1)*(.35+Math.random()*1.5);
      ps.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-(o.up||1),
               r:(o.r||2.1)*(.5+Math.random()), life:1, dec:.007+Math.random()*.015});
    }
    if(ps.length>420) ps.splice(0, ps.length-420);
  }
  function mix(a,b,t){return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
  var C1=[255,236,178],C2=[228,130,52],C3=[150,48,28];
  var lienzoSucio = false;
  function loop(){
    if(!ps.length){
      if(lienzoSucio){ ctx.clearRect(0,0,W,H); lienzoSucio=false; }
      return requestAnimationFrame(loop);          // sin chispas, sin trabajo
    }
    lienzoSucio = true;
    ctx.clearRect(0,0,W,H); ctx.globalCompositeOperation='lighter';
    for(var i=ps.length-1;i>=0;i--){
      var p=ps[i];
      p.x+=p.vx; p.y+=p.vy; p.vy+=.028; p.vx*=.986; p.vy*=.986; p.life-=p.dec;
      if(p.life<=0){ ps.splice(i,1); continue; }
      var t=1-p.life, c=t<.5?mix(C1,C2,t*2):mix(C2,C3,(t-.5)*2);
      ctx.globalAlpha=Math.max(0,p.life)*.82;
      ctx.fillStyle='rgb('+(c[0]|0)+','+(c[1]|0)+','+(c[2]|0)+')';
      ctx.beginPath(); ctx.arc(p.x,p.y,p.r*(.4+p.life*.9),0,6.2832); ctx.fill();
    }
    ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
    requestAnimationFrame(loop);
  }
  if(!reduce) requestAnimationFrame(loop);

  /* ═══ cursor: aro de brasa con retraso + núcleo ═══ */
  if(fine && !reduce){
    document.body.classList.add('hasfx');
    var mx=innerWidth/2, my=innerHeight/2, ax=mx, ay=my, visible=false;
    addEventListener('mousemove', function(e){
      mx=e.clientX; my=e.clientY;
      nucleo.style.transform='translate('+mx+'px,'+my+'px)';
      if(!visible){ aro.style.opacity='1'; nucleo.style.opacity='1'; visible=true; }
      push(mx, my, 2, {sp:.7, up:1, r:2, spread:1.7, a0:-2.4});
    }, {passive:true});
    (function seguir(){
      ax += (mx-ax)*0.16; ay += (my-ay)*0.16;
      aro.style.left=ax+'px'; aro.style.top=ay+'px';
      requestAnimationFrame(seguir);
    })();
    addEventListener('mousedown', function(){ push(mx,my,30,{sp:2.4,up:1.4,r:2.6}); });
    document.querySelectorAll('a,button').forEach(function(el){
      el.addEventListener('mouseenter', function(){ aro.classList.add('grande'); });
      el.addEventListener('mouseleave', function(){ aro.classList.remove('grande'); });
    });
  }

  /* ═══ revelado al entrar en pantalla ═══
     Con clase CSS y una sola transición: el navegador la resuelve en el
     compositor y no repinta la página, así que no parpadea. */
  var rvs = Array.prototype.slice.call(document.querySelectorAll('.rv'));
  if(!reduce && 'IntersectionObserver' in window){
    rvs.forEach(function(el){
      if(el.getBoundingClientRect().top < innerHeight * 0.92) return;  // lo visible no se toca
      el.classList.add('oculto');
    });
    var ro = new IntersectionObserver(function(es){
      es.forEach(function(e){
        if(!e.isIntersecting) return;
        var i = e.target.dataset.i ? +e.target.dataset.i : 0;
        setTimeout(function(){ e.target.classList.remove('oculto'); }, i * 70);
        ro.unobserve(e.target);
      });
    }, {threshold:0.12, rootMargin:'0px 0px -5% 0px'});
    document.querySelectorAll('.rv.oculto').forEach(function(el, i){
      el.dataset.i = i % 4; ro.observe(el);
    });
    // red de seguridad: nada se queda invisible pase lo que pase
    setTimeout(function(){
      document.querySelectorAll('.rv.oculto').forEach(function(el){ el.classList.remove('oculto'); });
    }, 8000);
  }

  /* ═══ paralaje de las franjas de foto ═══ */
  if(!reduce && matchMedia('(min-width: 760px)').matches){
    var bandas = Array.prototype.slice.call(document.querySelectorAll('.banda'));
    var pidiendo = false;
    var mover = function(){
      pidiendo = false;
      var vh = innerHeight;
      bandas.forEach(function(bn){
        var r = bn.getBoundingClientRect();
        if(r.bottom < -200 || r.top > vh + 200) return;
        var img = bn.querySelector('img'); if(!img) return;
        var avance = (r.top + r.height/2 - vh/2) / vh;      // -1 … 1
        img.style.transform = 'translate3d(0,' + (avance * -34).toFixed(1) + 'px,0)';
      });
    };
    addEventListener('scroll', function(){
      if(!pidiendo){ pidiendo = true; requestAnimationFrame(mover); }
    }, {passive:true});
    mover();
  }

  /* ═══ botones magnéticos: se inclinan hacia el puntero ═══ */
  if(fine && !reduce){
    document.querySelectorAll('.btn').forEach(function(bt){
      bt.addEventListener('mousemove', function(ev){
        var r = bt.getBoundingClientRect();
        var dx = (ev.clientX - r.left - r.width/2) / r.width;
        var dy = (ev.clientY - r.top - r.height/2) / r.height;
        bt.style.transform = 'translate(' + (dx*7).toFixed(1) + 'px,' + (dy*5 - 2).toFixed(1) + 'px)';
      });
      bt.addEventListener('mouseleave', function(){ bt.style.transform = ''; });
    });
  }

  /* ═══ LOADER ═══ */
  var L=document.getElementById('loader'), stick=document.getElementById('stick'),
      wrapP=document.getElementById('paloWrap'), quemada=document.getElementById('quemada'),
      punta=document.getElementById('punta'), cuenta=document.getElementById('cuenta'),
      parrilla=document.getElementById('parrilla'), lmarca=document.getElementById('lmarca');
  var CL=['m1','m2','m3','m2','m1'], TOP=[5,1,7,2,4], ROT=[-4,3,-2,3,-4], meats=[];
  for(var k=0;k<5;k++){
    var m=document.createElement('div');
    m.className='meat '+CL[k];
    m.style.left=(10+k*54)+'px'; m.style.top=TOP[k]+'px'; m.style.transform='rotate('+ROT[k]+'deg)';
    wrapP.appendChild(m); meats.push(m);
  }
  function A(el,kf,ms,ez){ return el.animate(kf,{duration:ms,easing:ez||'cubic-bezier(.22,.7,.3,1)',fill:'forwards'}); }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }

  var done=false, pct=0, raf=null;
  function finish(){
    if(done) return; done=true;
    if(raf) cancelAnimationFrame(raf);
    document.body.style.overflow='';
    L.animate([{opacity:1},{opacity:0}],{duration:540,easing:'cubic-bezier(.4,0,.2,1)',fill:'forwards'})
     .finished.then(function(){ L.style.display='none'; });
    var v=document.getElementById('heroVideo'); if(v&&v.paused){ v.play().catch(function(){}); }
  }
  document.getElementById('skip').addEventListener('click', finish);
  L.addEventListener('click', function(e){ if(e.target===L) finish(); });

  function arder(){
    var m=0;
    (function paso(){
      if(done) return;
      m += (pct-m)*0.14; var v=Math.min(100,m);
      quemada.style.width=v+'%'; cuenta.textContent=Math.round(v);
      if(v>0.6){
        punta.style.opacity='1'; punta.style.left=v+'%';
        var r=quemada.getBoundingClientRect();
        if(Math.random()<0.8) push(r.left+r.width, r.top+r.height/2, 2, {sp:.8,up:1.5,r:1.5,spread:1.2,a0:-2.2});
      }
      raf=requestAnimationFrame(paso);
    })();
  }

  async function run(){
    var visto=false;
    try{ visto = sessionStorage.getItem('cecis_v3')==='1'; sessionStorage.setItem('cecis_v3','1'); }catch(e){}
    if(reduce || visto){ L.style.display='none'; document.body.style.overflow=''; return; }
    document.body.style.overflow='hidden';
    arder();
    A(parrilla,[{opacity:0},{opacity:1}],700);
    A(lmarca,[{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}],600);
    var LL=document.getElementById('llogo');
    LL.style.opacity='1';
    A(LL,[{opacity:0,transform:'scale(.82)'},{opacity:1,transform:'scale(1)'}],780,'cubic-bezier(.2,.8,.25,1)');
    var r=wrapP.getBoundingClientRect();
    A(stick,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],420,'cubic-bezier(.2,.8,.25,1)');
    await sleep(330);
    for(var i=0;i<5;i++){
      if(done) return;
      var el=meats[i], rot=ROT[i];
      el.style.opacity='1';
      A(el,[
        {transform:'translateY(-210px) rotate('+(rot-26)+'deg)', opacity:0},
        {transform:'translateY(0) rotate('+(rot-3)+'deg)', opacity:1, offset:.8},
        {transform:'translateY(0) rotate('+rot+'deg) scale(1.09,.88)', offset:.9},
        {transform:'translateY(0) rotate('+rot+'deg) scale(1,1)'}
      ],330,'cubic-bezier(.5,0,.75,.4)');
      (function(idx){ setTimeout(function(){ push(r.left+38+idx*54, r.top+32, 11, {sp:1.2,up:.5,r:1.8}); },255); })(i);
      pct=(i+1)*20;
      await sleep(190);
    }
    if(done) return;
    await sleep(240);
    // el palo baja a la parrilla
    var pr=parrilla.getBoundingClientRect();
    var caida=Math.round(pr.top + pr.height*0.30 - r.top - 32);
    A(wrapP,[{transform:'translateY(0)'},{transform:'translateY('+caida+'px)'}],380,'cubic-bezier(.5,0,.8,.35)');
    await sleep(370);
    if(done) return;
    for(var b=0;b<5;b++) push(r.left+38+b*54, r.top+32+caida, 32, {sp:2.7,up:1.9,r:2.4});
    A(parrilla,[{opacity:1},{opacity:1,filter:'brightness(1.5)'},{opacity:1,filter:'brightness(1)'}],520);
    await sleep(300);
    finish();
  }
  if(document.readyState==='complete') run(); else addEventListener('load', run);
  setTimeout(finish, 7000);
})();
