'use strict';

(async () => {
  const results = document.getElementById('results');
  const source = document.getElementById('fixture');
  const extract = () => new Promise(resolve => testing.listener({type:'EXTRACT_CHAT'},{id:'test'},resolve));
  let passed = 0;
  function check(label, value) {
    if (!value) throw new Error(label);
    passed++;
  }
  try {
    check('ignore unknown senders', testing.listener({type:'EXTRACT_CHAT'}, {id:'other'}, () => {}) === undefined);
    const first = await extract();
    check('chat response', first.messages && !first.error);
    const {messages, title, exportedAt} = first;
    check('title and export time', title === 'Network notes' && Number.isFinite(Date.parse(exportedAt)));
    check('ordering, hidden branch, fallback role', messages.map(m=>m.role).join() === 'user,assistant,user' && !first.partial);
    check('plain text and Unicode', messages[0].text === 'Explain routing.\nCompare A & B.' && messages[2].text === 'धन्यवाद');
    check('removes UI and retains all answer blocks', !messages[1].html.includes('Python') && !messages[0].html.includes('button') && messages[1].text.includes('compare paths'));
    check('boxed formulas use plain text', messages[1].text.includes('Agent = Architecture + Program') && !messages[1].text.includes('\\boxed'));
    check('star and arrow stay legible', messages[1].text.includes('f: P* → A'));
    check('timestamp only when available', !messages[0].timestamp && messages[1].timestamp === '2026-03-01T10:01:00.000Z');
    check('original page preserved', source.querySelectorAll('button').length === 2);
    source.firstElementChild.dataset.testid = 'conversation-turn-17';
    check('incomplete history warning', (await extract()).partial);
    const stop = document.createElement('button');
    stop.dataset.testid = 'stop-button';
    source.append(stop);
    check('generation in progress', (await extract()).error?.includes('finish'));
    source.replaceChildren();
    check('empty chat', (await extract()).messages.length === 0);
    const speakerLayout = document.getElementById('speaker-fixture');
    source.append(speakerLayout);
    const current = await extract();
    check('speaker-only layout yields exactly one pair', current.messages?.map(m=>m.role).join() === 'user,assistant' && !current.partial);
    check('prompt excludes the heading and actions', current.messages[0].text === 'What is a route?');
    const answer = current.messages[1];
    check('reply has both paragraphs and searchable code', answer.html.includes('<p>A route is a path.</p>') &&
      answer.html.includes('<p>Second paragraph.</p>') && answer.html.includes('<code>a &lt; b</code>'));
    check('composer, speaker labels and buttons excluded', !/Latest response|Composer text|ChatGPT said|Copy/.test(answer.text));
    speakerLayout.firstElementChild.dataset.turn = 'user';
    check('mixed layouts avoid duplicates', (await extract()).messages.length === 2);
    source.replaceChildren();
    const rows = document.createDocumentFragment();
    for (let i=0;i<600;i++) {
      const node = document.createElement('div');
      node.dataset.messageAuthorRole = i%2 ? 'assistant' : 'user';
      node.textContent = 'Message ' + i;
      rows.append(node);
    }
    source.append(rows);
    const large = await extract();
    check('600 messages', large.messages.length === 600 && large.messages[599].text === 'Message 599');
    source.remove();

    const rich = sanitize(messages[1].html);
    check('safe blocks retained', ['h2','p','strong','ul li','blockquote','table th','table td','pre code'].every(s => rich.querySelector(s)));
    check('code indentation', rich.querySelector('pre').textContent === 'if a < b:\n    print("next")');
    const unsafe = sanitize('<div id="id" style="color:red" onclick="bad()"><script>bad()</script><iframe>bad</iframe><svg><text>bad</text></svg><b data-x="1">OK</b></div>');
    check('active content removed', unsafe.textContent === 'OK' && !unsafe.querySelector('svg,iframe,script'));
    check('attributes removed', [...unsafe.querySelectorAll('*')].every(el => !el.attributes.length));
    const links = sanitize(['https://example.org','http://example.org','javascript:alert(1)','//example.org','/relative','data:text/plain,hi','file:///tmp','https://u:p@example.org'].map(href => '<a href="' + href + '" target="top" ping="bad">link</a>').join(''));
    check('HTTP(S) only', links.querySelectorAll('a').length === 2 && links.textContent === 'link'.repeat(8));
    check('fresh safe link attributes', [...links.querySelectorAll('a')].every(a => a.target === '_blank' && !a.hasAttribute('ping') && a.rel.includes('noreferrer')));
    check('text remains text', sanitize('&lt;b&gt;literal&lt;/b&gt;').textContent === '<b>literal</b>');
    check('settings validation', normalizeSettings({size:80,paper:'bad'}).size === 11 && normalizeSettings({paper:'bad'}).paper === 'A4');

    const cards='<h1>P</h1><p><strong>Performance</strong></p><p>Measure of success</p>'+
      '<h1>E</h1><p><strong>Environment</strong></p><p>Surroundings</p>';
    const cardDoc=await composePDF({...first,messages:[{role:'assistant',html:cards}]},normalizeSettings(),async()=>null);
    const cardText=await cardDoc.file.text();
    const encoded=word=>Array.from(word,ch=>ch.charCodeAt(0).toString(16)).join('');
    check('matching initials are grouped into a definition table',cardDoc.pages===1 &&
      cardText.includes(encoded('Letter')) && cardText.includes(encoded('Description')));
    const largePDF=await composePDF(large,normalizeSettings(),async()=>null);
    check('600-message pagination', largePDF.pages>20 && largePDF.file.type==='application/pdf');
    const thread=document.getElementById('thread');
    const settings=normalizeSettings({paper:'Letter',size:12,timestamps:true});
    for(const msg of messages) thread.append(exporter.article(msg,settings));
    check('timestamp included once', thread.querySelectorAll('time').length===1);
    const media=document.getElementById('media-fixture');
    media.dataset.messageAuthorRole='assistant';
    const currentMedia=await extract();
    const visualMessage=currentMedia.messages[0];
    check('diagram and photo retained, icon ignored',visualMessage.visuals?.length===2);
    check('image ordering',visualMessage.html.indexOf('Before diagram')<visualMessage.html.indexOf('chat-visual') &&
      visualMessage.html.indexOf('chat-visual')<visualMessage.html.indexOf('After diagram'));
    check('no source URLs sent in the text message', !visualMessage.html.includes('data:image'));
    const local=async item=>{
      if(!item.diagram) return null;
      const response=await chrome.tabs.sendMessage(1,{type:'READ_VISUAL',id:item.id});
      return exporter.decode(response.source,item);
    };
    const sample=await composePDF({...first,messages:[...first.messages,visualMessage]},settings,local);
    check('PDF embeds one diagram and labels blocked photo',sample.added===1 && sample.missing===1);
    check('PDF header', (await sample.file.slice(0,8).text())==='%PDF-1.7');
    check('external images refused', (await exporter.decode('https://example.org/a.jpg',{}))===null);
    const paleSVG='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90"><line stroke="#ededed" x2="90" y2="40"/><text x="20" y="30" fill="white">Read me</text></svg>';
    const normalized=decodeURIComponent(exporter.printDiagram('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(paleSVG)));
    check('pale SVG labels and connectors get print contrast',normalized.includes('#142f43') && normalized.includes('#476879') && normalized.includes('Read me'));
    check('raster photos are unchanged',exporter.printDiagram('data:image/png;base64,AAA')==='data:image/png;base64,AAA');
    // Stress a gallery with the URL-encoded SVG form used in ChatGPT.
    const svgText=atob(media.querySelector('img').getAttribute('src').split(',')[1]);
    const gallerySource='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svgText);
    const darkDiagram=decodeURIComponent(exporter.printDiagram(gallerySource));
    check('dark boxes keep light labels',darkDiagram.includes('fill="#ffffff"') && darkDiagram.includes('stroke="#142f43"'));
    let galleryHTML='';
    const visuals=[];
    for(let i=0;i<25;i++) {
      const diagram=i%5<3;
      const id='slot-'+i;
      galleryHTML+='<p>Section '+(i+1)+'</p><chat-visual>'+id+'</chat-visual>';
      visuals.push({id,diagram,width:620,height:155,alt:diagram?'Link '+(i+1):'Photo '+(i+1)});
    }
    const gallery=await composePDF({...first,messages:[{role:'assistant',html:galleryHTML,visuals}]},
      normalizeSettings(), item=>item.diagram?exporter.decode(gallerySource,item):null);
    check('15 SVG diagrams and 10 unavailable photos retain their positions',gallery.added===15 && gallery.missing===10 && gallery.pages>2);
    const darkSettings={...settings,theme:'dark',fast:true};
    const night=await composePDF({...first,messages:[...messages,visualMessage]},darkSettings,
      item=>item.diagram?exporter.decode(gallerySource,item,darkSettings):null);
    const nightText=await night.file.text();
    const background='0.0627 0.0902 0.1255 rg 0 0 612 792 re f';
    check('dark background covers every Letter page',night.pages>=2 && nightText.split(background).length-1===night.pages);
    check('light PDF has no dark page fills',!(await sample.file.text()).includes(background));
    check('dark code and table backgrounds',nightText.includes('0.114 0.165 0.216 rg') && nightText.includes('0.09 0.256 0.259 rg'));
    check('dark fast export preserves every visual slot',night.added===1 && night.missing===1 && nightText.includes('/Width 1200 /Height 300'));
    const nightSvg=decodeURIComponent(exporter.printDiagram('data:image/svg+xml,'+
      encodeURIComponent(paleSVG.replace('#ededed','#111111')),true));
    check('transparent SVGs use light text and lines in dark mode',nightSvg.includes('fill="#ffffff"') && nightSvg.includes('#bbcddd'));
    let simultaneous=0,peak=0;
    const originalOrder=[];
    const reordered=await composePDF({...first,messages:[{role:'assistant',html:galleryHTML,visuals}]},darkSettings,async item=>{
      simultaneous++;
      peak=Math.max(peak,simultaneous);
      await new Promise(resolve=>setTimeout(resolve,item.id==='slot-0'?15:0));
      simultaneous--;
      originalOrder.push(item.id);
      if(item.id==='slot-3') throw Error('unavailable');
      return null;
    });
    check('only two images are prepared at a time',peak===2 && simultaneous===0 && originalOrder.length===25);
    const out=await reordered.file.text();
    check('out-of-order completions still produce ordered captions',reordered.missing===25 &&
      out.indexOf(encoded('Link 1'))>=0 && out.indexOf(encoded('Link 1'))<out.indexOf(encoded('Link 2')));
    testing.night=night.file;
    testing.gallery=gallery.file;
    testing.sample=sample.file;
    testing.large=largePDF.file;
    check('preview labels', Array.from(thread.querySelectorAll('.role'), n=>n.textContent).join() === 'You,ChatGPT,You');
    const md = markdown.article(thread.children[1]);
    check('Markdown table and code', md.includes('| Path | Cost |') && md.includes('\x60\x60\x60\nif a < b:') && md.includes('## ChatGPT'));
    check('Markdown escapes HTML', markdown.header('<img>', exportedAt).includes('&lt;img&gt;'));
    results.textContent = passed + ' tests passed. Chrome messaging is simulated.';
    document.title = passed + ' tests passed';
  } catch (error) {
    results.textContent = 'FAILED after ' + passed + ' tests: ' + error.message;
    document.title = 'Tests failed';
  }
})();
