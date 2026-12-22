(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const excluded = '.message-meta, .message-time, .message-checks, .developer-mark, .sponsor-mark, svg, img, button';
  function animateTextNode(node) {
    if (!node.nodeValue || !node.nodeValue.trim() || node.parentElement?.closest(excluded)) return;
    const text = node.nodeValue;
    const wrap = document.createElement('span');
    wrap.className = 'letter-flow';
    const fragment = document.createDocumentFragment();
    [...text].forEach((char, i) => {
      const span = document.createElement('span');
      span.className = 'letter';
      span.textContent = char;
      span.style.setProperty('--letter-delay', reduceMotion ? '0ms' : `${Math.min(i, 16) * 18}ms`);
      fragment.append(span);
    });
    wrap.append(fragment);
    node.replaceWith(wrap);
  }
  function animateContent(root) {
    if (!(root instanceof Element) || root.dataset.letterAnimated) return;
    root.dataset.letterAnimated = 'true';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(animateTextNode);
  }
  const targets = ['.bubble', '.chat-item .chat-copy', '.profile-directory-item .directory-copy'];
  document.querySelectorAll(targets.join(',')).forEach(animateContent);
  const observer = new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (!(node instanceof Element)) return;
      if (targets.some(selector => node.matches(selector))) animateContent(node);
      node.querySelectorAll?.(targets.join(',')).forEach(animateContent);
    }));
  });
  observer.observe(document.body, { childList: true, subtree: true });
  function attachInput(input) {
    if (input.dataset.letterMirror || input.closest('.spring-input')) return;
    input.dataset.letterMirror = 'true';
    const wrap = document.createElement('span');
    wrap.className = 'letter-input-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input);
    input.classList.add('letter-live-input');
    const mirror = document.createElement('span');
    mirror.className = 'letter-input-mirror';
    mirror.setAttribute('aria-hidden', 'true');
    wrap.insertBefore(mirror, input);
    let previous = '';
    function sync(animate = true) {
      const value = input.value;
      const style = getComputedStyle(input);
      mirror.style.padding = style.padding;
      mirror.style.font = style.font;
      mirror.style.letterSpacing = style.letterSpacing;
      mirror.style.textAlign = style.textAlign;
      mirror.style.textTransform = style.textTransform;
      mirror.style.lineHeight = style.lineHeight;
      mirror.replaceChildren();
      if (!value) {
        const placeholder = document.createElement('span');
        placeholder.textContent = input.placeholder || '';
        placeholder.style.color = '#b19aaa';
        mirror.append(placeholder);
      } else {
        [...value].forEach((char, i) => {
          const span = document.createElement('span');
          span.className = 'letter';
          span.textContent = char;
          span.style.animation = !animate || reduceMotion ? 'none' : '';
          const prefix = previous.slice(0, i + 1);
          const existing = value.startsWith(previous) && i < previous.length;
          if (existing) span.style.animation = 'none';
          span.style.setProperty('--letter-delay', existing ? '0ms' : `${Math.min(i, 10) * 12}ms`);
          mirror.append(span);
        });
      }
      previous = value;
    }
    input.addEventListener('input', () => sync(true));
    input.addEventListener('focus', () => sync(false));
    sync(false);
  }
  document.querySelectorAll('#chatQuery,#userSearch,#messageInput,input[type="search"]').forEach(attachInput);
  const inputObserver = new MutationObserver(() => document.querySelectorAll('#chatQuery,#userSearch,#messageInput,input[type="search"]').forEach(attachInput));
  inputObserver.observe(document.body, { childList: true, subtree: true });
})();