export function webCalls(db, target, person, privacy, invite) {
  const $ = id => document.getElementById(id);
  const panel = document.createElement('dialog');
  const note=document.createElement('small');
  note.textContent='Для входящих звонков открой настройки приватности и разреши звонки.';
  note.style.cssText='color:#ffa4cb;margin:8px 0;';
  $('privacyCalls').closest('label').after(note);
  const updateNote=()=>{note.hidden=$('privacyCalls').value!=='nobody'};
  $('privacyCalls').addEventListener('change',updateNote);
  updateNote();
  panel.className = 'call-dialog';
  panel.id = 'callDialog';
  panel.innerHTML = `<div class="call-stage"><div class="call-head"><span class="call-pulse"></span>
    <div><b id="callTitle"></b><small role="status" id="callStatus"></small></div></div>
    <div class="call-videos"><video autoplay playsinline id="callRemoteVideo"></video>
    <video autoplay playsinline muted id="callLocalVideo"></video><div class="call-audio-art" id="callAudioArt">☎</div></div>
    <div class="call-controls"><button id="callAccept">Ответить</button><button id="callPlay" hidden>Включить звук</button>
    <button id="callMute"></button><button id="callCamera"></button><button id="callHangup" class="decline"></button></div></div>`;
  document.body.append(panel);
  const remote=$('callRemoteVideo'), local=$('callLocalVideo'), end=$('callHangup');
  const status = s => $('callStatus').textContent=s;
  let active, channel, uid, poll, ready=false;
  const seen=new Set(), finished=new Set();
  let audio;
  function enableAudio(){
    try {
      const Context=window.AudioContext||window.webkitAudioContext;
      if(!Context)return;
      audio ||= new Context();
      if(audio.state!=='running')void audio.resume().catch(()=>{});
    }catch{}
  }
  document.addEventListener('pointerdown',enableAudio,{once:true});
  function silence(c){
    clearInterval(c.ring);
    clearTimeout(c.fallback);
    c.gain?.disconnect();
    c.gain=null;
  }
  function ring(c){
    if(c.answering||active!==c)return;
    const pulse=()=>{
      if(active!==c)return;
      if(c.incoming)navigator.vibrate?.([200,120,200]);
      if(audio?.state!=='running')return;
      c.gain ||= audio.createGain();
      c.gain.connect(audio.destination);
      const notes=c.incoming?[[660,0,.24],[880,.31,.3]]:[[425,0,1]];
      for(const [freq,delay,duration] of notes){
        const osc=audio.createOscillator(),env=audio.createGain(),t=audio.currentTime+delay;
        osc.frequency.value=freq;
        env.gain.setValueAtTime(0,t).linearRampToValueAtTime(.085,t+.025)
          .setValueAtTime(.085,t+duration-.035).linearRampToValueAtTime(0,t+duration);
        osc.connect(env).connect(c.gain);
        osc.start(t);osc.stop(t+duration);
      }
    };
    c.ring=setInterval(pulse,c.incoming?2400:4000);
    pulse();
  }
  async function fallback(c){
    const pending=()=>active===c&&!c.delivered&&!c.answering;
    if(!pending())return;
    try{
      const {data}=await db.rpc('mw_recent_signals');
      for(const row of data||[])if(row.call_id===c.id)await receive(row);
      if(!pending())return;
      await invite(c,pending);
      if(pending())status('Приглашение отправлено в чат');
    }catch{if(pending())status('Вызов идёт. Не удалось отправить приглашение в чат.')}
  }
  function controls(ringing, video) {
    $('callAccept').hidden=!ringing;
    $('callPlay').hidden=true;
    $('callMute').hidden=ringing;
    $('callCamera').hidden=ringing||!video;
    $('callMute').textContent='Выключить микрофон';
    $('callCamera').textContent='Выключить камеру';
    end.textContent=ringing?'Отклонить':'Завершить';
    remote.hidden=local.hidden=!video||ringing;
    $('callAudioArt').hidden=video&&!ringing;
  }
  async function send(c,kind,payload={}) {
    const {error}=await db.from('call_signals').insert({sender_id:c.me,recipient_id:c.peer,call_id:c.id,kind,payload});
    if(error) throw error;
  }
  function timeout(c,ms,msg) {
    clearTimeout(c.timer);
    c.timer=setTimeout(()=>stop(c,msg),ms);
  }
  function stop(c,msg='',notify=true) {
    if(!c||active!==c)return;
    active=null;
    finished.add(c.id);
    clearTimeout(c.timer);
    silence(c);
    c.pc?.close();
    c.media?.getTracks().forEach(t=>t.stop());
    local.srcObject=remote.srcObject=null;
    if(notify && (c.incoming||c.sent)) void send(c,c.waiting?'reject':'hangup').catch(()=>{});
    if(!msg){panel.close();return}
    controls(true,false);
    $('callAccept').hidden=true;
    end.textContent='Закрыть';
    status(msg);
    setTimeout(()=>{if(!active)panel.close()},4500);
  }
  function open(peer,video,row) {
    const c=active={me:uid,peer,video,id:row?.call_id||crypto.randomUUID(),incoming:row,waiting:!!row,ice:[],out:[]};
    $('callTitle').textContent=person(peer)?.name|| (row?'Входящий звонок':$('activeChatName').textContent);
    controls(!!row,video);
    status(row?(video?'Входящий видеозвонок':'Входящий аудиозвонок'):'Подключение…');
    if(!panel.open)panel.showModal();
    timeout(c,45000,'Нет ответа');
    return c;
  }
  function play(c) {
    remote.play().then(()=>{if(active===c)$('callPlay').hidden=true}).catch(()=>{if(active===c)$('callPlay').hidden=false});
  }
  async function apply(c,sdp) {
    await c.pc.setRemoteDescription(sdp);
    for(const ice of c.ice.splice(0)) await c.pc.addIceCandidate(ice).catch(()=>{});
  }
  function fail(c,e) {
    stop(c,e?.name==='NotAllowedError'?'Разреши доступ к микрофону'+(c.video?' и камере':'')+' в браузере.':
      e?.name==='NotFoundError'?'Устройство ввода не найдено':'Не удалось подключиться. Проверь сеть и повтори вызов.');
  }
  async function negotiate(c) {
    try {
      c.waiting=false;
      silence(c);
      enableAudio();
      controls(false,c.video);
      if(!c.me||!c.peer)return stop(c,'Открой личный чат после входа.');
      if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)return stop(c,'Открой сайт в Safari или Chrome.');
      status(c.video?'Доступ к камере и микрофону…':'Доступ к микрофону…');
      const media=await navigator.mediaDevices.getUserMedia({audio:true,video:c.video?{facingMode:'user'}:false});
      if(active!==c){media.getTracks().forEach(t=>t.stop());return}
      c.media=media;
      if(c.video)local.srcObject=media;
      const pc=c.pc=new RTCPeerConnection({iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun.cloudflare.com:3478']}]});
      const incoming=new MediaStream();
      remote.srcObject=incoming;
      pc.ontrack=e=>{if(c===active){incoming.addTrack(e.track);play(c)}};
      pc.onicecandidate=e=>{
        if(!e.candidate||active!==c)return;
        const candidate=e.candidate.toJSON();
        if(!c.sent)c.out.push(candidate);
        else void send(c,'ice',{candidate}).catch(()=>{});
      };
      pc.onconnectionstatechange=()=>{
        if(active!==c)return;
        if(pc.connectionState==='connected'){clearTimeout(c.timer);status('На связи')}
        if(pc.connectionState==='failed')stop(c,'Связь не установлена. Попробуйте другую сеть.');
        if(pc.connectionState==='disconnected'){status('Восстанавливаем связь…');timeout(c,12000,'Связь потеряна')}
      };
      media.getTracks().forEach(t=>pc.addTrack(t,media));
      status(c.incoming?'Соединяем…':'Вызываем…');
      if(c.incoming)await apply(c,c.incoming.payload.sdp);
      await pc.setLocalDescription(c.incoming?await pc.createAnswer():await pc.createOffer());
      if(active!==c)return;
      await send(c,c.incoming?'answer':'offer',{mode:c.video?'video':'audio',sdp:pc.localDescription.toJSON()});
      if(active!==c){await send(c,'hangup');return}
      c.sent=true;
      if(!c.incoming&&!c.answering){
        timeout(c,45000,'Нет ответа');
        if(!c.delivered)c.fallback=setTimeout(()=>void fallback(c),6000);
        ring(c);
      }
      for(const candidate of c.out.splice(0))void send(c,'ice',{candidate}).catch(()=>{});
    }catch(e){fail(c,e)}
  }
  async function receive(row) {
    if(!uid||row.recipient_id!==uid||seen.has(row.id)||finished.has(row.call_id))return;
    seen.add(row.id);
    if(seen.size>1500)seen.delete(seen.values().next().value);
    const c=active;
    if(row.kind==='offer'){
      if(c?.id===row.call_id)return;
      const allowed=privacy();
      const contact=document.querySelector('[data-recipient-id="'+row.sender_id+'"]')?.dataset.lastMessageAt;
      if(c||allowed==='nobody'||(allowed==='contacts'&&!contact)){
        finished.add(row.call_id);
        return send({me:uid,peer:row.sender_id,id:row.call_id},'reject').catch(()=>{});
      }
      const next=open(row.sender_id,row.payload.mode==='video',row);
      if(!document.hidden)void send(next,'ringing').catch(()=>{});
      ring(next);
      return;
    }
    if(!c||c.id!==row.call_id||c.peer!==row.sender_id)return;
    if(['reject','hangup'].includes(row.kind))return stop(c,row.kind==='reject'?'Вызов отклонён. Проверьте у получателя «Приватность → Звонки».':'Звонок завершён',false);
    if(row.kind==='ringing'&&!c.incoming&&!c.answering){
      c.delivered=true;
      clearTimeout(c.fallback);
      status('Вызов доставлен. Ждём ответа…');
      return;
    }
    if(row.kind==='ice'){
      if(c.pc?.remoteDescription)await c.pc.addIceCandidate(row.payload.candidate).catch(()=>{});
      else c.ice.push(row.payload.candidate);
    }
    if(row.kind==='answer'&&!c.incoming&&c.pc?.signalingState==='have-local-offer'&&!c.answering){
      c.answering=true;
      silence(c);
      status('Соединяем…');
      timeout(c,25000,'Не удалось установить связь');
      try{await apply(c,row.payload.sdp)}catch(e){fail(c,e)}
    }
  }
  function listen() {
    const id=$('appView').hidden?null:target().me;
    if(uid===id)return;
    stop(active);
    uid=id; ready=false;
    if(channel)void db.removeChannel(channel);
    clearInterval(poll);
    if(!id)return;
    let reading=false;
    async function catchUp(){
      if(reading||uid!==id)return;
      reading=true;
      try{
        const {data}=await db.rpc('mw_recent_signals');
        if(!data||uid!==id)return;
        for(const row of data)await receive(row);
      }finally{reading=false}
    }
    channel=db.channel('webcalls-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'call_signals',filter:'recipient_id=eq.'+id},({new:row})=>receive(row))
      .subscribe(state=>{if(uid===id){ready=state==='SUBSCRIBED';if(ready)void catchUp()}});
    void catchUp();
    let lastRead=Date.now();
    poll=setInterval(()=>{
      if(!ready||active&&!active.pc?.remoteDescription||Date.now()-lastRead>=10000){
        lastRead=Date.now(); void catchUp();
      }
    },2500);
  }
  function sync(){
    listen();
    document.querySelector('.call-actions').hidden=!target().peer;
  }
  const observer=new MutationObserver(sync);
  for(const el of [$('appView'),$('conversationPanel')])observer.observe(el,{attributes:true,attributeFilter:['hidden']});
  sync();
  for(const video of [false,true])$(video?'startVideoCall':'startAudioCall').onclick=()=>{
    listen();
    if(!active)void negotiate(open(target().peer,video));
  };
  $('callAccept').onclick=()=>{if(active?.waiting)void negotiate(active)};
  $('callPlay').onclick=()=>{if(active)play(active)};
  for(const [button,kind,label] of [['callMute','audio','микрофон'],['callCamera','video','камеру']]){
    $(button).onclick=()=>{
      const track=active?.media?.getTracks().find(t=>t.kind===kind);
      if(track){track.enabled=!track.enabled;$(button).textContent=(track.enabled?'Выключить ':'Включить ')+label}
    };
  }
  end.onclick=()=>active?stop(active):panel.close();
  panel.oncancel=()=>stop(active);
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&active?.waiting)void send(active,'ringing').catch(()=>{});
  });
  window.addEventListener('pagehide',()=>stop(active));
  async function join(peer,id,button){
    enableAudio();
    listen();
    if(active && (active.id!==id||active.peer!==peer))return;
    button.disabled=true;
    try{
      const {data,error}=await db.rpc('mw_recent_signals');
      if(error)throw error;
      const rows=data.filter(row=>row.call_id===id&&row.sender_id===peer);
      const offer=rows.find(row=>row.kind==='offer');
      if(!offer||finished.has(id)||rows.some(row=>row.kind==='hangup')){
        button.textContent='Звонок завершён';return;
      }
      await receive(offer);
      for(const row of rows)if(row.kind==='ice')await receive(row);
      if(active?.id===id&&active.peer===peer&&active.waiting)await negotiate(active);
      else button.textContent='Вызов недоступен';
    }catch{button.disabled=false;button.textContent='Повторить подключение'}
  }
  const requestedCall=new URLSearchParams(location.search);
  const requestedId=requestedCall.get('mwJoin');
  const requestedPeer=requestedCall.get('mwFrom');
  if(requestedId&&requestedPeer){
    const joinButton=document.createElement('button');
    joinButton.type='button';
    joinButton.hidden=true;
    document.body.append(joinButton);
    void join(requestedPeer,requestedId,joinButton).finally(()=>{
      requestedCall.delete('mwJoin');
      requestedCall.delete('mwFrom');
      const clean=location.pathname+(requestedCall.size?'?'+requestedCall.toString():'')+location.hash;
      history.replaceState(null,'',clean);
      joinButton.remove();
    });
  }
  return join;
}

