/* 글씨·그림이 판(패널) 밖으로 넘치거나 위가 잘리지 않게 자동으로 줄여 맞춰요.
   - 판 안 내용이 넘치면: 안쪽 요소를 같은 비율로 줄여요 (zoom)
   - 글씨만 있는 칸이면: 글씨 크기를 줄여요
   - 교실 이름표처럼 부모 칸에 붙은 이름표는 부모 칸 너비에 맞춰요 */
(function(){
  const BOX=['#panel','#chalk','#board','#pRight','#pTeam','#ticker','#notice','#streak','#board2>*','.mo-pn .lst','.mo-pm','#fb','#card','.paused .pp',
    '.opt','.btn','.xst','.chip','.res div','.slot','.tile','.news','.rcard b','.rcard span','.sos','.qtext','.ptitle','.psub',
    '.lb-c','.lb-h','.lb-f','.rs-p','.rs-h','.rs-f','.eb-s','.eb-b','.eb-a','.vb-k','.vdone','.vb-bar span','#side .vac','.pill','#big>*','.mo-pn .cnt','.mo-pn .ln','.mo-pm .ln',
    '.ov-r .nm','.ov-r .sc','.ov-t','.ov-p','.ov-b','.ov-b2','.ov-w','.bubble','#hPhase','#hAct','#hVac','#hVacWord','#hBusy','#hCode','#pauseLbl','.u','.sw button','.tab','.cls button','.win','.lcard'];
  const INPARENT=['.rname','.rbar','.rppl','.room .stamp','.rlock','.bz .n','.bz .b','.unitTag'];
  const MIN=0.35;
  const isText=n=>n.nodeType===3&&n.textContent.trim();
  const visible=el=>el.offsetParent!==null||getComputedStyle(el).position==='fixed';
  function inner(el){
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),s=el.offsetWidth?r.width/el.offsetWidth:1;
    const px=k=>parseFloat(cs[k])||0;
    return {l:r.left+(px('borderLeftWidth')+px('paddingLeft'))*s,r:r.right-(px('borderRightWidth')+px('paddingRight'))*s,
            t:r.top+(px('borderTopWidth')+px('paddingTop'))*s,b:r.bottom-(px('borderBottomWidth')+px('paddingBottom'))*s};
  }
  function used(el){
    const rg=document.createRange();rg.selectNodeContents(el);
    let L=1e9,R=-1e9,T=1e9,B=-1e9;
    const skip=[...el.children].filter(k=>getComputedStyle(k).position==='absolute').map(k=>k.getBoundingClientRect());
    for(const q of rg.getClientRects()){if(skip.some(r=>q.left>=r.left-1&&q.right<=r.right+1&&q.top>=r.top-1&&q.bottom<=r.bottom+1))continue;if(!q.width&&!q.height)continue;L=Math.min(L,q.left);R=Math.max(R,q.right);T=Math.min(T,q.top);B=Math.max(B,q.bottom)}
    return L>R?null:{l:L,r:R,t:T,b:B};
  }
  function ratio(el){
    const a=inner(el),u=used(el);if(!u)return 1;
    const aw=a.r-a.l,ah=a.b-a.t,uw=u.r-u.l,uh=u.b-u.t;
    const cs=getComputedStyle(el);
    const fixedH=true,over=u.l<a.l-1||u.r>a.r+1||(fixedH&&(u.t<a.t-1||u.b>a.b+1));
    if(!over||aw<=0||ah<=0)return 1;
    return Math.max(MIN,Math.min(1,aw/uw,fixedH?ah/uh:1));
  }
  function fitBox(el){
    if(!visible(el))return;
    const kids=[...el.children];
    if(kids.length&&[...el.childNodes].some(isText)){            // 글씨와 요소가 섞여 있으면 글씨를 감싸요
      for(const n of [...el.childNodes])if(isText(n)){const sp=document.createElement('span');sp.className='fz';n.replaceWith(sp);sp.appendChild(n)}
    }
    const ks=[...el.children].filter(k=>getComputedStyle(k).display!=='none'&&getComputedStyle(k).position!=='absolute');
    if(!ks.length){                                              // 글씨만 있는 칸
      el.style.fontSize='';const base=parseFloat(getComputedStyle(el).fontSize);let f=base;
      for(let i=0;i<8;i++){const r=ratio(el);if(r>=1)break;f=Math.max(base*MIN,f*Math.min(.96,r));el.style.fontSize=f+'px';if(f<=base*MIN)break}
      return;
    }
    ks.forEach(k=>k.style.zoom='');
    const r=ratio(el);if(r>=1)return;
    const z=Math.max(MIN,r*.96);ks.forEach(k=>k.style.zoom=z);
  }
  function fitInParent(el){
    if(!visible(el)||!el.parentElement)return;
    el.style.fontSize='';const base=parseFloat(getComputedStyle(el).fontSize);let f=base;
    for(let i=0;i<8;i++){
      const p=inner(el.parentElement),r=el.getBoundingClientRect(),aw=(p.r-p.l)-6;
      if(r.width<=aw+0.5&&r.left>=p.l-1&&r.right<=p.r+1)break;
      f=Math.max(base*MIN,f*Math.min(.96,aw/r.width));el.style.fontSize=f+'px';if(f<=base*MIN)break;
    }
  }
  let busy=false,queued=false,obs=null;
  function fitAll(){
    queued=false;if(busy)return;busy=true;if(obs)obs.disconnect();
    try{
      for(const sel of INPARENT)document.querySelectorAll(sel).forEach(fitInParent);
      // 안쪽 칸부터 맞추고 바깥 판을 맞춰요
      const els=[];for(const sel of BOX)document.querySelectorAll(sel).forEach(e=>els.push(e));
      els.sort((a,b)=>depth(b)-depth(a));
      [...new Set(els)].forEach(fitBox);
    }catch(e){}
    busy=false;if(obs)obs.observe(document.body,{childList:true,subtree:true,characterData:true});
  }
  const depth=e=>{let d=0;while(e=e.parentElement)d++;return d};
  function queue(){if(queued)return;queued=true;requestAnimationFrame(()=>requestAnimationFrame(fitAll))}
  window.fitPanels=queue;
  function start(){
    obs=new MutationObserver(queue);obs.observe(document.body,{childList:true,subtree:true,characterData:true});
    addEventListener('resize',queue);
    if(document.fonts&&document.fonts.ready)document.fonts.ready.then(queue);
    document.addEventListener('load',e=>{if(e.target.tagName==='IMG')queue()},true);
    queue();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
