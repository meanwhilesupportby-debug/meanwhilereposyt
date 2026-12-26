export function createFeed({ db, me, authorPage, avatar, badges, admin, staff, t }) {
  const el = id => document.getElementById(id);
  const form = el('newsComposeForm');
  const period = el('newsAgeFilter');
  const groups = document.querySelectorAll('[data-feed]');
  let stream = 'all';
  let editingPostId = null;
  const cancel=node('button','post-manage-button',t('Отмена'));
  cancel.type='button';
  cancel.hidden=true;
  cancel.onclick=()=>{
    editingPostId=null;
    cancel.hidden=true;
    form.reset();
    el('publishNewsButton').textContent=t('Опубликовать');
    controls();
  };
  el('publishNewsButton').before(cancel);
  const revisions = new WeakMap();
  const reactions = [
    ['like','Нравится','M7 10v11H3V10zm0 0 5-7c2 0 3 2 2 5l-.5 2H20q2 0 1 4l-2 6q-.5 1-2 1H7'],
    ['dislike','Не нравится','M7 14V3H3v11zm0 0 5 7c2 0 3-2 2-5l-.5-2H20q2 0 1-4l-2-6q-.5-1-2-1H7'],
    ['heart','Сердце','M12 21 3.8 13C-2 6 6 0 12 6.5 18 0 26 6 20.2 13Z']
  ];
  function node(tag, name, content) {
    const element = document.createElement(tag);
    element.className = name;
    if (content !== undefined) element.textContent = content;
    return element;
  }
  function controls() {
    groups.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.feed === stream)));
    const team = stream === 'team';
    form.hidden = stream === 'following' || (team && !staff(me.id));
    el('newsReaderNote').hidden = !team || !form.hidden;
    el('postTarget').textContent = t(team ? 'От команды' : 'В общую ленту');
  }
  function postCard(post, inProfile) {
    const card = node('article','post');
    const author = node('button','post-author');
    author.type = 'button';
    const name = [post.first_name,post.last_name].filter(Boolean).join(' ');
    const user = {id:post.author_id, name, handle:'@'+post.username, avatarLabel:name[0], avatarData:post.avatar_url, bio:post.bio, followers:0, following:0};
    const image = node('span','post-avatar');
    avatar(image,user);
    const copy = node('span','post-author-copy');
    const title = node('strong','post-name',name);
    badges(title,user.id);
    copy.append(title,node('span','post-handle',user.handle));
    const time = node('time','post-time',new Date(post.created_at).toLocaleString(document.documentElement.lang, {day:'numeric', month:'short',hour:'2-digit',minute:'2-digit'}));
    time.dateTime = post.created_at;
    author.append(image,copy,time);
    author.onclick = () => authorPage(user,'news');
    if (inProfile) author.disabled = true;
    card.append(author);
    if (post.author_id === me.id || admin()) {
      const manage = node('div','post-manage');
      const edit = node('button','post-manage-button',t('Редактировать'));
      const remove = node('button','post-manage-button danger',t('Удалить'));
      edit.type = remove.type = 'button';
      edit.onclick = () => {
        if (inProfile) { document.querySelector('[data-tab="news"]')?.click(); }
        stream = post.audience === 'team' ? 'team' : 'all'; void load();
        controls();
        editingPostId = post.id; cancel.hidden=false;
        el('newsTitle').value = post.title === post.body.slice(0,100) ? '' : post.title;
        el('newsBody').value = post.body;
        el('publishNewsButton').textContent = t('Сохранить изменения');
        form.hidden = false;
        form.scrollIntoView({behavior:'smooth',block:'center'});
        el('newsBody').focus();
      };
      remove.onclick = async () => {
        if (!window.confirm(t('Удалить эту публикацию?'))) return;
        remove.disabled = true;
        const {error} = await db.from('announcements').delete().eq('id',post.id).select('id').single();
        if (error) { remove.disabled = false; errorBox.textContent = t('Не удалось удалить публикацию.'); return; }
        if(editingPostId===post.id) cancel.click();
        await load(inProfile ? post.author_id : null);
      };
      manage.append(edit,remove);
      card.append(manage);
    }
    if (post.audience === 'team') card.append(node('span','team-label',t('От команды')));
    if (post.title !== post.body.slice(0,100)) card.append(node('h3','post-title',post.title));
    card.append(node('p','post-copy',post.body));
    const bar = node('div','post-bar');
    const errorBox = node('small','post-error');
    errorBox.setAttribute('role','status');
    for (const [type,label,path] of reactions) {
      const button = node('button','post-action');
      button.type = 'button';
      button.dataset.key = type;
      button.setAttribute('aria-label',t(label));
      button.setAttribute('aria-pressed',String(post.mine === type));
      // The SVG paths come from the static icon list above.
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
      button.append(node('span','',post[type+'s']));
      button.onclick = async () => {
        for (const item of bar.children) item.disabled = true;
        errorBox.textContent = '';
        const next = post.mine === type ? null : type;
        const table = db.from('announcement_reactions');
        const {error} = next
          ? await table.upsert({announcement_id:post.id,user_id:me.id,reaction:next},{onConflict:'announcement_id,user_id'})
          : await table.delete().eq('announcement_id',post.id).eq('user_id',me.id);
        for (const item of bar.children) item.disabled = false;
        if (error) { errorBox.textContent = t('Не удалось сохранить реакцию.'); return; }
        if (post.mine) post[post.mine+'s']--;
        if (next) post[next+'s']++;
        post.mine = next;
        for (const item of bar.children) {
          item.setAttribute('aria-pressed',String(next === item.dataset.key));
          item.lastElementChild.textContent = post[item.dataset.key+'s'];
        }
      };
      bar.append(button);
    }
    card.append(bar,errorBox);
    return card;
  }
  async function load(author = null, cursor = null) {
    const list = el(author ? 'profilePosts' : 'newsList');
    const revision = Symbol();
    revisions.set(list,revision);
    const days = author ? 0 : ({day:1,week:7,month:30})[period.value];
    const pending = node('p','stream-info', t('Загрузка…'));
    if (!cursor) list.replaceChildren();
    list.append(pending);
    const {data,error} = await db.rpc('mw_timeline', {
      stream:author ? 'all' : stream, author,
      since_at:days ? new Date(Date.now()-days*86400000).toISOString() : null,
      before_at:cursor?.created_at || null, before_id:cursor?.id || null
    });
    if (revisions.get(list) !== revision) return;
    if (error) {
      pending.textContent = t('Не удалось загрузить новости. Проверь подключение.');
      return;
    }
    if (!data.length && !cursor) {
      pending.textContent = t(!author && stream === 'following' ? 'Здесь появятся посты тех, на кого ты подпишешься.' : 'Публикаций пока нет.');
      return;
    }
    pending.remove();
    for (const post of data) list.append(postCard(post, Boolean(author)));
    if (data.length === 25) {
      const more = node('button','auth-switch',t('Показать ещё'));
      more.onclick = () => { more.remove(); void load(author,data.at(-1)); };
      list.append(more);
    }
  }
  groups.forEach(button => button.onclick = () => {
    if(editingPostId)cancel.click();
    el('publishNewsButton').textContent = t('Опубликовать');
    stream = button.dataset.feed;
    el('newsNotice').textContent = '';
    controls();
    void load();
  });
  period.onchange = () => load();
  el('refreshNewsButton').onclick = () => load();
  form.onsubmit = async event => {
    event.preventDefault();
    const team = stream === 'team';
    const body = el('newsBody').value.trim();
    const publish = el('publishNewsButton');
    if (!body || (!editingPostId && team && !staff(me.id)) || publish.disabled) return;
    publish.disabled = true;
    const values = { title:el('newsTitle').value.trim() || body.slice(0,100).replace(/[\uD800-\uDBFF]$/, ''), body, audience:team ? 'team' : 'community' };
    const result = editingPostId
      ? await db.from('announcements').update({title:values.title,body}).eq('id',editingPostId).select('id').single()
      : await db.from('announcements').insert({author_id:me.id,...values});
    const {error} = result;
    publish.disabled = false;
    el('newsNotice').textContent = error ? t('Не удалось опубликовать. Попробуй ещё раз.') : t('Новость опубликована.');
    if (error) return;
    if(editingPostId)cancel.click();
    el('publishNewsButton').textContent = t('Опубликовать');
    form.reset();
    await load();
  };
  return { load, controls };
}
