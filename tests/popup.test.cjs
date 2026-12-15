// Run with Node 18+ using node --test tests/popup.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync, existsSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const root = path.resolve(__dirname,'..');
const read = name => readFileSync(path.join(root,name),'utf8');

async function popup(initial = {}) {
  const controls = {};
  function control() {
    return {append(){},replaceChildren(){},addEventListener(type, fn) { this[type] = fn; }, classList:{toggle(){}},
      querySelectorAll() { return [{value:'1'}]; }};
  }
  const manifest = JSON.parse(read('manifest.json'));
  const markup = read(manifest.action.default_popup);
  const document = {
    createDocumentFragment:control, createElement:control,
    getElementById(id) {
      assert.ok(markup.includes('id="'+id+'"'), 'missing popup control '+id);
      return controls[id] ??= control();
    }
  };
  const store = {...initial,settings:{paper:'Letter',size:12,timestamps:false}};
  const tabs = [];
  const jobs = [];
  const exporter={async start(job){jobs.push(job);return "Downloaded";}};
  const chrome = {
    runtime:{getManifest:()=>manifest,getURL: relative => 'chrome-extension://test/'+relative},
    storage:{local:{
      async setAccessLevel(config) { assert.equal(config.accessLevel,'TRUSTED_CONTEXTS'); },
      async getKeys() { return Object.keys(store); },
      async set(obj) { Object.assign(store, obj); },
      async get(key) { return {[key]:store[key]}; },
      async remove(keys) { for (const k of [keys].flat()) delete store[k]; }
    }},
    tabs:{
      async query() { return [{id:4,url:'https://chatgpt.com/c/example'}]; },
      async sendMessage(id, msg, options) {
        assert.equal(id,4);
        assert.equal(msg.type,'EXTRACT_CHAT');
        assert.equal(options.frameId,0);
        return {title:'Routes',messages:[
          {role:'user',text:'excluded',html:'excluded'},
          {role:'assistant',text:'included',html:'included'}
        ],partial:false};
      },
      async create(tab) { tabs.push(tab); }
    }
  };
  const context = vm.createContext({URL,chrome,document,TextEncoder,TextDecoder,
    setTimeout:fn=>fn(),crypto:{randomUUID},status:'browser value'});
  // Load the real scripts in one realm, exactly as classic deferred scripts run.
  const scripts = [...markup.matchAll(/<script[^>]* src="([^"]+)"/g)];
  for (const [,url] of scripts) {
    const filename = path.normalize(path.join(path.dirname(manifest.action.default_popup),url));
    vm.runInContext(read(filename),context,{filename});
  }
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(vm.runInContext('typeof markdown.article',context),'function');
  assert.equal(vm.runInContext('typeof exporter.start',context),'function');
  // Substitute the download boundary only after the real popup has started.
  vm.runInContext('exporter',context).start=exporter.start;
  return {controls,chrome,store,tabs,jobs,context};
}

test('the complete popup starts and both real click handlers dispatch',async()=>{
  const {controls,jobs,context}=await popup();
  assert.equal(context.status,'browser value');
  assert.ok(controls.summary.textContent.endsWith('v'+JSON.parse(read('manifest.json')).version));
  assert.equal(controls.pdf.disabled,false);
  await controls.pdf.click();
  await controls.md.click();
  assert.deepEqual(jobs.map(j=>j.format),['pdf','md']);
  assert.equal(controls.status.textContent,'Downloaded');
});

test('manifest grants only the requested permissions and files exist', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.manifest_version,3);
  assert.deepEqual(m.permissions,['storage']);
  assert.deepEqual(m.host_permissions,['https://chatgpt.com/*','https://chat.openai.com/*']);
  assert.deepEqual(m.content_scripts[0].matches,m.host_permissions);
  assert.match(m.content_security_policy.extension_pages,/connect-src 'none'/);
  assert.doesNotMatch(m.content_security_policy.extension_pages,/unsafe-|https?:/);
  for (const file of [...Object.values(m.icons),m.options_page,m.action.default_popup,...m.content_scripts[0].js,'src/export/export.html']) {
    assert.ok(existsSync(path.join(root,file)),file);
    if (!file.endsWith('.html')) continue;
    const html = read(file);
    assert.doesNotMatch(html,/<script(?![^>]*src=)|<style| on\w+=/i);
    for (const [,url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(existsSync(path.resolve(root,path.dirname(file),url)),url);
    }
  }
});

test('rejects hidden URLs, lookalike hosts and non-HTTPS tabs', async () => {
  const p = await popup();
  for (const url of [undefined,'https://chatgpt.com.example.org','http://chatgpt.com']) {
    p.chrome.tabs.query = async () => [{id:4,url}];
    await p.controls.pdf.click();
    assert.match(p.controls.status.textContent,/Open a conversation/);
  }
});

