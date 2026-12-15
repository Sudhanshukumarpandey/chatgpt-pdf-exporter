(() => {
  'use strict';

  const SELECTORS = {
    main: 'main, [role="main"]',
    author: '[data-message-author-role="user"], [data-message-author-role="assistant"]',
    turn: '[data-testid^="conversation-turn-"], [data-turn="user"], [data-turn="assistant"]',
    speaker: '.sr-only',
    hidden: '[hidden], [inert], [aria-hidden="true"]',
    user: '.whitespace-pre-wrap, [data-message-content]',
    assistant: '.markdown, [data-message-content], .prose',
    all: '*',
    visual: 'img, svg, canvas',
    slot: 'chat-visual',
    codeBlock: 'pre',
    code: 'code',
    time: 'time[datetime]',
    math: '.katex',
    mathBody: 'mrow',
    tex: 'annotation[encoding="application/x-tex"]',
    streaming: '[data-testid="stop-button"], [data-is-streaming="true"], .result-streaming',
    ignore: [
      'button', '[role="button"]:not(a)', 'input', 'select', 'textarea', 'form',
      'script', 'style', 'template', 'iframe', 'object', 'embed', 'svg', 'canvas',
      'audio', 'video', 'img', 'noscript', 'nav', '.sr-only', '.katex-html',
      '[data-testid="copy-turn-action-button"]', '[contenteditable="true"]'
    ].join(',')
  };

  // In the current ChatGPT layout, each speaker heading and its message
  // are siblings. Both accessible and compact labels can be in textContent.
  function speakerRole(heading) {
    if (!/^h[1-6]$/.test(heading.localName) && heading.getAttribute('role') !== 'heading') return null;
    const label = heading.textContent.replace(/[\s\u200b-\u200f]+/g, ' ').trim();
    if (/^You said\s*:\s*(?:You)?$/i.test(label)) return 'user';
    if (/^ChatGPT said\s*:\s*(?:ChatGPT)?$/i.test(label)) return 'assistant';
    return null;
  }

  function snapshot(root) {
    const main = root.querySelector(SELECTORS.main) || root;
    const turns = [...main.querySelectorAll(SELECTORS.turn)].filter(el => !el.closest(SELECTORS.hidden));
    const authors = [...main.querySelectorAll(SELECTORS.author)].filter(el =>
      !el.closest(SELECTORS.hidden) && !el.parentElement?.closest(SELECTORS.author));
    const covered = new Set(authors.map(el => el.closest(SELECTORS.turn)));
    const nodes = authors.concat(turns.filter(el =>
      !covered.has(el) && !el.querySelector(SELECTORS.author) &&
      !el.querySelector(SELECTORS.turn) && ['assistant','user'].includes(el.dataset.turn)));
    const roles = new Map(nodes.map(node => [node, node.dataset.messageAuthorRole || node.dataset.turn]));
    for (const heading of main.querySelectorAll(SELECTORS.speaker)) {
      const role = speakerRole(heading);
      if (!role) continue;
      const wrapper = heading.parentElement;
      if (!wrapper || wrapper === main || wrapper.closest(SELECTORS.hidden)) continue;
      // A legacy message may contain the same accessible label. Keep it once.
      if (roles.has(wrapper) || wrapper.closest(SELECTORS.author) ||
          wrapper.querySelector(SELECTORS.author) || roles.has(wrapper.closest(SELECTORS.turn))) continue;
      if ([...wrapper.querySelectorAll(SELECTORS.speaker)].some(h => h !== heading && speakerRole(h))) continue;
      roles.set(wrapper, role);
      nodes.push(wrapper);
    }
    nodes.sort((a,b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const numbers = turns.map(t => /^conversation-turn-(\d+)$/.exec(t.dataset.testid || ''))
      .filter(Boolean).map(match => Number(match[1]));
    const gap = numbers.some((n,i) => i ? n > numbers[i-1]+1 : n > 1);
    const represented = new Set(nodes.map(node => node.closest(SELECTORS.turn)));
    const blank = turns.some(turn => !represented.has(turn) && !turn.querySelector(SELECTORS.turn));
    return {nodes, roles, gap:gap || blank};
  }

  // Only opaque IDs cross the initial chat message. Request the selected
  // visuals individually so a photo-heavy conversation fits Chrome messaging.
  const visualRefs = new Map();
  let clearVisuals;
  function beginCapture() {
    visualRefs.clear();
    clearTimeout(clearVisuals);
    clearVisuals=setTimeout(()=>visualRefs.clear(),10*60*1000);
  }

  function markVisuals(node, copy, inert) {
    const originals = node.querySelectorAll(SELECTORS.visual);
    if (!originals.length) return [];
    const clones = copy.querySelectorAll(SELECTORS.visual);
    const visuals = [];
    for (let i=0;i<originals.length;i++) {
      const el=originals[i];
      if (el.closest(SELECTORS.hidden) || el.parentElement?.closest(SELECTORS.visual)) continue;
      const rect=el.getBoundingClientRect();
      const w=rect.width || el.naturalWidth || el.width?.baseVal?.value || Number(el.getAttribute('width')) || 0;
      const h=rect.height || el.naturalHeight || el.height?.baseVal?.value || Number(el.getAttribute('height')) || 0;
      if (Math.max(w,h)<56 || Math.min(w,h)<12) continue;
      const id=crypto.randomUUID();
      const alt=(el.getAttribute('alt') || el.getAttribute('aria-label') || '').trim().slice(0,240);
      const src=el.currentSrc || el.getAttribute('src') || '';
      const diagram=el.localName!=='img' || /^data:image\/svg\+xml/i.test(src);
      const item={id,alt,diagram,width:w,height:h};
      visualRefs.set(id,{element:el,src});
      if (visualRefs.size>5000) visualRefs.delete(visualRefs.keys().next().value);
      visuals.push(item);
      const slot=inert.createElement('chat-visual');
      slot.textContent=id;
      clones[i].replaceWith(slot);
    }
    return visuals;
  }

  async function loadedVisual(id,fast) {
    const record=visualRefs.get(id);
    const el=record?.element;
    if (!el || !el.isConnected) return {};
    if (el.localName==='svg') {
      const svg=el.cloneNode(true);
      svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
      const rect=el.getBoundingClientRect();
      svg.setAttribute('width',Math.ceil(rect.width) || 800);
      svg.setAttribute('height',Math.ceil(rect.height) || 500);
      return {source:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg))};
    }
    if (el.localName==='img') {
      const source=el.currentSrc || el.getAttribute('src') || '';
      if (record.src!==source) return {};
      if (/^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml)[;,]/i.test(source)) {
        return source.length<=24000000 ? {source} : {};
      }
    }
    // Read only the pixels Chrome already made available. A tainted canvas
    // throws SecurityError. Never fetch the URL or send cookies.
    const w=el.naturalWidth || el.width, h=el.naturalHeight || el.height;
    if (!w || !h || el.complete===false) return {};
    const scale=Math.min(1,(fast?1280:2200)/Math.max(w,h));
    const buffer=document.createElement('canvas');
    buffer.width=Math.max(1,Math.round(w*scale));
    buffer.height=Math.max(1,Math.round(h*scale));
    const context=buffer.getContext('2d');
    context.fillStyle='#fff';
    context.fillRect(0,0,buffer.width,buffer.height);
    context.drawImage(el,0,0,buffer.width,buffer.height);
    // Encode once, asynchronously. Only these newly created JPEGs can use
    // the PDF passthrough path. Page-provided files still need validation.
    const width=buffer.width,height=buffer.height;
    try {
      const blob=await new Promise(resolve=>buffer.toBlob(resolve,'image/jpeg',fast?0.86:0.94));
      if(!blob || blob.type!=='image/jpeg') return {};
      const source=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(blob);
      });
      return {source,width,height,canvasJPEG:true};
    } finally {
      buffer.width=buffer.height=1;
    }
  }

  // Only process an actual math node. Code samples and literal backslashes
  // in normal prose must remain unchanged.
  function formulaText(math) {
    const tex=math.querySelector(SELECTORS.tex);
    if (!tex) return math.textContent.trim();
    const symbols={rightarrow:'→',to:'→',leftarrow:'←',Rightarrow:'⇒',times:'×',cdot:'·',
      leq:'≤',geq:'≥',neq:'≠',infty:'∞',in:'∈',sum:'∑',alpha:'α',beta:'β',theta:'θ',pi:'π',
      pm:'±',approx:'≈',ast:'*',forall:'∀',exists:'∃',cup:'∪',cap:'∩'};
    let s=tex.textContent.trim().replace(/\\(left|right)(?=[()[\]{}|])/g,'');
    for(let i=0;i<8;i++) {
      const next=s.replace(/\\(?:boxed|text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g,'$1')
        .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'($1)/($2)')
        .replace(/\\sqrt\{([^{}]+)\}/g,'√($1)');
      if(next===s) break;
      s=next;
    }
    s=s.replace(/\\([A-Za-z]+)/g,(raw,key)=>Object.hasOwn(symbols,key)?symbols[key]:raw)
      .replace(/\^(?:\{\*\}|\*)/g,'*').replace(/\^(?:\{2\}|2)(?!\d)/g,'²')
      .replace(/\^(?:\{3\}|3)(?!\d)/g,'³').replace(/\\[,;! ]/g,' ')
      .replace(/\s*([→←⇒])\s*/g,' $1 ').replace(/:\s*/g,': ').trim();
    if (/\\[A-Za-z]/.test(s)) {
      const native=math.querySelector(SELECTORS.mathBody);
      if(native?.textContent.trim()) return native.textContent.trim();
    }
    return s;
  }

  function readMessage(node, role, inert) {
    const turn = node.closest(SELECTORS.turn) || node;
    const time = node.querySelector(SELECTORS.time) || turn.querySelector(SELECTORS.time);
    // Import into a document without a browsing context. Never modify the live chat.
    const copy = inert.importNode(node, true);
    const visuals = markVisuals(node, copy, inert);
    for (const el of copy.querySelectorAll(SELECTORS.ignore + ',' + SELECTORS.hidden)) {
      const slots = visuals.length ? el.querySelectorAll(SELECTORS.slot) : [];
      if (slots.length) el.replaceWith(...slots);
      else el.remove();
    }
    for (const math of copy.querySelectorAll(SELECTORS.math)) {
      math.textContent = formulaText(math);
    }
    for (const pre of copy.querySelectorAll(SELECTORS.codeBlock)) {
      const code = pre.querySelector(SELECTORS.code);
      if (code && !pre.querySelector(SELECTORS.slot)) pre.replaceChildren(code);
    }
    const blocks = [...copy.querySelectorAll(SELECTORS[role])].filter(el =>
      !el.parentElement?.closest(SELECTORS[role]));
    const body = inert.createElement('div');
    for (const block of blocks.length && !visuals.length ? blocks : [copy]) body.append(block);
    // Avoid serializing UI classes, tracking metadata and large attribute payloads.
    // The export page still treats every byte as untrusted.
    for (const el of body.querySelectorAll(SELECTORS.all)) {
      for (const name of el.getAttributeNames()) {
        if (el.localName !== 'a' || name !== 'href') el.removeAttribute(name);
      }
    }
    let text = body.textContent.trim();
    for (const visual of visuals) text = text.replace(visual.id, visual.alt || (visual.diagram ? '[Diagram]' : '[Image]'));
    if (!text) return null;
    const result = {role, html: body.innerHTML, text};
    if (visuals.length) result.visuals = visuals;
    if (time && Number.isFinite(Date.parse(time.dateTime))) {
      result.timestamp = new Date(time.dateTime).toISOString();
    }
    return result;
  }

  async function extract(root) {
    const url = root.URL;
    const active = () => root.querySelector(SELECTORS.streaming);
    if (active()) throw new Error('Wait for ChatGPT to finish responding, then try again.');
    beginCapture();
    const {nodes, roles, gap} = snapshot(root);
    const inert = root.implementation.createHTMLDocument('');
    const messages = [];
    let start = performance.now();
    for (const node of nodes) {
      const message = readMessage(node, roles.get(node), inert);
      if (message) messages.push(message);
      if (performance.now() - start >= 10) {
        await new Promise(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
    }
    const after = snapshot(root);
    if (root.URL !== url || active() || nodes.length !== after.nodes.length ||
        nodes.some((n,i) => after.nodes[i] !== n || after.roles.get(n) !== roles.get(n))) {
      throw new Error('The chat changed during export. Wait for it to settle and try again.');
    }
    const name = root.title.replace(/^ChatGPT\s*[-–—|:]\s*|\s*[-–—|]\s*ChatGPT$/gi, '').trim();
    const title = name && name !== 'ChatGPT' ? name : 'ChatGPT conversation';
    const chat = {title, messages, exportedAt: new Date().toISOString()};
    const partial = gap || messages.length < nodes.length || messages[0]?.role === 'assistant';
    if (partial) chat.partial = true;
    return chat;
  }

  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (request?.type === 'READ_VISUAL') {
      loadedVisual(request.id,request.fast===true).then(reply,()=>reply({}));
      return true;
    }
    if (request?.type !== 'EXTRACT_CHAT') return;
    extract(document).then(reply, error => reply({error: error.message}));
    return true;
  });
})();
