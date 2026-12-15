'use strict';

const composePDF = (() => {
  // PDF colors use normalized DeviceRGB. Each export owns its palette.
  const lightPalette={
    paper:'1 1 1',ink:'0.09 0.16 0.17',teal:'0.015 0.39 0.32',blue:'0.13 0.29 0.53',
    muted:'0.31 0.39 0.40',line:'0.82 0.87 0.86',pale:'0.946 0.967 0.966',
    head:'0.86 0.93 0.90',stripe:'0.975 0.983 0.98',panel:'0.968 0.977 0.975',
    question:'0.91 0.94 1',answer:'0.86 0.96 0.91'
  };
  const darkPalette={
    paper:'0.0627 0.0902 0.1255',ink:'0.927 0.953 0.976',teal:'0.427 0.89 0.765',blue:'0.64 0.816 1',
    muted:'0.727 0.79 0.85',line:'0.243 0.314 0.382',pale:'0.114 0.165 0.216',
    head:'0.09 0.256 0.259',stripe:'0.091 0.134 0.179',panel:'0.094 0.137 0.184',
    question:'0.124 0.209 0.325',answer:'0.066 0.225 0.218'
  };
  const margin=44;
  const date = value => new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));

  // Linearize only the allowlisted tree. Block boundaries are retained, so
  // even a figure nested between two inline text runs keeps its reading order.
  function blocks(body, preserve) {
    const output=[];
    let spans=[];
    let style={indent:0};
    function flush() {
      if(spans.some(s=>s.text.trim())) output.push({...style,spans});
      spans=[];
    }
    function visit(n,mark={font:0}) {
      if(n.nodeType===Node.TEXT_NODE) {
        const text=preserve ? n.data : n.data.replace(/\s+/g,' ');
        spans.push({...mark,text});
        return;
      }
      const tag=n.localName;
      if(tag==='br') { spans.push({...mark,text:'\n'}); return; }
      if(tag==='figure' && n.visual) {
        flush(); output.push({visual:n.visual}); return;
      }
      if(tag==='hr') { flush();output.push({rule:true});return; }
      if(tag==='pre' && !n.querySelector('figure')) {
        flush();output.push({...style,code:true,spans:[{text:n.textContent.replace(/\t/g,'    '),font:4}]});return;
      }
      if(tag==='table' && !n.querySelector('figure')) {
        flush();
        const rows=Array.from(n.rows,row=>Array.from(row.cells,c=>c.textContent.trim()));
        if(rows.length) output.push({rows,header:!!n.rows[0].querySelector('th')});
        return;
      }
      const heading=/^h[1-6]$/.test(tag);
      const block=heading || ['p','div','blockquote','ul','ol','li','dt','dd','dl','tr','td','th','caption'].includes(tag);
      const old=style;
      if(block) {
        flush();
        style={...style};
        if(heading) { style.level=Number(tag[1]);mark={...mark,font:1}; }
        if(tag==='blockquote') {style.quote=true;style.indent+=12;}
        if(tag==='li') {
          const parent=n.parentElement;
          const prefix=parent.localName==='ol' ? (Array.prototype.indexOf.call(parent.children,n)+1)+'. ' : '• ';
          style.indent+=14;
          style.marker=prefix;
        }
      }
      if(['strong','b','dt','th'].includes(tag) && mark.font!==4) mark={...mark,font:mark.font|1};
      if(['em','i'].includes(tag) && mark.font!==4) mark={...mark,font:mark.font|2};
      if(['code','kbd'].includes(tag)) mark={...mark,font:4};
      if(tag==='a') mark={...mark,url:n.href};
      const start=output.length;
      for(const child of n.childNodes) visit(child,mark);
      if(block) {
        flush();
        if(tag==='li') {
          // A list item often starts with a nested paragraph.
          for(let i=start+1;i<output.length;i++) {
            if(output[i].indent===style.indent) delete output[i].marker;
          }
        }
        style=old;
      }
    }
    visit(body);
    flush();
    // Recognize repeated definition cards such as "P / Performance / ...".
    // Require matching initials, short plain labels and at least two cards.
    const plain=b=>b?.spans?.map(t=>t.text).join('').trim() || '';
    const result=[];
    for(let i=0;i<output.length;) {
      const rows=[];
      for(let j=i;j+2<output.length;j+=3) {
        const a=output[j],b=output[j+1],d=output[j+2];
        if(!a.level || !/^[A-Z]$/.test(plain(a)) || b.level || d.level ||
           !plain(b).startsWith(plain(a)) || plain(b).length>55 ||
           !plain(d) || plain(d).length>180 || !b.spans.some(t=>t.font===1) ||
           [a,b,d].some(n=>n.marker || n.code || n.quote || n.spans.some(t=>t.url))) break;
        rows.push([plain(a),plain(b),plain(d)]);
      }
      if(rows.length>=2) {
        result.push({rows:[['Letter','Term','Description'],...rows],header:true,ratios:[.14,.36,.50]});
        i+=3*rows.length;
      } else result.push(output[i++]);
    }
    return result;
  }

  function wrap(pdf,spans,size,limit,code=false) {
    const lines=[];
    let row=[],width=0,space=false;
    const next=()=>{lines.push(row);row=[];width=0;space=false;};
    function put(s,text,w) {
      const last=row.at(-1);
      if(last && last.font===s.font && last.url===s.url) {last.text+=text;last.w+=w;}
      else row.push({font:s.font,url:s.url,text,w});
      width+=w;
    }
    for(const s of spans) {
      const tokens=s.text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,'').match(/\n|[^\S\n]+|[^\s]+/gu) || [];
      for(const token of tokens) {
        if(token==='\n') {next();continue;}
        if(!code && !token.trim()) {space=!!row.length;continue;}
        const gap=space ? pdf.width(' ',size,s.font) : 0;
        const w=pdf.width(token,size,s.font);
        if(width && width+gap+w>limit) next();
        if(space) put(s,' ',gap);
        space=false;
        if(w<=limit) put(s,token,w);
        else {
          for(const ch of PdfDocument.chars(token)) {
            const cw=pdf.units(ch,s.font)*size/1000;
            if(width && width+cw>limit) next();
            put(s,ch,cw);
          }
        }
      }
    }
    if(row.length) next();
    return lines;
  }

  return async function composePDF(chat,settings,loadImage,progress=()=>{}) {
    const dark=settings.theme==='dark';
    const {paper,ink,teal,blue,muted,line,pale,head,stripe,panel,question,answer}=dark?darkPalette:lightPalette;
    const pdf=new PdfDocument(settings.paper,chat.title);
    const width=pdf.w-2*margin,bottom=pdf.h-47,top=48,capacity=bottom-top;
    const base=settings.size;
    let y=top,added=0,missing=0;
    const blocked=[];
    const captionBlock=b=>!b?.level && b?.spans && /^(?:diagram|figure|fig\.|chart|illustration)\s*(?:\d+\b|[:–—])/i.test(b.spans.map(s=>s.text).join('').trim());
    function typeSize(b) {
      return b.size || (b.level ? base*[1,1.57,1.34,1.17,1.1,1.04,1][b.level] : b.code ? base*.87 : base);
    }
    function headingSpace(flow,k) {
      let reserve=0;
      for(let j=k;j<Math.min(flow.length,k+5);j++) {
        const b=flow[j];
        if(b.rows) return reserve+table(b,true);
        if(b.visual) {
          const ratio=b.visual.height/Math.max(1,b.visual.width);
          return reserve+(b.visual.diagram ? Math.min(capacity*.58,(width-12)*ratio) : 42)+56;
        }
        if(!b.spans) return reserve+25;
        const size=typeSize(b);
        const lines=wrap(pdf,b.spans,size,width-(b.indent||0)).length;
        if(b.level) reserve+=lines*size*1.28+12;
        else {
          reserve+=Math.min(2,lines)*size*1.43+6;
          if(lines>2 || !(flow[j+1]?.visual || flow[j+1]?.rows)) break;
        }
      }
      return reserve;
    }
    function page() {
      pdf.page();
      if(dark) pdf.box(0,0,pdf.w,pdf.h,paper);
      y=top;
      pdf.box(margin,25,width,1,line);
      pdf.box(margin,pdf.h-32,width,0.65,line);
    }
    function ensure(h) { if(y+h>bottom && y>top) page(); }
    function paint(row,x,baseline,size,color) {
      for(const run of row) {
        if(run.font===4 && color!==muted) pdf.box(x,baseline-size,run.w,size*1.24,pale);
        pdf.text(run.text,x,baseline,size,run.font,run.url ? teal : color,run.url);
        x+=run.w;
      }
    }
    function paragraph(b) {
      const size=typeSize(b);
      const h=size*(b.level ? 1.28 : 1.43);
      const inset=b.code ? 10 : b.quote ? 8 : 0;
      const x=margin+(b.indent||0);
      const available=Math.max(48,pdf.w-margin-x);
      const lines=wrap(pdf,b.spans,size,available-2*inset,b.code);
      if(!lines.length) return;
      const fullH=lines.length*h+2*inset;
      const pre=b.level && y>top ? 6 : 0;
      if((b.code || b.quote || b.level) && fullH<=capacity) ensure(fullH+pre+(b.level ? base*2 : 0));
      else ensure(Math.min(2,lines.length)*h+inset);
      if(y>top) y+=pre;
      let i=0;
      while(i<lines.length) {
        ensure(h+2*inset);
        let count=Math.min(lines.length-i,Math.max(1,Math.floor((bottom-y-2*inset)/h)));
        if(lines.length-i-count===1 && count>2) count--;
        if(inset) pdf.box(x,y,available,count*h+2*inset,pale);
        if(b.quote) pdf.box(x,y,2.5,count*h+2*inset,teal);
        y+=inset;
        for(let j=0;j<count;j++,i++) {
          if(i===0 && b.marker) pdf.text(b.marker,x-pdf.width(b.marker,size,1),y+size,size,1,teal);
          paint(lines[i],x+inset,y+size,size,b.color || (b.quote?muted:ink));
          y+=h;
        }
        y+=inset;
      }
      y+=b.marker ? 2 : 6;
    }
    function text(t,size,font=0,color=ink) { paragraph({size,color,spans:[{text:t,font}]}); }
    function table({rows,header,ratios},measure=false) {
      const cols=rows.reduce((k,r)=>Math.max(k,r.length),0);
      if(!cols) return;
      if(cols>9) {
        if(measure) return 65;
        for (const row of rows) text(row.join('   |   '),base*.9);
        return;
      }
      const widths=Array.from({length:cols},(_,j)=>width*(ratios?.[j]??1/cols));
      const sz=Math.max(8,base*.89),h=sz*1.36;
      const data=rows.map((r,i)=>Array.from({length:cols},(_,j)=>
        wrap(pdf,[{text:r[j]||'',font:header&&i===0?1:0}],sz,widths[j]-13)));
      const height=row=>Math.max(1,...row.map(cell=>cell.length));
      function draw(row,index,first,count) {
        const rh=count*h+10;
        pdf.box(margin,y,width,rh,header&&index===0?head:index%2?stripe:paper);
        for(let j=0;j<cols;j++) {
          const x=margin+widths.slice(0,j).reduce((sum,w)=>sum+w,0);
          pdf.box(x,y,.55,rh,line);
          row[j].slice(first,first+count).forEach((r,k)=>paint(r,x+6,y+5+sz+k*h,sz,ink));
        }
        pdf.box(margin+width,y,.55,rh,line);
        pdf.box(margin,y,width,.55,line);
        y+=rh;
        pdf.box(margin,y,width,.55,line);
      }
      const total=data.reduce((v,r)=>v+height(r)*h+10,0);
      const start=total<=capacity*.78 ? total : (height(data[0])+(data[1]?height(data[1]):0))*h+20;
      if(measure) return start;
      ensure(start);
      for(let k=0;k<data.length;k++) {
        const row=data[k],n=height(row);
        let offset=0;
        while(offset<n) {
          if(y+h+10>bottom || (!offset && y>top && n*h+10<=capacity && y+n*h+10>bottom)) {
            page();
            if(k && header && height(data[0])*h<capacity*.3) draw(data[0],0,0,height(data[0]));
          }
          const count=Math.max(1,Math.min(n-offset,Math.floor((bottom-y-10)/h)));
          draw(row,k,offset,count);offset+=count;
        }
      }
      y+=10;
    }
    // Keep at most two visual requests active. Always place results in source
    // order, even when a small photo finishes before an earlier diagram.
    const pending=new Map();
    const totalVisuals=chat.messages.reduce((n,m)=>n+(m.visuals?.length||0),0);
    let queue,positions;
    function prepare(item) {
      if(!pending.has(item)) pending.set(item,Promise.resolve().then(()=>loadImage(item)).catch(()=>null));
      return pending.get(item);
    }
    async function figure(items,caption) {
      const loaded=[];
      for(const item of items) {
        const job=prepare(item);
        const next=queue[positions.get(item)+1];
        if(next && pending.size<2) prepare(next);
        const data=await job;
        pending.delete(item);
        if(data) added++;
        else {
          missing++;
          blocked.push(item);
        }
        loaded.push({item,data,index:missing});
      }
      if(!caption && loaded.every(cell=>!cell.data)) {
        const markers=loaded.map(({item,index})=>(item.diagram?'Diagram ':'Photo ')+index+' · unavailable offline');
        ensure(base*4+12);
        text(markers.join('     /     '),8.5,0,muted);
        return;
      }
      const col=(width-10*(items.length-1))/items.length;
      const capLines=caption ? wrap(pdf,caption.spans,9.5,width).length : 0;
      const trailing=capLines ? capLines*14+9 : 0;
      const cells=loaded.map(({item,data,index})=>{
        const ratio=data ? data.height/data.width : 0;
        const maxHeight=Math.min(capacity*.58,capacity-56-trailing);
        let w=data ? Math.min(col-12,Math.max(60,maxHeight)/ratio,items.length===1 && !item.diagram ? Math.max(180,data.width*.76) : col) : 0;
        const room=bottom-y-trailing-36;
        if(items.length===1 && data && room>0 && w*ratio>room && room>=w*ratio*.76) w=room/ratio;
        const h=ratio*w;
        const caption=data ? item.alt : (item.diagram?'Diagram ':'Photo ')+index+' · unavailable offline';
        const lines=wrap(pdf,[{font:0,text:caption}],8.5,col-14);
        return {w,h,lines,data};
      });
      const rh=Math.max(...cells.map(c=>c.h+c.lines.length*11.5+16));
      ensure(rh+trailing+5);
      cells.forEach(({w,h,lines,data},i)=>{
        const x=margin+i*(col+10);
        pdf.box(x,y,col,rh,panel);
        if(data) pdf.image(data,x+(col-w)/2,y+6,w,h);
        lines.forEach((r,k)=>paint(r,x+7,y+h+15+k*11.5,8.5,muted));
      });
      y+=rh+(capLines ? 3 : 9);
      if(capLines) paragraph({...caption,size:9.5,color:muted});
    }
    page();
    text('CHATGPT CONVERSATION',9,1,teal);
    text(chat.title,23,1);
    text('Exported '+date(chat.exportedAt)+'   /   '+chat.messages.length+(chat.messages.length===1?' message':' messages'),9,0,muted);
    if(chat.partial) text('Some messages may not have loaded in the original chat.',9,1,blue);
    pdf.box(margin,y+3,width,1.6,teal); y+=19;
    let last=performance.now();
    for(let i=0;i<chat.messages.length;i++) {
      const msg=chat.messages[i];
      pending.clear();
      const visuals=new Map((msg.visuals||[]).map(v=>[v.id,v]));
      const body=sanitize(msg.html,visuals);
      const flow=blocks(body,msg.role==='user');
      queue=flow.filter(b=>b.visual).map(b=>b.visual);
      positions=new Map(queue.map((item,i)=>[item,i]));
      if(!flow.length) flow.push({spans:[{text:msg.text,font:0}]});
      // Keep the speaker and brief introduction with the first visual.
      const lead=flow[0]?.visual || (flow[0]?.spans && flow[0].spans.reduce((n,r)=>n+r.text.length,0)<90 && flow[1]?.visual);
      const reserve=lead ? Math.min(capacity,90+width*lead.height/lead.width) : 45+base*3;
      ensure(Math.min(capacity,Math.max(reserve,flow[0]?.level ? headingSpace(flow,0)+42 : 0)));
      if(i && y>top) {pdf.box(margin,y+1,width,.75,line);y+=15;}
      const user=msg.role==='user';
      const label=user?'You':'ChatGPT';
      const labelWidth=pdf.width(label,10,1)+16;
      pdf.box(margin,y,labelWidth,19,user?question:answer);
      pdf.text(label,margin+8,y+13,10,1,user?blue:teal);
      if(settings.timestamps && Number.isFinite(Date.parse(msg.timestamp))) pdf.text(date(msg.timestamp),margin+labelWidth+10,y+13,9,0,muted);
      y+=26;
      for(let k=0;k<flow.length;k++) {
        const b=flow[k];
        if(b.visual) {
          const group=[b.visual];
          const small=v=>v && !v.diagram && v.width<=240;
          while(group.length<3 && small(group[0]) && small(flow[k+1]?.visual)) group.push(flow[++k].visual);
          progress('Preparing visual '+(added+missing+1)+' of '+totalVisuals+'…');
          const caption=captionBlock(flow[k+1]) ? flow[++k] : null;
          await figure(group,caption);
        } else if(b.rows) table(b);
        else if(b.rule) {ensure(12);pdf.box(margin,y+2,width,.65,line);y+=12;}
        else {
          const next=flow[k+1];
          if(b.level || ((next?.rows || next?.visual) && !b.code && !b.marker && b.spans.reduce((n,r)=>n+r.text.length,0)<105)) {
            ensure(Math.min(capacity,headingSpace(flow,k)));
          } else if(next?.spans && b.spans.every(r=>r.font===1 || !r.text.trim()) && !b.marker) {
            ensure(base*5+14);
          }
          paragraph(b);
        }
        if(performance.now()-last>14) {
          progress('Formatting message '+(i+1)+' of '+chat.messages.length+'…');
          await new Promise(resolve=>setTimeout(resolve,0));last=performance.now();
        }
      }
      y+=8;
    }
    if(blocked.length) {
      const entries=blocked.map((item,i)=>(item.diagram?'Diagram ':'Photo ')+(i+1)+'  ·  '+(item.alt||'No caption provided'));
      let needed=base*6+32;
      for(const t of entries) {
        needed+=wrap(pdf,[{font:0,text:t}],base*.86,width).length*base*.86*1.43+6;
        if(needed>capacity) break;
      }
      ensure(Math.min(needed,capacity));
      pdf.box(margin,y+2,width,1,line);y+=14;
      text('Visuals unavailable offline',base*1.2,1,teal);
      text('The captions below come from the original page. Each number matches a missing visual in the chat.',base*.88,0,muted);
      for(const entry of entries) text(entry,base*.86,0,muted);
    }
    pdf.pages.forEach((p,i)=>{
      pdf.current=p;
      pdf.text('Chat to PDF Exporter',margin,pdf.h-18,8,0,muted);
      const label=(i+1)+' / '+pdf.pages.length;
      pdf.text(label,pdf.w-margin-pdf.width(label,8),pdf.h-18,8,0,muted);
    });
    return {file:await pdf.save(),added,missing,pages:pdf.pages.length};
  };
})();