test('old ChatGPT domain, selected subset and local settings', async () => {
  const p = await popup();
  p.chrome.tabs.query = async () => [{id:4,url:'https://chat.openai.com/c/example'}];
  p.controls.choose.checked = true;
  await p.controls.scope.change();
  await p.controls.md.click();
  const job = p.jobs[0];
  assert.equal(job.format,'md');
  assert.equal(job.settings.paper,'Letter');
  assert.equal(job.chat.messages.length,1);
  assert.equal(job.chat.messages[0].text,'included');
  assert.ok(!JSON.stringify(job).includes('excluded'));
  assert.equal(p.tabs.length,0);
});

test('empty, reloading and in-progress chats have different errors', async () => {
  const p = await popup();
  p.chrome.tabs.sendMessage = async () => ({messages:[]});
  await p.controls.pdf.click();
  assert.match(p.controls.status.textContent,/No messages/);
  p.chrome.tabs.sendMessage = async () => { throw Error('no receiver'); };
  await p.controls.pdf.click();
  assert.match(p.controls.status.textContent,/Reload ChatGPT/);
  p.chrome.tabs.sendMessage = async () => ({error:'Wait for ChatGPT'});
  await p.controls.pdf.click();
  assert.match(p.controls.status.textContent,/Wait for ChatGPT/);
});

test('direct PDF creates no preview tab or stored chat',async()=>{
  const p=await popup();
  await p.controls.pdf.click();
  assert.equal(p.tabs.length,0);
  assert.equal(p.jobs[0].format,'pdf');
  assert.equal(p.jobs[0].tabId,4);
  assert.deepEqual(Object.keys(p.store),['settings']);
  for(const f of ['src/popup/popup.js','src/export/export.js','src/export/layout.js','src/content/extractor.js']){
    assert.doesNotMatch(read(f),/window\.print|tabs\.create|\bfetch\(|XMLHttpRequest/);
  }
});
test('old export jobs removed without clearing settings',async()=>{
  const old = 'export:'+(Date.now()-700000)+':'+randomUUID();
  const p=await popup({[old]:{}});
  assert.deepEqual(Object.keys(p.store),['settings']);
});

test('a restored chat can finish loading after the first request', async () => {
  const p = await popup();
  const original = p.chrome.tabs.sendMessage;
  let requests = 0;
  p.chrome.tabs.sendMessage = (...args) => ++requests < 3 ? {messages:[]} : original(...args);
  await p.controls.pdf.click();
  assert.equal(requests,3);
  assert.equal(p.jobs[0].chat.messages.length,2);
});

test('download creates exactly one local PDF link without opening a print window',async()=>{
  const events=[];
  let link;
  const document={body:{append(el){link=el;}},createElement(tag){
    assert.equal(tag,'a');
    return {click(){ events.push(this.download); }, remove(){events.push('removed');}};
  }};
  const context=vm.createContext({document, URL, setTimeout:fn=>fn(), file:new Blob(['%PDF-1.7'])});
  vm.runInContext(read('src/export/export.js'),context);
  vm.runInContext("exporter.download(file,'AI: notes / diagrams','pdf')",context);
  assert.deepEqual(events,['AI- notes - diagrams.pdf','removed']);
  assert.match(link.href,/^blob:/);
});

test('dark pages and fast images default on, and choices persist independently of paper settings',async()=>{
  const p=await popup();
  await p.controls.pdf.click();
  assert.equal(p.jobs[0].settings.theme,'dark');
  assert.equal(p.jobs[0].settings.fast,true);
  p.controls.dark.checked=false;
  await p.controls.dark.change();
  assert.equal(p.store.pdfPreferences.theme,'light');
  assert.equal(p.store.pdfPreferences.fast,true);
  p.controls.fast.checked=false;
  await p.controls.fast.change();
  assert.equal(p.store.settings.size,12);
  const next=await popup({pdfPreferences:p.store.pdfPreferences});
  assert.equal(next.controls.dark.checked,false);
  assert.equal(next.controls.fast.checked,false);
  await next.controls.pdf.click();
  assert.equal(next.jobs[0].settings.theme,'light');
  assert.equal(next.jobs[0].settings.fast,false);
});

test('a preference write error still permits a dark export', async()=>{
  const p=await popup({pdfPreferences:{theme:'light',fast:false}});
  p.chrome.storage.local.set=async()=>{throw Error('storage failure');};
  p.controls.dark.checked=true;
  await p.controls.dark.change();
  assert.match(p.controls.status.textContent,/could not save/);
  await p.controls.pdf.click();
  assert.equal(p.jobs[0].settings.theme,'dark');
  assert.equal(p.jobs[0].settings.fast,false);
});
