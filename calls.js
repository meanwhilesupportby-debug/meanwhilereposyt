import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
const db=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storage:localStorage}});
const $=s=>document.querySelector(s);
let userId=null,feed=null,pc=null,stream=null,remoteStream=null,peerId=null,callId=null,mode='audio',incoming=null,busy=false,queued=[];
const panel=document.createElement('dialog');panel.className='call-dialog';panel.id='callDialog';panel.innerHTML='<div class="call-stage"><div class="call-head"><span class="call-pulse"></span><div><b id="callTitle">Звонок</b><small id="callStatus">Подключение…</small></div></div><div class="call-videos"><video id="callRemoteVideo" autoplay playsinline></video><video id="callLocalVideo" autoplay muted playsinline></video><div class="call-audio-art" id="callAudioArt">☎</div></div><p id="callHint"></p><div class="call-controls"><button id="callAccept" hidden>Ответить</button><button id="callDecline" class="decline" hidden>Отклонить</button><button id="callMute" hidden>Микрофон</button><button id="callCamera" hidden>Камера</button><button id="callHangup" class="decline" hidden>Завершить</button></div></div>';
document.body.append(panel);
function status(s){$('#callStatus').textContent=s}
function closePanel(){try{panel.close()}catch{}}
async function signal(to,id,kind,payload={}){const {error}=await db.from('call_signals').insert({call_id:id,sender_id:userId,recipient_id:to,kind,payload});if(error)throw error}
function mediaConstraints(video){return {audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:video?{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24,max:30}}:false}}
async function getMedia(video){try{return await navigator.mediaDevices.getUserMedia(mediaConstraints(video))}catch(e){if(video&&e.name!=='NotAllowedError'&&e.name!=='NotFoundError')return navigator.mediaDevices.getUserMedia(mediaConstraints(false));throw e}}
async function createPeer(){
 pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.cloudflare.com:3478'}]});remoteStream=new MediaStream();$('#callRemoteVideo').srcObject=remoteStream;
 pc.ontrack=e=>{e.streams[0]?.getTracks().forEach(t=>{if(!remoteStream.getTracks().some(x=>x.id===t.id))remoteStream.addTrack(t)});$('#callRemoteVideo').play().catch(()=>{})};
 pc.onicecandidate=e=>{if(e.candidate&&peerId&&callId)signal(peerId,callId,'ice',{candidate:e.candidate.toJSON()}).catch(()=>{})};
 pc.onconnectionstatechange=()=>{if(!pc)return;status(({connected:'На связи',connecting:'Соединяем…',disconnected:'Связь прервалась',failed:'Не удалось соединиться'})[pc.connectionState]||'Подключение…');if(pc.connectionState==='failed'||pc.connectionState==='closed')finish(false)};
 stream=await getMedia(mode==='video');stream.getTracks().forEach(t=>pc.addTrack(t,stream));$('#callLocalVideo').srcObject=stream;$('#callLocalVideo').hidden=mode!=='video';$('#callRemoteVideo').hidden=mode!=='video';$('#callAudioArt').hidden=mode==='video';
}
async function drain(){if(!pc?.remoteDescription)return;for(const c of queued.splice(0))try{await pc.addIceCandidate(c)}catch{}}
function showCall(title,st){$('#callTitle').textContent=title||'Вызов';status(st);panel.showModal()}
async function start(video){
 if(busy)return;peerId=window.meanwhileCallTarget;if(!peerId||!userId||peerId===userId){alert('Открой личный чат, чтобы позвонить.');return}
 busy=true;mode=video?'video':'audio';callId=crypto.randomUUID();$('#callAccept').hidden=true;$('#callDecline').hidden=true;$('#callMute').hidden=false;$('#callCamera').hidden=!video;$('#callHangup').hidden=false;showCall($('#activeChatName')?.textContent,'Вызываем…');
 try{await createPeer();const offer=await pc.createOffer();await pc.setLocalDescription(offer);await signal(peerId,callId,'offer',{mode,sdp:pc.localDescription});setTimeout(()=>{if(busy&&pc?.connectionState!=='connected'){signal(peerId,callId,'hangup').catch(()=>{});finish(false,'Нет ответа')}} ,35000)}catch(e){finish(false,e.message||'Не удалось начать звонок')}
}
async function accept(){
 if(!incoming)return;const row=incoming;incoming=null;callId=row.call_id;peerId=row.sender_id;mode=row.payload?.mode==='video'?'video':'audio';busy=true;
 $('#callAccept').hidden=true;$('#callDecline').hidden=true;$('#callMute').hidden=false;$('#callCamera').hidden=mode!=='video';$('#callHangup').hidden=false;status('Подключаем звонок…');
 try{await createPeer();await pc.setRemoteDescription(row.payload.sdp);await drain();const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await signal(peerId,callId,'answer',{sdp:pc.localDescription});status('На связи')}catch(e){finish(true,e.message||'Не удалось ответить')}
}
async function handle(row){
 if(!userId||!row)return;
 if(row.kind==='offer'&&!busy){incoming=row;mode=row.payload?.mode==='video'?'video':'audio';$('#callTitle').textContent=row.payload?.caller_name||'Входящий звонок';$('#callHint').textContent=mode==='video'?'Видеозвонок':'Аудиозвонок';status('Входящий вызов');$('#callAccept').hidden=false;$('#callDecline').hidden=false;$('#callMute').hidden=true;$('#callCamera').hidden=true;$('#callHangup').hidden=true;showCall($('#callTitle').textContent,'Входящий вызов');return}
 if(!busy||row.call_id!==callId||row.sender_id!==peerId)return;
 if(row.kind==='answer'&&pc&&!pc.remoteDescription){await pc.setRemoteDescription(row.payload.sdp);await drain();status('Соединяем…')}
 else if(row.kind==='ice'&&row.payload?.candidate){const c=new RTCIceCandidate(row.payload.candidate);if(pc?.remoteDescription)await pc.addIceCandidate(c).catch(()=>{});else queued.push(c)}
 else if(row.kind==='hangup'||row.kind==='reject')finish(false,row.kind==='reject'?'Вызов отклонён':'Звонок завершён')
}
async function finish(notify=true,message='Звонок завершён'){
 if(notify&&peerId&&callId)await signal(peerId,callId,'hangup').catch(()=>{});
 busy=false;incoming=null;queued=[];pc?.close();pc=null;stream?.getTracks().forEach(t=>t.stop());stream=null;remoteStream=null;$('#callLocalVideo').srcObject=null;$('#callRemoteVideo').srcObject=null;closePanel();if(message&&$('#recordingHint')){const el=$('#recordingHint');el.textContent=message;el.hidden=false}
}
function subscribe(id){
 if(feed)db.removeChannel(feed);userId=id;if(!id){feed=null;return}
 feed=db.channel('call-signals-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'call_signals',filter:'recipient_id=eq.'+id},({new:row})=>{handle(row).catch(()=>{})}).subscribe()
}
db.auth.getUser().then(({data})=>subscribe(data.user?.id||null));db.auth.onAuthStateChange((_event,session)=>subscribe(session?.user?.id||null));
$('#callAccept').onclick=()=>accept();$('#callDecline').onclick=()=>{if(incoming)signal(incoming.sender_id,incoming.call_id,'reject').catch(()=>{});incoming=null;closePanel()};
$('#callHangup').onclick=()=>finish(true);$('#callMute').onclick=()=>{const t=stream?.getAudioTracks()[0];if(t){t.enabled=!t.enabled;$('#callMute').textContent=t.enabled?'Выключить микрофон':'Включить микрофон'}};
$('#callCamera').onclick=()=>{const t=stream?.getVideoTracks()[0];if(t){t.enabled=!t.enabled;$('#callCamera').textContent=t.enabled?'Выключить камеру':'Включить камеру'}};
document.addEventListener('click',e=>{if(e.target.closest('#startAudioCall'))start(false);if(e.target.closest('#startVideoCall'))start(true)});
window.addEventListener('pagehide',()=>{if(busy)finish(true)});
