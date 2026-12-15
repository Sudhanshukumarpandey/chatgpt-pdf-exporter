'use strict';

// Return freshly created nodes only. Nothing from the parsed document is adopted.
const sanitize = (() => {
  const allowed = new Set(('p div span br hr h1 h2 h3 h4 h5 h6 ul ol li blockquote ' +
    'strong b em i s del u sub sup kbd mark pre code a table thead tbody tfoot ' +
    'tr th td caption dl dt dd small').split(' '));
  const drop = new Set(('script style template iframe frame object embed form input select ' +
    'textarea button img picture audio video source canvas svg math noscript link meta base').split(' '));

  function safeURL(value) {
    if (!value || !/^https?:\/\//i.test(value.trim()) || /[\u0000-\u001f\\]/.test(value)) return null;
    try {
      const url = new URL(value);
      if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
      return url.href;
    } catch { return null; }
  }

  return function sanitize(html, visuals = new Map()) {
    const parsed = new DOMParser().parseFromString(String(html), 'text/html');
    const output = document.createDocumentFragment();
    // Walk iteratively so deeply nested formatting cannot exhaust the JS stack.
    const pending = [[parsed.body, output, 0]];
    while (pending.length) {
      const [node, parent, depth] = pending.pop();
      if (node.nodeType === Node.TEXT_NODE) {
        parent.append(document.createTextNode(node.data));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE ||
          node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || drop.has(node.localName)) continue;
      const tag = node.localName;
      if (tag === 'chat-visual') {
        // The page cannot create an image URL. Only a known ID from this
        // message can be resolved, and only the export code can decode it.
        const visual=visuals.get(node.textContent);
        if (visual) {
          const figure=document.createElement('figure');
          figure.visual=visual;
          figure.textContent=visual.alt || (visual.diagram ? 'Diagram' : 'Image');
          parent.append(figure);
        }
        continue;
      }
      const href = tag === 'a' && safeURL(node.getAttribute('href'));
      let target = parent;
      if (depth < 80 && allowed.has(tag) && (tag !== 'a' || href)) {
        target = document.createElement(tag);
        if (href) {
          target.href = href;
          target.rel = 'noopener noreferrer';
          target.target = '_blank';
        }
        parent.append(target);
      }
      for (let child = node.lastChild; child; child = child.previousSibling) {
        pending.push([child, target, depth + 1]);
      }
    }
    return output;
  };
})();
