'use strict';

const markdown = (() => {
  // Chat text is literal, even when it contains Markdown or HTML examples.
  function escape(text) {
    return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/[\\*\x60_~[\]|#]/g,'\\$&').replace(/^(\s*)([-+]|\d+\.)(?=\s)/gm,
        (_, space, marker) => space + marker.slice(0,-1) + '\\' + marker.slice(-1));
  }
  function code(text, block) {
    const longest = (text.match(/\x60+/g) || []).reduce((n, m) => Math.max(n,m.length),0);
    const fence = '\x60'.repeat(Math.max(block ? 3 : 1, longest+1));
    if (block) return '\n\n' + fence + '\n' + text + (text.endsWith('\n') ? '' : '\n') + fence + '\n\n';
    const pad = /^\x60|\x60$/.test(text) ? ' ' : '';
    return fence + pad + text + pad + fence;
  }
  function children(el) {
    return Array.from(el.childNodes, convert).join('');
  }
  function convert(el) {
    if (el.nodeType === Node.TEXT_NODE) return escape(el.data);
    const tag = el.localName;
    if (tag === 'pre' || tag === 'code') return code(el.textContent,tag === 'pre');
    if (tag === 'figure') return '\n\n*' + escape(el.textContent) + '*\n\n';
    if (tag === 'br') return '  \n';
    if (tag === 'hr') return '\n\n---\n\n';
    if (tag === 'table') {
      const rows = Array.from(el.rows, row => Array.from(row.cells, cell =>
        children(cell).trim().replace(/\n+/g,'<br>').replace(/(?<!\\)\|/g,'\\|')));
      if (!rows.length) return '';
      const width = rows.reduce((n,r) => Math.max(n,r.length),0);
      if (!el.rows[0].querySelector('th')) rows.unshift([]);
      rows.splice(1,0,Array(width).fill('---'));
      return '\n\n' + rows.map(row => '| ' + Array.from({length:width},(_,i) => row[i] || '').join(' | ') + ' |').join('\n') + '\n\n';
    }
    if (tag === 'ul' || tag === 'ol') {
      const lines = Array.from(el.children, (item,i) => {
        const marker = tag === 'ol' ? (i+1)+'. ' : '- ';
        return marker + children(item).trim().replace(/\n/g,'\n' + ' '.repeat(marker.length));
      });
      return '\n' + lines.join('\n') + '\n\n';
    }
    const content = children(el);
    if (/^h[1-6]$/.test(tag)) return '\n\n' + '#'.repeat(+tag[1]) + ' ' + content + '\n\n';
    if (tag === 'blockquote') return '\n\n> ' + content.trim().replace(/\n/g,'\n> ') + '\n\n';
    if (tag === 'a') return '[' + content + '](<' + el.href + '>)';
    if (tag === 'b' || tag === 'strong') return '**' + content + '**';
    if (tag === 'em' || tag === 'i') return '*' + content + '*';
    if (tag === 'del' || tag === 's') return '~~' + content + '~~';
    if (tag === 'p' || tag === 'div' || tag === 'dd' || tag === 'dt') return content + '\n\n';
    return content;
  }
  function header(title, date) {
    return '# ' + escape(title.replace(/\s+/g,' ')) + '\n\nExported ' + date + '\n';
  }
  function article(node) {
    const role = node.querySelector('.role').textContent;
    const time = node.querySelector('time');
    const body = children(node.querySelector('.body')).trim();
    return '\n## ' + role + (time ? ' · ' + time.dateTime : '') + '\n\n' + body + '\n';
  }
  return {header, article};
})();
