'use strict';

// All deferred scripts share one global scope. Keep popup controls private.
(() => {
  const byId = id => document.getElementById(id);
  const pdfButton = byId('pdf'), markdownButton = byId('md'), choose = byId('choose');
  const master = byId('all'), list = byId('messages'), statusLine = byId('status');
  const dark=byId('dark'), fast=byId('fast');
  let selection;

  function preferences() {
    return {theme:dark.checked?'dark':'light',fast:fast.checked};
  }
  // Independent of paper settings so an open options page cannot undo a switch.
  async function savePreferences() {
    try {
      await chrome.storage.local.set({pdfPreferences:preferences()});
    } catch {
      setStatus('This choice applies now. Chrome could not save it for later.',true);
    }
  }

  function setStatus(text = '', error = false) {
    statusLine.textContent = text;
    statusLine.classList.toggle('error', error);
  }
  function busy(flag) {
    for (const control of [pdfButton, markdownButton, byId('scope'), byId('settings'), master, dark, fast]) control.disabled = flag;
    list.inert = flag;
  }

  async function initialize() {
    const storage = chrome.storage.local;
    await storage.setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'});
    // Clean up abandoned jobs from 1.0.x. New exports stay in memory.
    const cutoff = Date.now() - 10 * 60_000;
    const stale = (await storage.getKeys()).filter(key =>
      key.startsWith('export:') && Number(key.split(':')[1]) < cutoff);
    if (stale.length) await storage.remove(stale);
    const [settings,{pdfPreferences}] = await Promise.all([readSettings(),storage.get('pdfPreferences')]);
    dark.checked=pdfPreferences?.theme!=='light';
    fast.checked=pdfPreferences?.fast!==false;
    byId('summary').textContent = settings.paper + ' · ' + settings.size + ' pt · Local only · v' + chrome.runtime.getManifest().version;
    return settings;
  }

  async function capture() {
    setStatus('Reading the conversation…');
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    if (!tab?.id || !tab.url || !['https://chatgpt.com','https://chat.openai.com'].includes(new URL(tab.url).origin)) {
      throw new Error('Open a conversation on chatgpt.com or chat.openai.com first.');
    }
    let result;
    try {
      const request = () => chrome.tabs.sendMessage(tab.id, {type:'EXTRACT_CHAT'}, {frameId:0});
      result = await request();
      // The content script can load before a restored conversation has mounted.
      if (new URL(tab.url).pathname.includes('/c/')) {
        for (const delay of [350, 700, 1400]) {
          if (result?.error || result?.messages?.length) break;
          setStatus('Waiting for ChatGPT to load the conversation…');
          await new Promise(resolve => setTimeout(resolve, delay));
          result = await request();
        }
      }
    } catch {
      throw new Error('Could not read this tab. Reload ChatGPT after installing or updating the extension, then retry.');
    }
    if (result?.error) throw new Error(result.error);
    if (!result?.messages?.length) throw new Error('No messages detected. If the chat is visible, reload the extension and refresh this ChatGPT tab.');
    const {partial = false, ...chat} = result;
    return {chat, partial, tabId:tab.id};
  }

  function updateCount() {
    const count = list.querySelectorAll('input:checked').length;
    master.checked = count === list.childElementCount;
    master.indeterminate = count > 0 && !master.checked;
    byId('count').textContent = count + ' of ' + list.childElementCount + ' selected';
    if (count && statusLine.textContent === 'Select at least one message.') setStatus();
  }

  async function showPicker() {
    selection = null;
    list.replaceChildren();
    byId('picker').hidden = true;
    setStatus();
    if (!choose.checked) return;
    selection = await capture();
    const fragment = document.createDocumentFragment();
    let i = 0;
    for (const message of selection.chat.messages) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.value = String(i++);
      const text = document.createElement('span');
      text.textContent = i + ' · ' + (message.role === 'user' ? 'You' : 'ChatGPT') + ' — ' + message.text.slice(0,160);
      label.append(input, text);
      fragment.append(label);
      if (i % 100 === 0) await new Promise(resolve => setTimeout(resolve,0));
    }
    list.append(fragment);
    updateCount();
    byId('picker').hidden = false;
    setStatus(selection.partial ? 'Some messages may be missing. Check the list before exporting.' : '');
  }

  async function startExport(format) {
    const result = choose.checked ? selection : await capture();
    if (!result) throw new Error('Switch to Entire chat, then select messages again.');
    const messages = choose.checked
      ? [...list.querySelectorAll('input:checked')].map(input => result.chat.messages[Number(input.value)])
      : result.chat.messages;
    if (!messages.length) throw new Error('Select at least one message.');
    const chat = {...result.chat, messages, exportedAt:new Date().toISOString(),
      partial:result.partial && !choose.checked};
    setStatus('Preparing your download. Keep this popup open…');
    const summary=await exporter.start({format,chat,settings:{...await readSettings(),...preferences()},tabId:result.tabId},setStatus);
    setStatus(summary+(chat.partial ? ' Some turns may not have loaded.' : ''));
  }

  async function run(task) {
    busy(true);
    try { await task(); }
    catch (error) { setStatus(error.message, true); }
    finally { busy(false); }
  }

  dark.addEventListener('change',savePreferences);
  fast.addEventListener('change',savePreferences);
  master.addEventListener('change', () => {
    for (const input of list.querySelectorAll('input')) input.checked = master.checked;
    updateCount();
  });
  list.addEventListener('change', updateCount);
  byId('scope').addEventListener('change', () => run(async () => {
    try { await showPicker(); }
    catch (error) {
      document.querySelector('input[value="all"]').checked = true;
      throw error;
    }
  }));
  pdfButton.addEventListener('click', () => run(() => startExport('pdf')));
  markdownButton.addEventListener('click', () => run(() => startExport('md')));
  byId('settings').addEventListener('click', () => run(() => chrome.runtime.openOptionsPage()));
  run(initialize);
})();
