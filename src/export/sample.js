'use strict';

// Manual test page. Never opened by the normal popup workflow.
const sampleButton=document.getElementById('sample');
sampleButton.addEventListener('click',async()=>{
  const notice=document.getElementById('status');
  sampleButton.disabled=true;
  try {
    const visual={id:'router',width:620,height:155,diagram:true,alt:'One network hop'};
    const svg=document.querySelector('svg');
    const source='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
    const messages=Array.from(document.querySelectorAll('article'),article=>{
      const body=article.querySelector('.body').cloneNode(true);
      const image=body.querySelector('svg');
      if(image) {
        const slot=document.createElement('chat-visual');
        slot.textContent=visual.id;
        image.replaceWith(slot);
      }
      return {role:article.className,html:body.innerHTML,text:body.textContent,visuals:image?[visual]:[]};
    });
    const chat={messages,title:document.querySelector('h1').textContent,exportedAt:new Date().toISOString()};
    const settings={...normalizeSettings(),theme:document.getElementById('dark').checked?'dark':'light',fast:true};
    const result=await composePDF(chat,settings,item=>exporter.decode(source,item,settings));
    exporter.download(result.file,chat.title,'pdf');
    notice.textContent=result.added===1?'Sample PDF requested with one diagram.':'Sample PDF requested. Diagram unavailable.';
  } catch(error) { notice.textContent=error.message; }
  finally { sampleButton.disabled=false; }
});
