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
  panel.innerHTML = `<div class="call-stage"><header class="call-head">
    <button class="call-close" id="callClose" type="button" aria-label="Свернуть звонок">⌄</button>
    <div class="call-person"><div class="call-avatar" id="callAvatar" aria-hidden="true"><span id="callAvatarInitial">☎</span></div>
    <b id="callTitle"></b><small role="status" id="callStatus"></small></div>
    <span class="call-encryption" aria-label="Защищённое соединение">♢</span></header>
    <div class="call-videos"><video autoplay playsinline id="callRemoteVideo"></video>
    <video autoplay playsinline muted id="callLocalVideo"></video><div class="call-audio-art" id="callAudioArt"><span class="call-audio-wave">◖)))</span></div></div>
    <p class="call-network" id="callNetwork">Защищённое соединение</p>
    <div class="call-controls">
      <button id="callAccept" class="call-control accept"><span aria-hidden="true">☎</span><small>Ответить</small></button>
      <button id="callPlay" class="call-control" hidden><span aria-hidden="true">◖</span><small>Включить звук</small></button>
      <button id="callMute" class="call-control"><span aria-hidden="true">♩</span><small>Микрофон</small></button>
      <button id="callCamera" class="call-control"><span aria-hidden="true">▣</span><small>Камера</small></button>
      <button id="callHangup" class="call-control decline"><span aria-hidden="true">☎</span><small>Завершить</small></button>
    </div></div>`;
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
    $('callMute').querySelector('small').textContent='Микрофон';
    $('callMute').setAttribute('aria-label','Выключить микрофон');
    $('callCamera').querySelector('small').textContent='Камера';
    $('callCamera').setAttribute('aria-label','Выключить камеру');
    end.querySelector('small').textContent=ringing?'Отклонить':'Завершить';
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
    end.querySelector('small').textContent='Закрыть';
    status(msg);
    setTimeout(()=>{if(!active)panel.close()},4500);
  }
  function open(peer,video,row) {
    const c=active={me:uid,peer,video,id:row?.call_id||crypto.randomUUID(),incoming:row,waiting:!!row,ice:[],out:[]};
    const profile=person(peer)||{};
    $('callTitle').textContent=profile.name|| (row?'Входящий звонок':$('activeChatName').textContent);
    $('callAvatarInitial').textContent=(profile.name||'').trim()[0]||'☎';
    $('callAvatar').querySelector('img')?.remove();
    if(profile.avatarData){const image=document.createElement('img');image.src=profile.avatarData;image.alt='';$('callAvatar').append(image)}
    $('callNetwork').textContent='Защищённое соединение';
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
      const pc=c.pc=new RTCPeerConnection({
        iceServers:[
          {urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']},
          {urls:'turn:openrelay.metered.ca:80',username:'openrelayproject',credential:'openrelayproject'},
          {urls:'turn:openrelay.metered.ca:443?transport=tcp',username:'openrelayproject',credential:'openrelayproject'},
          {urls:'turns:openrelay.metered.ca:443?transport=tcp',username:'openrelayproject',credential:'openrelayproject'}
        ],bundlePolicy:'max-bundle',rtcpMuxPolicy:'require'
      });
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
        if(pc.connectionState==='connected'){clearTimeout(c.timer);status('На связи');$('callNetwork').textContent='Соединение установлено'}
        if(pc.connectionState==='failed')stop(c,'Не удалось найти маршрут. Попробуй другую сеть или отключи VPN.');
        if(pc.connectionState==='disconnected'){status('Восстанавливаем связь…');$('callNetwork').textContent='Переподключаемся…';timeout(c,20000,'Связь потеряна')}
      };
      pc.oniceconnectionstatechange=()=>{
        if(active!==c)return;
        if(pc.iceConnectionState==='checking')$('callNetwork').textContent='Ищем безопасный маршрут…';
        if(pc.iceConnectionState==='connected'||pc.iceConnectionState==='completed')$('callNetwork').textContent='Защищённое соединение';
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
      if(track){track.enabled=!track.enabled;$(button).querySelector('small').textContent=track.enabled?(kind==='audio'?'Микрофон':'Камера'):'Включить';$(button).setAttribute('aria-label',(track.enabled?'Выключить ':'Включить ')+label)}
    };
  }
  end.onclick=()=>active?stop(active):panel.close();
  $('callClose').onclick=()=>panel.close();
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
    #callDialog{position:fixed;inset:0;margin:auto;width:min(440px,calc(100vw - 24px));max-width:none;max-height:min(850px,calc(100dvh - 24px));padding:0;overflow:hidden;border:1px solid rgba(255,255,255,.1);border-radius:34px;color:#fff;background:radial-gradient(ellipse at 50% 34%,#292a3c 0,#151724 48%,#0b0d16 100%);box-shadow:0 28px 90px rgba(0,0,0,.62)}
    #callDialog::backdrop{background:rgba(2,3,9,.78);backdrop-filter:blur(16px)}
    #callDialog .call-stage{min-height:min(690px,calc(100dvh - 24px));height:100%;display:flex;flex-direction:column;align-items:center;padding:calc(18px + env(safe-area-inset-top)) 22px calc(22px + env(safe-area-inset-bottom));box-sizing:border-box}
    #callDialog .call-head{width:100%;display:grid;grid-template-columns:42px 1fr 42px;align-items:center;gap:12px;overflow-wrap:anywhere}
    #callDialog .call-close,#callDialog .call-encryption{width:42px;height:42px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.1);border-radius:50%;background:rgba(255,255,255,.07);color:#e9e9f1;font-size:23px}
    #callDialog .call-encryption{font-size:22px;color:#9be2bd}
    #callDialog .call-person{display:grid;justify-items:center;gap:7px;min-width:0;text-align:center}
    #callDialog .call-avatar{position:relative;width:78px;height:78px;display:grid;place-items:center;overflow:hidden;border:2px solid rgba(255,255,255,.18);border-radius:50%;background:linear-gradient(145deg,#fa72b5,#aa57c4);font-size:32px;font-weight:700;box-shadow:0 8px 34px rgba(255,66,156,.22)}
    #callDialog .call-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    #callDialog #callTitle{max-width:100%;font-size:22px;line-height:1.2}
    #callDialog #callStatus{max-width:100%;color:#b4b7c8;font-size:14px;text-align:center}
    #callDialog .call-videos{position:relative;flex:1;width:100%;min-height:180px;display:grid;place-items:center;margin:26px 0 8px;border-radius:26px;overflow:hidden;background:radial-gradient(circle at center,rgba(255,255,255,.08),rgba(8,10,18,.2) 65%)}
    #callDialog #callRemoteVideo{width:100%;height:100%;max-height:420px;object-fit:cover;border-radius:26px;background:#0b0c13}
    #callDialog #callLocalVideo{position:absolute;right:12px;bottom:12px;width:86px;height:124px;object-fit:cover;border:1px solid rgba(255,255,255,.25);border-radius:20px;background:#252735}
    #callDialog .call-audio-art{position:absolute;width:136px;height:136px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.1);border-radius:50%;background:radial-gradient(circle,#34354a,#202235 72%);color:#ff75b6;box-shadow:0 0 0 16px rgba(255,255,255,.025),0 0 0 34px rgba(255,255,255,.018);font-size:31px}
    #callDialog .call-audio-wave{animation:mw-call-wave 1.8s ease-in-out infinite alternate}
    #callDialog .call-network{margin:0 0 18px;color:#a6a8b7;font-size:12px}
    #callDialog .call-controls{width:100%;display:flex;justify-content:center;align-items:flex-end;gap:clamp(10px,4vw,25px);padding-top:8px}
    #callDialog .call-control{min-width:62px;display:grid;justify-items:center;gap:8px;padding:0;border:0;background:transparent;color:#fff;cursor:pointer}
    #callDialog .call-control>span{width:58px;height:58px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.12);border-radius:50%;background:#343647;color:#fff;font-size:25px}
    #callDialog .call-control small{color:#d5d6df;font-size:11px;white-space:nowrap}
    #callDialog .call-control.accept>span{background:#35c979;border-color:#35c979}
    #callDialog .call-control.decline>span{background:#ec4667;border-color:#ec4667;transform:rotate(135deg)}
    #callDialog .call-control:active>span{transform:scale(.92)}
    #callDialog .call-control.decline:active>span{transform:rotate(135deg) scale(.92)}
    @keyframes mw-call-wave{from{transform:scale(.95);opacity:.72}to{transform:scale(1.05);opacity:1}}
    @media(max-width:500px){#callDialog{inset:0;width:100vw;height:100dvh;max-height:100dvh;border:0;border-radius:0}#callDialog .call-stage{min-height:100dvh;padding-top:calc(18px + env(safe-area-inset-top));padding-bottom:calc(24px + env(safe-area-inset-bottom))}#callDialog .call-videos{margin-top:16px;margin-bottom:4px}#callDialog .call-controls{padding-bottom:8px}}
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
