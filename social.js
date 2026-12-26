const $=id=>document.getElementById(id);
const paths={
 home:'M3 10 12 2l9 8v11h-6v-8H9v8H3Z', reel:'M8 3h8q5 0 5 5v8q0 5-5 5H8q-5 0-5-5V8q0-5 5-5ZM10 8l6 4-6 4Z',
 send:'M2 5 22 2 14 22l-4-10Z M10 12 22 2',search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM16 16l6 6',
 like:'M12 21 3 12C-2 5 6-1 12 6c6-7 14-1 9 6Z',comment:'M21 12a9 9 0 1 0-5 8l6 1-2-5Z',
 save:'M5 3h14v18l-7-5-7 5Z', repost:'M3 12V9q0-3 3-3h12l-3-3m3 3-3 3m6 3v3q0 3-3 3H6l3 3m-3-3 3-3',
 grid:'M3 3h18v18H3ZM9 3v18m6 0V3M3 9h18m0 6H3',menu:'M3 6h18M3 12h18M3 18h18',plus:'M12 3v18M3 12h18'
};
function el(tag,cls='',text){
 const n=document.createElement(tag); n.className=cls;
 if(text!=null)n.textContent=text;
 return n;
}
function btn(label,fn,icon){
 const b=el('button','mwBtn');b.type='button';b.title=label;b.setAttribute('aria-label',label);
 if(icon)b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[icon]+'"/></svg>';
 else b.textContent=label;
 b.onclick=fn;return b;
}
function sheet(title){
 const d=el('dialog','mwSheet'),h=el('header','',title);
 h.append(btn('×',()=>d.close()));d.append(h);document.body.append(d);
 d.onclose=()=>d.remove();d.showModal();return d;
}
function link(key,id){
 const url=new URL(location.pathname,location.origin);url.searchParams.set(key,id);return url.href;
}
async function share(url){
 try{if(navigator.share)return await navigator.share({url});
 await navigator.clipboard.writeText(url);sheet('Ссылка скопирована')}
 catch(e){if(e.name!=='AbortError')prompt('Ссылка',url)}
}
function crop(file){
 return new Promise(resolve=>{
 const d=sheet('Новая аватарка'),canvas=el('canvas'),img=new Image();
 canvas.width=canvas.height=512;
 const zoom=el('input');zoom.type='range';zoom.min=1;zoom.max=4;zoom.step=.01;zoom.value=1;
 let x=0,y=0,last,result;
 function draw(){
  const k=512/Math.min(img.width,img.height)*zoom.value,w=img.width*k,h=img.height*k;
  x=Math.max(256-w/2,Math.min(w/2-256,x));y=Math.max(256-h/2,Math.min(h/2-256,y));
  canvas.getContext('2d').drawImage(img,256-w/2+x,256-h/2+y,w,h);
 }
 canvas.onpointerdown=e=>{last=e;canvas.setPointerCapture(e.pointerId)};
 canvas.onpointermove=e=>{if(last&&canvas.hasPointerCapture(e.pointerId)){
  x+=(e.clientX-last.clientX)*512/canvas.clientWidth;y+=(e.clientY-last.clientY)*512/canvas.clientWidth;last=e;draw()
 }};
 zoom.oninput=draw;
 img.onload=()=>{draw();d.append(canvas,el('small','','Перемести фото и выбери масштаб'),zoom,btn('Сохранить',()=>{result=canvas.toDataURL('image/jpeg',.88);d.close()}))};
 img.onerror=()=>d.append('Фото не открылось');
 img.src=URL.createObjectURL(file);
 d.addEventListener('close',()=>{URL.revokeObjectURL(img.src);resolve(result)});
 });
}
export function socialUI(db,me,show,profilePage,avatar){
 const app=$('appView'),nav=el('nav','mwNav'),screen=el('section','mwScreen'),list=el('div','mwList');
 screen.hidden=true;screen.append(list);app.append(screen);
 nav.id='mwDock';
 nav.setAttribute('aria-label','Разделы Meanwhile');
 function syncDock(){
   nav.hidden=app.hidden;
   const keyboard=window.visualViewport && window.visualViewport.height < window.innerHeight-120 && document.activeElement?.matches('input,textarea');
   document.documentElement.classList.toggle('mwTyping',Boolean(keyboard));
 }
 syncDock();
 document.body.append(nav);
 new MutationObserver(syncDock).observe(app,{attributes:true,attributeFilter:['hidden']});
 window.visualViewport?.addEventListener('resize',syncDock);
 document.addEventListener('focusin',syncDock);
 document.addEventListener('focusout',()=>requestAnimationFrame(syncDock));
 const bucket=db.storage.from('reels'), columns='*,profiles!author_id(id,first_name,last_name,username,bio,avatar_url)';
 let revision=0,mode='all',muted=true,activeVideo;
 const from=p=>({id:p.id,name:[p.first_name,p.last_name].filter(Boolean).join(' '),handle:'@'+p.username,bio:p.bio,avatarData:p.avatar_url,following:0,followers:0});
 const tabs=['news','reels','chats','profile','me'];
 const labels=['Лента','Reels','Чаты','Поиск','Мой профиль'];
 tabs.forEach((key,i)=>nav.append(btn(labels[i],()=>{
  if(!$('conversationPanel').hidden)$('backToChats').click();
  if(key==='me')profilePage(me,'chats');
  else if(key==='reels')watch();
  else {show(key);if(key==='profile'&&$('userSearchPanel').hidden)$('userSearchTrigger').click()}
 },['home','reel','send','search'][i])));
 function select(key){
  nav.style.setProperty('--pos',Math.max(0,tabs.indexOf(key)));
  [...nav.children].forEach((b,i)=>b.setAttribute('aria-current',String(key===tabs[i])));
  refreshAvatar();
 }
 function refreshAvatar(){
  for(const n of [nav.lastChild,...document.querySelectorAll('.mwOwn')])avatar(n,{avatarData:me.avatarData,avatarLabel:me.displayName?.[0]||'M'});
 }
 function leave(){
  revision++;screen.hidden=true;activeVideo=null;
  list.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()});
  list.replaceChildren();list.onscroll=null;
 }
 function tab(key){leave();select(tabs.includes(key)?key:'me')}
 function menu(){
  const d=sheet('Meanwhile');
  for(const [key,name] of Object.entries({settings:'Настройки',calendar:'Календарь',music:'Музыка',pet:'Питомец'}))
   d.append(btn(name,()=>{d.close();show(key)}));
 }
 function profile(user,card,own){
  select(own?'me':'profile');
  const head=el('header','mwTop'),photo=card.querySelector('.profile-person-avatar'),stats=card.querySelector('.profile-stats');
  head.append(btn('Создать Reel',()=>compose(),'plus'),card.querySelector('.profile-handle-line'),btn('Меню',menu,'menu'));
  const line=el('div','mwInfo'),info=el('div'),count=el('b','','…'),posts=el('p','','публикаций');
  posts.prepend(count);stats.append(posts);info.append(card.querySelector('h2'),stats);
  const pic=btn('Фото профиля',()=>{
   if(own)$('avatarPicker').click();
   else {const d=sheet(user.name),n=el('div','mwLarge');avatar(n,user);d.append(n)}
  });
  pic.classList.add('mwPic');if(own){photo.classList.add('mwOwn');pic.classList.add('addPhoto')}
  pic.replaceChildren(photo);line.append(pic,info);
  const bio=card.querySelector('.profile-bio'),actions=own?el('div','mwActions'):card.querySelector('.profile-actions');
  if(own)actions.append(card.querySelector('.edit-own'),btn('Поделиться',()=>share(link('profile',me.id))));
  const switches=el('div','mwSwitch'),grid=el('div','mwTiles');
  card.replaceChildren(head,line,bio,actions,switches,grid);
  const output=$('profilePosts');output.hidden=false;
  db.from('announcements').select('id',{head:true,count:'exact'}).eq('author_id',user.id).then(r=>count.textContent=r.count??'—');
  for(const [key,title] of [['grid','Публикации'],['reel','Reels'],['repost','Репосты'],...(own?[['save','Сохранённые']]:[])]){
   const b=btn(title,async()=>{
    for(const n of switches.children)n.setAttribute('aria-pressed',String(n===b));
    output.hidden=key!=='grid';grid.hidden=!output.hidden;
    const token=grid.dataset.key=key;
    if(!output.hidden)return;
    grid.replaceChildren('Загрузка…');
    const q=key==='reel'?db.from('reels').select(columns).eq('author_id',user.id):
     db.from('reel_actions').select('reels('+columns+')').eq('user_id',user.id).eq('kind',key);
    const r=await q.order('created_at',{ascending:false}).limit(60);
    if(grid.dataset.key!==token||!card.isConnected)return;
    grid.replaceChildren();
    if(r.error||!r.data.length){grid.append(r.error?'Не удалось загрузить':'Пока пусто');return}
    const rows=r.data.map(v=>v.reels||v);
    for(const [i,row] of rows.entries()){
     const tile=btn(row.caption||'Reel',()=>watch(rows.slice(i)),'reel');
     if(row.poster?.startsWith('data:image/jpeg;base64,')){
      const cover=el('img');cover.src=row.poster;cover.alt='';cover.loading='lazy';tile.prepend(cover);
     }else tile.append(el('span','',row.caption));grid.append(tile);
    }
   },key);switches.append(b);
  }
  switches.firstChild.click();
 }

 function compose(row){
  const d=sheet(row?'Изменить подпись':'Новый Reel'),file=el('input'),caption=el('textarea'),notice=el('small'),preview=el('video');
  file.type='file';file.accept='video/mp4,video/webm,video/quicktime';
  preview.controls=preview.playsInline=true;preview.hidden=true;
  let url;
  file.onchange=()=>{
   URL.revokeObjectURL(url);
   if(file.files[0]){preview.src=url=URL.createObjectURL(file.files[0]);preview.hidden=false}
  };
  d.addEventListener('close',()=>{preview.pause();URL.revokeObjectURL(url)});
  caption.maxLength=1000;caption.value=row?.caption||'';caption.placeholder='Добавь подпись…';
  const save=btn(row?'Сохранить':'Опубликовать',async()=>{
   const value=caption.value.trim(),f=file.files[0];
   if(!row&&(!f||f.size>52428800||!preview.videoWidth||preview.duration>90||!Number.isFinite(preview.duration))){
    notice.textContent='Выбери воспроизводимое видео до 90 секунд и 50 МБ';return;
   }
   save.disabled=true;notice.textContent='Сохраняем…';
   try{
    if(row){
     const result=await db.from('reels').update({caption:value}).eq('id',row.id).select('id').single();
     if(result.error)throw result.error;
     row.caption=value;row.label.textContent=value;
    }else{
     const path=me.id+'/'+crypto.randomUUID()+'.'+({'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'}[f.type]||'mp4');
     const up=await bucket.upload(path,f,{cacheControl:'3600'});
     if(up.error)throw up.error;
     const canvas=el('canvas');canvas.width=144;canvas.height=192;
     const scale=Math.max(144/preview.videoWidth,192/preview.videoHeight);
     const w=preview.videoWidth*scale,h=preview.videoHeight*scale;
     canvas.getContext('2d').drawImage(preview,(144-w)/2,(192-h)/2,w,h);
     const poster=canvas.toDataURL('image/jpeg',.65);
     const r=await db.from('reels').insert({path,caption:value,poster});
     if(r.error){if(r.status>=400&&r.status<500)await bucket.remove([path]);throw r.error}
     mode='all';watch();
    }
    d.close();
   }catch{notice.textContent='Не удалось сохранить. Проверь подключение и формат видео.'}
   finally{save.disabled=false}
  });
  if(!row)d.append(el('small','','MP4, WebM или MOV · до 90 секунд и 50 МБ'),file,preview);
  d.append(caption,notice,save);
  if(row)d.append(btn('Удалить Reel',async e=>{
   if(!confirm('Удалить ролик и все комментарии?'))return;
   e.currentTarget.disabled=true;
   const r=await db.from('reels').delete().eq('id',row.id).select('id').single();
   if(r.error){notice.textContent='Не удалось удалить';e.target.disabled=false;return}
   d.close();watch();
   const removed=await bucket.remove([row.path]);
   if(removed.error)sheet('Ролик снят с публикации, но файл остался в хранилище');
  }));
 }
 async function comments(row,number){
  const d=sheet('Комментарии'),items=el('div','mwComments'),input=el('textarea'),err=el('small');
  input.placeholder='Твой комментарий';input.maxLength=500;
  const send=btn('Отправить',async()=>{
   const body=input.value.trim();if(!body)return;
   send.disabled=true;
   const r=await db.from('reel_actions').insert({kind:'comment',reel_id:row.id,body});
   send.disabled=false;
   if(r.error){err.textContent='Не отправлено';return}
   input.value='';number.textContent=Number(number.textContent)+1;load();
  });
  d.append(items,input,send,err);
  async function load(){
   const r=await db.from('reel_actions').select('body,profiles!user_id(username)').eq('reel_id',row.id).eq('kind','comment').order('created_at',{ascending:false}).limit(100);
   items.replaceChildren();
   if(!r.data?.length)items.append(r.error?'Не удалось загрузить':'Пока нет комментариев');
   for(const v of r.data||[])items.append(el('p','','@'+v.profiles.username+' · '+v.body));
  }
  load();
 }
 function slide(row){
  const box=el('article','mwSlide'),v=el('video'),bar=el('aside'),foot=el('footer'),author=from(row.profiles);
  if(row.poster?.startsWith('data:image/jpeg;base64,'))v.poster=row.poster;
  const state=el('span','mwState','Загрузка…'),progress=el('progress');
  v.loop=v.playsInline=true;v.muted=muted;v.preload='none';
  v.onclick=()=>v.paused?v.play().catch(()=>state.textContent='Ошибка видео'):v.pause();
  v.onpause=()=>state.textContent='▶';v.onplaying=()=>state.textContent='';
  v.onerror=()=>{if(v.hasAttribute('src'))state.textContent='Видео недоступно'};
  v.ontimeupdate=()=>progress.value=v.currentTime/v.duration||0;
  const sound=btn(muted?'Без звука':'Звук',()=>{muted=v.muted=!v.muted;sound.textContent=muted?'Без звука':'Звук';v.play().catch(()=>{})});
  const by=btn(author.handle,()=>profilePage(author,'reels')),pic=el('span','mwMini');avatar(pic,author);by.prepend(pic);
  const line=el('div');line.append(by);
  if(author.id!==me.id){
   const follow=btn('Подписаться',async()=>{
    follow.disabled=true;
    const r=await db.from('follows').insert({follower_id:me.id,following_id:author.id});
    if(!r.error||r.error.code==='23505')follow.textContent='Подписки';
    else {follow.disabled=false;sheet('Не удалось подписаться')}
   });
   line.append(follow);
   box.checkFollow=()=>db.from('follows').select('following_id').eq('follower_id',me.id).eq('following_id',author.id).maybeSingle().then(r=>{if(r.data)follow.remove()});
  }
  if(author.id===me.id)line.append(btn('•••',()=>compose(row)));
  row.label=el('p','',row.caption);foot.append(line,row.label,progress);
  box.append(v,state,bar,foot,sound);
  box.activate=async()=>{
   if(activeVideo&&activeVideo!==v){
    activeVideo.pause();activeVideo.removeAttribute('src');activeVideo.load();
   }
   activeVideo=v;v.muted=muted;sound.textContent=muted?'Без звука':'Звук';
   if(!box.loaded){
    box.loaded=true;box.checkFollow?.();
    const counts=db.rpc('reel_counts',{clip:row.id}).then(r=>r.data||[]);
    for(const [kind,title] of [['like','Нравится'],['comment','Комментарии'],['repost','Репост'],['send','Поделиться'],['save','Сохранить']]){
     const b=btn(title,null,kind),num=el('small');bar.append(b);
     if(kind==='send'){b.onclick=()=>share(link('reel',row.id));continue}
     if(kind!=='save')b.append(num);
     const mine=()=>db.from('reel_actions').delete().eq('reel_id',row.id).eq('kind',kind).eq('user_id',me.id);
     b.disabled=true;
     counts.then(data=>num.textContent=data.find(x=>x.action===kind)?.total||0);
     if(kind==='comment'){b.disabled=false;b.onclick=()=>comments(row,num);continue}
     counts.then(data=>{
      let on=!!data.find(x=>x.action===kind)?.mine;b.disabled=false;b.setAttribute('aria-pressed',String(on));
      b.onclick=async()=>{
       b.disabled=true;
       const r=await (on?mine():db.from('reel_actions').insert({kind,reel_id:row.id}));
       b.disabled=false;
       if(r.error)return sheet('Не удалось сохранить действие');
       on=!on;b.setAttribute('aria-pressed',String(on));num.textContent=Math.max(0,Number(num.textContent)+(on?1:-1));
      };
     });
    }
   }
   if(!v.src||v.error||Date.now()>box.expires){
    const r=await bucket.createSignedUrl(row.path,3600);
    if(activeVideo!==v)return;
    if(r.error){state.textContent='Не удалось загрузить';return}
    v.src=r.data.signedUrl;box.expires=Date.now()+3500000;
   }
   if(activeVideo===v)v.play().catch(()=>state.textContent='▶');
  };
  return box;
 }
 async function watch(rows){
  show('reels');screen.hidden=false;
  const version=revision;
  screen.querySelector('header')?.remove();
  const h=el('header');
  h.append(btn('Создать Reel',()=>compose(),'plus'));
  for(const [key,title] of [['all','Reels'],['friends','Друзья']]){
   const b=btn(title,()=>{mode=key;watch()});b.setAttribute('aria-pressed',String(mode===key));h.append(b);
  }
  screen.append(h);
  const empty=el('div','mwEmpty','Загрузка…');list.append(empty);
  let page=0,loading=false,done=false,previous;
  async function more(){
   if(done||loading)return;
   loading=true;
   let q=db.from('reels').select(columns).order('created_at',{ascending:false}).order('id').range(page*12,page*12+11);
   if(!rows&&mode==='friends'){
    const f=await db.from('follows').select('following_id').eq('follower_id',me.id);
    if(!f.data?.length){empty.textContent=f.error?'Ошибка подключения':'Здесь появятся ролики твоих подписок';return}
    q=q.in('author_id',f.data.map(a=>a.following_id));
   }
   const r=rows?{data:rows}:await q;
   if(version!==revision)return;
   if(r.error){empty.textContent='Ошибка загрузки. Нажми Reels ещё раз';loading=false;return}
   if(!page&&!r.data.length){empty.replaceChildren(el('strong','','Пока нет роликов'),btn('Опубликовать Reel',()=>compose()));return}
   empty.remove();page++;done=!!rows||r.data.length<12;
   r.data.forEach(row=>list.append(slide(row)));loading=false;
   if(page===1){list.scrollTop=0;list.onscroll=focus;focus()}
  }
  function focus(){
   const index=Math.round(list.scrollTop/list.clientHeight),box=list.children[index];
   if(!box||box===previous)return;
   previous=box;box.activate();
   if(index>=list.children.length-3)more();
  }
  await more();
 }
 async function route(){
  const q=new URLSearchParams(location.search);
  const id=q.get('reel')||q.get('profile');
  if(!/^[a-f0-9-]{36}$/i.test(id))return;
  const reel=q.has('reel');
  const r=await db.from(reel?'reels':'profiles').select(reel?columns:'id,first_name,last_name,username,bio,avatar_url').eq('id',id).single();
  if(!r.data)return sheet('Ссылка недоступна');
  if(reel)watch([r.data]);else profilePage(from(r.data),'chats');
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)activeVideo?.pause()});
 return {tab,leave,profile,crop,refreshAvatar,route};
}
