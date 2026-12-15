'use strict';

// The popup owns the Blob until Chrome takes over the download. No export
// tab, print dialog, server, downloads permission, or persisted chat is used.
const exporter = (() => {
  // A ChatGPT diagram can contain dark-theme foregrounds on a transparent
  // canvas. Normalize only an isolated SVG image, never HTML or the live chat.
  function printDiagram(source,darkPage=false) {
    if (!/^data:image\/svg\+xml[;,]/i.test(source)) return source;
    try {
      const comma=source.indexOf(',');
      const data=source.slice(comma+1);
      const xml=/;base64/i.test(source.slice(0,comma))
        ? new TextDecoder().decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))
        : decodeURIComponent(data);
      if (xml.length>4000000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return source;
      const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
      const svg=doc.documentElement;
      if(svg?.localName!=='svg' || !svg.querySelector('text')) return source;
      // Both CSS and presentation attributes occur in generated diagrams.
      const set=(el,name,value)=>{
        el.setAttribute(name,value);
        el.style?.setProperty(name,value,'important');
      };
      set(svg,'color',darkPage?'#e8f0f7':'#18364b');
      const prop=(el,key)=>el.style?.getPropertyValue(key) || el.getAttribute(key) || '';
      function rgb(value) {
        if(/^(white|currentColor|inherit)$/i.test(value)) return [255,255,255];
        if(/^(black|navy)$/i.test(value)) return [0,0,0];
        const match=value.match(/^#([a-f0-9]{3}|[a-f0-9]{6})$/i);
        if(match) return match[1].match(match[1].length===3?/./g:/../g).map(v=>parseInt(v.length===1?v+v:v,16));
        if(/^rgba?\(/.test(value)) return value.match(/[\d.]+/g)?.slice(0,3).map(Number);
        return null;
      }
      function pale(value) {
        const channels=rgb(value);
        return channels?.length===3 && Math.min(...channels)>155 && Math.max(...channels)-Math.min(...channels)<36;
      }
      // Use explicit backgrounds where the SVG provides simple coordinates.
      // The opposite-color outline also helps over gradients and transforms.
      const panels=[];
      let darkCanvas=darkPage;
      const view=(svg.getAttribute('viewBox')||'').trim().split(/[ ,]+/).map(Number);
      const numeric=(el,key)=>parseFloat(el.getAttribute(key)||'0');
      for(const el of svg.querySelectorAll('rect,text,tspan,textPath')) {
        if(el.localName==='rect') {
          const channels=rgb(prop(el,'fill'));
          if(channels?.length===3 && !el.closest('defs,clipPath,mask')) {
            const [r,g,b]=channels;
            panels.unshift({x:numeric(el,'x'),y:numeric(el,'y'),w:numeric(el,'width'),h:numeric(el,'height'),
              dark:0.21*r+0.72*g+0.07*b<136,group:el.closest('[transform]')});
            const panel=panels[0];
            const fullWidth=prop(el,'width')==='100%' || panel.w>=(view[2]||numeric(svg,'width')||Infinity);
            const fullHeight=prop(el,'height')==='100%' || panel.h>=(view[3]||numeric(svg,'height')||Infinity);
            if(!panel.group && fullWidth && fullHeight && !panel.x && !panel.y) darkCanvas=panel.dark;
            if(panels.length>256) panels.pop();
          }
          continue;
        }
        const ref=el.closest('text')||el;
        const x=numeric(ref,'x'),y=numeric(ref,'y'),group=ref.closest('[transform]');
        const dark=panels.find(p=>p.group===group && x>=p.x && x<=p.x+p.w && y>=p.y && y<=p.y+p.h)?.dark;
        const lightLabel=dark??darkCanvas;
        set(el,'fill',lightLabel?'#ffffff':'#142f43');
        set(el,'stroke',lightLabel?'#142f43':'#ffffff');
        set(el,'stroke-width',dark===undefined?'0.044em':'0.012em');
        set(el,'paint-order','stroke fill');
        set(el,'stroke-linejoin','round');
        set(el,'fill-opacity','1');
        set(el,'opacity','1');
      }
      // Preserve color-coded series. Adjust neutral connectors to the matte.
      const adjust=value=>{
        if(!darkCanvas) return pale(value);
        const c=rgb(value);
        return c?.length===3 && Math.max(...c)<150 && Math.max(...c)-Math.min(...c)<45;
      };
      const connector=darkCanvas?'#bbcddd':'#476879';
      for(const el of svg.querySelectorAll('line,path,polyline,polygon,circle,rect,ellipse,g,marker')) {
        const get=name=>prop(el,name);
        if(adjust(get('stroke'))) set(el,'stroke',connector);
        if((el.closest('marker') || ['polygon','polyline'].includes(el.localName)) &&
           adjust(get('fill'))) set(el,'fill',connector);
      }
      return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
    } catch { return source; }
  }

  async function decode(source,item,settings={}) {
    if(typeof source!=='string' || !/^data:image\/(?:svg\+xml|png|jpeg|gif|webp|avif)[;,]/i.test(source) ||
       source.length>24000000) return null;
    const image=new Image();
    let timer,canvas;
    try {
      // SVG is decoded as an isolated image, never inserted as active markup.
      const ready=new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=()=>reject(new Error('Image unavailable'));
        timer=setTimeout(()=>reject(new Error('Image timed out')),8000);
      });
      const dark=settings.theme==='dark';
      const prepared=printDiagram(source,dark);
      image.src=prepared;
      await ready;
      const svg=/^data:image\/svg\+xml/i.test(source);
      const w=svg ? item.width || image.naturalWidth : image.naturalWidth;
      const h=svg ? item.height || image.naturalHeight : image.naturalHeight;
      if(!w || !h) return null;
      const fast=settings.fast===true;
      const scale=fast ? Math.min(1440/Math.max(w,h),svg?1200/w:1)
        : Math.min(2400/Math.max(w,h),svg?Math.max(2,1650/w):1);
      canvas=document.createElement('canvas');
      const width=canvas.width=Math.max(1,Math.round(w*scale));
      const height=canvas.height=Math.max(1,Math.round(h*scale));
      const context=canvas.getContext('2d',{alpha:false});
      // A transparent, normalized diagram can use a dark matte. Keep a
      // white backing for photos and unrecognized artwork to preserve colors.
      context.fillStyle=dark && svg && prepared!==source ? '#18232f' : '#ffffff';
      context.fillRect(0,0,width,height);
      context.drawImage(image,0,0,width,height);
      const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',fast ? (svg?0.90:0.86) : (svg?0.97:0.91)));
      if(!jpg) return null;
      return {width,height,bytes:new Uint8Array(await jpg.arrayBuffer())};
    } finally {
      clearTimeout(timer);
      if(canvas) canvas.width=canvas.height=1;
    }
  }

  async function load(tabId,item,settings) {
    const response=await chrome.tabs.sendMessage(tabId,{type:'READ_VISUAL',id:item.id,fast:settings.fast===true},{frameId:0});
    const {canvasJPEG,source,width,height}=response||{};
    if(canvasJPEG===true && Number.isInteger(width) && Number.isInteger(height) &&
        width>0 && width<=2200 && height>0 && height<=2200 &&
        typeof source==='string' && source.length<24000000 && source.startsWith('data:image/jpeg;base64,')) {
      const data=source.slice(23);
      const bytes=typeof Uint8Array.fromBase64==='function' ? Uint8Array.fromBase64(data)
        : Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      if(bytes[0]===255 && bytes[1]===216 && bytes.at(-2)===255 && bytes.at(-1)===217)
        return {width,height,bytes};
    }
    return decode(source,item,settings);
  }

  function download(file,title,ext) {
    const link=document.createElement('a');
    const url=URL.createObjectURL(file);
    link.href=url;
    link.download=(title.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'-')
      .slice(0,110).trim().replace(/^[. ]+|[. ]+$/g,'') || 'Conversation')+'.'+ext;
    document.body.append(link);
    try { link.click(); }
    finally {
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
  }

  function article(msg,settings) {
    const result=document.createElement('article');
    const label=document.createElement('div');
    label.className='byline';
    const role=document.createElement('span');
    result.className=msg.role==='user'?'user':'assistant';
    role.className='role';
    role.textContent=msg.role==='user'?'You':'ChatGPT';
    label.append(role);
    if(settings.timestamps && Number.isFinite(Date.parse(msg.timestamp))) {
      const time=document.createElement('time');
      time.dateTime=msg.timestamp;
      time.textContent=new Date(msg.timestamp).toLocaleString();
      label.append(time);
    }
    const body=document.createElement('div');
    body.className='body'; body.dir='auto';
    body.append(sanitize(msg.html,new Map((msg.visuals||[]).map(v=>[v.id,v]))));
    if(!body.textContent.trim()) body.textContent=msg.text;
    result.append(label,body);
    return result;
  }

  async function start({tabId,chat,format,settings},progress) {
    if(format==='md') {
      const parts=[markdown.header(chat.title,chat.exportedAt)];
      for(let i=0;i<chat.messages.length;i++) {
        parts.push(markdown.article(article(chat.messages[i],settings)));
        if(i%40===39) await new Promise(resolve=>setTimeout(resolve,0));
      }
      download(new Blob(parts,{type:'text/markdown;charset=utf-8'}),chat.title,'md');
      return 'Markdown download requested.';
    }
    const result=await composePDF(chat,settings,item=>load(tabId,item,settings),progress);
    download(result.file,chat.title,'pdf');
    let message='PDF download requested. '+result.pages+(result.pages===1?' page.':' pages.');
    if(result.added) message+=' '+result.added+(result.added===1?' visual included.':' visuals included.');
    if(result.missing) message+=' '+result.missing+' unavailable offline, marked in the PDF.';
    return message;
  }
  return {start,article,decode,download,printDiagram};
})();
