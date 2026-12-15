'use strict';

// Local PDF 1.7 writer. Content streams contain only operators, numbers and
// hex strings. Never interpolate page-provided text into the PDF syntax.
const PdfDocument = (() => {
  const bytes = s => new TextEncoder().encode(s);
  const hex = (n,w=2) => n.toString(16).padStart(w,'0');
  const byteHex=Array.from({length:256},(_,i)=>hex(i));
  const utf16 = text => text.split('').map(c=>hex(c.charCodeAt(0),4)).join('');
  const number = n => String(Math.round(n * 1000) / 1000);
  const names = ['Helvetica','Helvetica-Bold','Helvetica-Oblique','Helvetica-BoldOblique','Courier'];
  const win = new Map();
  for (let i=32;i<256;i++) {
    const ch=new TextDecoder('windows-1252').decode(Uint8Array.of(i));
    if (ch !== '\ufffd') win.set(ch,i);
  }
  const localFont = ch => /[\u0900-\u097F]/.test(ch)
    ? '80px "Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari", sans-serif'
    : '80px system-ui, "Apple Symbols", "Segoe UI Symbol", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  const graphemes = new Intl.Segmenter(undefined, {granularity:'grapheme'});
  function* chars(text) {
    if (/^[\x20-\x7e]*$/.test(text)) { yield* text; return; }
    for (const part of graphemes.segment(text)) yield part.segment;
  }
  const ref = id => id+' 0 R';
  class PDF {
    constructor(paper,title) {
      [this.w,this.h] = paper==='Letter' ? [612,792] : [595.276,841.89];
      this.objects=[null,null,null];
      this.pages=[];
      this.info=this.add('<< /Title <feff'+utf16(title)+'> /Creator (Chat to PDF Exporter) >>');
      this.fonts=names.map(name=>this.add('<< /Type /Font /Subtype /Type1 /BaseFont /'+name+' /Encoding /WinAnsiEncoding >>'));
      this.glyphs=new Map();
      this.extra=[];
      this.measure = document.createElement('canvas').getContext('2d');

    }
    add(value) { this.objects.push(value); return this.objects.length-1; }
    stream(dict, data) {
      if(typeof data==='string') data=bytes(data);
      return this.add(new Blob(['<< '+dict+' /Length '+data.byteLength+' >>\nstream\n',data,'\nendstream']));
    }
    page() {
      this.current={ops:[],images:[],links:[]};
      this.pages.push(this.current);
    }
    box(x,y,w,h,color) {
      this.current.ops.push(color+' rg '+[x,this.h-y-h,w,h].map(number).join(' ')+' re f');
    }
    // Type 3 glyphs keep non-WinAnsi text selectable through a ToUnicode map.
    // Chrome supplies the local fonts and shapes each grapheme as a unit.
    glyph(ch) {
      let glyph=this.glyphs.get(ch);
      if (glyph) return glyph;
      let group=this.extra.at(-1);
      if(!group || group.length>=240) {
        group=[];
        this.extra.push(group);
        this.fonts.push(this.add(null));
      }
      this.measure.font=localFont(ch);
      const width=Math.max(1,Math.round(this.measure.measureText(ch).width*12.5));
      glyph={ch,width,font:this.fonts.length-1,code:group.length+1};
      group.push(glyph);
      this.glyphs.set(ch,glyph);
      return glyph;
    }
    async finishFont(group,i) {
      const procs=[],mapping=[],enc=[],widths=[];
      const canvas=document.createElement('canvas');
      let last=performance.now();
      for(const {ch,width,code} of group) {
        if(performance.now()-last>12) {
          await new Promise(resolve=>setTimeout(resolve,0));
          last=performance.now();
        }
        const name='/g'+code;
        const w=canvas.width=Math.ceil(width*.08)+24,h=canvas.height=132;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.font=localFont(ch);
        ctx.fillText(ch,12,94);
        const rgba=ctx.getImageData(0,0,w,h).data;
        const mask=new Uint8Array(Math.ceil(w/8)*h);
        for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
          if(rgba[4*(y*w+x)+3]>80) mask[y*Math.ceil(w/8)+(x>>3)]|=128>>(x&7);
        }
        let bits='';
        for(const value of mask) bits+=byteHex[value];
        const proc=this.stream('',width+' 0 d0\nq '+number(w*12.5)+' 0 0 1650 -150 -475 cm\n'+
          'BI /W '+w+' /H '+h+' /IM true /BPC 1 /D [1 0] /F /AHx ID\n'+bits+'>\nEI\nQ');
        enc.push(name); procs.push(name+' '+ref(proc)); widths.push(width);
        mapping.push('<'+hex(code)+'> <'+utf16(ch)+'>');
      }
      let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'+
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'+
        '/CMapName /LocalUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n';
      while(mapping.length) {
        const part=mapping.splice(0,100);
        cmap+=part.length+' beginbfchar\n'+part.join('\n')+'\nendbfchar\n';
      }
      const map=this.stream('',cmap+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
      this.objects[this.fonts[i+names.length]]='<< /Type /Font /Subtype /Type3 /FontBBox [-200 -500 4000 1250] '+
        '/FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << '+procs.join(' ')+' >> '+
        '/Encoding << /Type /Encoding /Differences [1 '+enc.join(' ')+'] >> /FirstChar 1 /LastChar '+group.length+
        ' /Widths ['+widths.join(' ')+'] /Resources << >> /ToUnicode '+ref(map)+' >>';
    }
    units(ch,font) {
      const c=win.get(ch);
      if(c===undefined) return this.glyph(ch).width;
      return font===4 ? 600 : pdfWidths[font&1][c-32];
    }
    width(text,size,font=0) {
      let units=0;
      for(const ch of chars(text)) units+=this.units(ch,font);
      return units*size/1000;
    }
    text(text,x,y,size,font=0,color='0.09 0.16 0.16',url) {
      const start=x;
      let current=-1,run='',units=0;
      const flush=()=>{
        if(!run) return;
        this.current.ops.push('BT '+color+' rg /F'+current+' '+number(size)+' Tf '+number(x)+' '+number(this.h-y)+' Td <'+run+'> Tj ET');
        x+=units*size/1000;
        run=''; units=0;
      };
      for(const ch of chars(text)) {
        const c=win.get(ch);
        const alt=c===undefined ? this.glyph(ch) : null;
        const f=alt?.font??font;
        if(f!==current) { flush(); current=f; }
        run+=byteHex[alt?.code??c];
        units+=this.units(ch,font);
      }
      flush();
      if(url && /^https?:\/\//i.test(url) && url.length<4096) {
        const rect=[start,this.h-y-2,x,this.h-y+size].map(number).join(' ');
        const target=Array.from(bytes(url),n=>hex(n)).join('');
        this.current.links.push(this.add('<< /Type /Annot /Subtype /Link /Rect ['+rect+'] /Border [0 0 0] /A << /S /URI /URI <'+target+'> >> >>'));
      }
    }
    image(data,x,y,w,h) {
      const id=this.stream('/Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Width '+
        data.width+' /Height '+data.height,data.bytes);
      this.current.images.push(id);
      this.current.ops.push('q '+[w,0,0,h,x,this.h-y-h].map(number).join(' ')+' cm /I'+id+' Do Q');
    }
    async save() {
      for(let i=0;i<this.extra.length;i++) {
        await this.finishFont(this.extra[i],i);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      const fonts=this.add('<< '+this.fonts.map((id,i)=>'/F'+i+' '+ref(id)).join(' ')+' >>');
      const kids=this.pages.map(({ops,images,links})=>{
        const content=this.stream('',ops.join('\n'));
        const assets=images.map(id=>'/I'+id+' '+ref(id)).join(' ');
        return ref(this.add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+this.w+' '+this.h+'] '+
          '/Resources << /Font '+ref(fonts)+' /XObject << '+assets+' >> >> /Contents '+ref(content)+
          ' /Annots ['+links.map(ref).join(' ')+'] >>'));
      });
      this.objects[1]='<< /Type /Catalog /Pages 2 0 R >>';
      this.objects[2]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+kids.length+' >>';
      const parts=[new Blob(['%PDF-1.7\n%',new Uint8Array([226,227,207,211]),'\n'])];
      let offset=parts[0].size,table='xref\n0 '+this.objects.length+'\n0000000000 65535 f \n';
      for(let i=1;i<this.objects.length;i++) {
        const item=new Blob([i+' 0 obj\n',this.objects[i],'\nendobj\n']);
        table+=String(offset).padStart(10,'0')+' 00000 n \n';
        parts.push(item);
        offset+=item.size;
      }
      parts.push(table+'trailer\n<< /Size '+this.objects.length+' /Root 1 0 R /Info '+ref(this.info)+' >>\nstartxref\n'+offset+'\n%%EOF\n');
      return new Blob(parts,{type:'application/pdf'});
    }
  }
  PDF.chars=chars;
  return PDF;
})();