export function webTyping(){
  const style=document.createElement('style');
  style.textContent=`
    #callDialog [hidden], #appView .call-actions[hidden], #emailView #springMirror {display:none!important}
    #callDialog {max-height:92dvh;overflow:auto}
    #callDialog .call-head {overflow-wrap:anywhere}
    #callDialog .call-head>div {min-width:0}
    #appView .call-actions {position:relative;z-index:4;pointer-events:auto;flex:none}
    #appView .call-actions button {touch-action:manipulation;pointer-events:auto}
    #emailView #springEmail.mirror-active>input#email,
    #appView #messageForm #messageInput, #appView input[type=search], #appView textarea,
    #appView input[type=text], #appView input:not([type]), #userSearchPanel #userSearch {
      color:#fff5fa!important;-webkit-text-fill-color:#fff5fa!important;caret-color:#ff69ae!important;
    }
    #emailView #springEmail.mirror-active>input#email::placeholder, #appView input::placeholder,#appView textarea::placeholder{
      color:#c5aeba!important;-webkit-text-fill-color:#c5aeba!important
    }
    #appView #messageForm #messageInput {flex:1;min-width:0}
    #appView #userSearchPanel #userSearch {min-width:0;flex:1}
    #appView #messages .bubble{white-space:pre-wrap;overflow-wrap:anywhere}
    @media(prefers-reduced-motion:no-preference){
      #messages>.bubble {animation:mw-arrive .24s ease-out}
      @keyframes mw-arrive{from{transform:translateY(6px);opacity:.6}to{transform:none;opacity:1}}
    }
  `;
  document.head.append(style);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  // Keep native editing and selection intact. Only the new glyph gets a short pink highlight.
  document.addEventListener('input',event=>{
    const el=event.target;
    if(reduce.matches||event.isComposing||!event.data||!el.matches('textarea,input')||
       !['text','search','email','textarea'].includes(el.type)||el.inputMode==='numeric'||
       el.autocomplete==='one-time-code'||el.id==='cryptoRecoveryInput'||el.value.length>4000)return;
    const end=el.selectionStart??el.value.length;
    if(!el.value.slice(0,end).endsWith(event.data)||event.data.length>32)return;
    const rect=el.getBoundingClientRect(),css=getComputedStyle(el);
    const layer=document.createElement('div');
    layer.setAttribute('aria-hidden','true');
    layer.style.cssText='position:fixed;pointer-events:none;z-index:2147483646;overflow:hidden;color:transparent;box-sizing:border-box;white-space:pre;';
    for(const key of ['font','letterSpacing','padding','lineHeight','textAlign','direction','wordSpacing','textTransform'])layer.style[key]=css[key];
    const multi=el.type==='textarea';
    Object.assign(layer.style,{left:rect.left+el.clientLeft+'px',top:rect.top+el.clientTop+'px',width:el.clientWidth+'px',height:el.clientHeight+'px'});
    if(multi){layer.style.whiteSpace='pre-wrap';layer.style.overflowWrap='break-word'}
    else layer.style.lineHeight=(el.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom))+'px';
    layer.append(el.value.slice(0,end-event.data.length));
    const chars=Array.from(event.data);
    for(const char of chars){
      const glyph=document.createElement('span');
      glyph.style.cssText='display:inline-block;color:#ff82bb;text-shadow:0 0 6px #ff419a80';
      glyph.textContent=char;
      layer.append(glyph);
    }
    layer.append(el.value.slice(end));
    (el.closest('dialog')||document.body).append(layer);
    layer.scrollLeft=el.scrollLeft;layer.scrollTop=el.scrollTop;
    const clear=()=>layer.remove();
    el.addEventListener('blur',clear,{once:true});
    setTimeout(()=>{clear();el.removeEventListener('blur',clear)},400);
    Array.from(layer.children).forEach((node,i)=>node.animate([
      {transform:'translateY(5px) scale(.8)',opacity:0},
      {transform:'translateY(-1px)',opacity:1,offset:.36},
      {transform:'none',opacity:0}
    ],{duration:245,delay:Math.min(i,10)*10,fill:'both',easing:'ease-out'}));
  });
}
