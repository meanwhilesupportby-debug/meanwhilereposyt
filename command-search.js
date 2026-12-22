(() => {
  const trigger = document.getElementById('userSearchTrigger');
  const panel = document.getElementById('userSearchPanel');
  const input = document.getElementById('userSearch');
  if (!trigger || !panel || !input) return;

  const open = () => {
    panel.hidden = false;
    trigger.hidden = true;
    trigger.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => input.focus());
  };
  const close = () => {
    panel.hidden = true;
    trigger.hidden = false;
    trigger.setAttribute('aria-expanded', 'false');
  };

  trigger.addEventListener('click', open);
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    } else if (event.key === 'Escape' && !panel.hidden) {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
      trigger.focus();
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (!panel.hidden && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
})();

// Browser viewport only. Capacitor manages native window insets.
if (!window.Capacitor?.isNativePlatform?.()) {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  const chat = document.getElementById('conversationPanel');
  const app = document.getElementById('appView');
  const messages = document.getElementById('messages');
  let pending = 0;
  function fitConversation() {
    pending = 0;
    const open = !app.hidden && !chat.hidden;
    const atEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
    const entering = !root.classList.contains('web-chat');
    root.classList.toggle('web-chat', open);
    if (!open || (viewport && viewport.scale !== 1)) return;
    root.style.setProperty('--chat-height', (viewport?.height || innerHeight) + 'px');
    root.style.setProperty('--chat-top', (viewport?.offsetTop || 0) + 'px');
    if (entering || atEnd) messages.scrollTop = messages.scrollHeight;
  }
  function scheduleFit() {
    if (!pending) pending = requestAnimationFrame(fitConversation);
  }
  root.classList.add('web-client');
  const visibility = new MutationObserver(fitConversation);
  for (const node of [app, chat]) visibility.observe(node, {attributes:true, attributeFilter:['hidden']});
  viewport?.addEventListener('resize', scheduleFit);
  viewport?.addEventListener('scroll', scheduleFit);
  window.addEventListener('resize', scheduleFit);
  window.addEventListener('pageshow', scheduleFit);
  fitConversation();
}

if (window.Capacitor?.isNativePlatform?.()) {
  for (const src of ['calls.bundle.js','letter-motion.js']) {
    const script=document.createElement('script');
    script.async=false;
    script.src=src;
    document.head.append(script);
  }
}
