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