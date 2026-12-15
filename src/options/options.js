'use strict';

const paper = document.getElementById('paper');
const size = document.getElementById('size');
const timestamps = document.getElementById('timestamps');
const save = document.getElementById('save');
const feedback = document.getElementById('status');

readSettings().then(settings => {
  paper.value = settings.paper;
  size.value = String(settings.size);
  timestamps.checked = settings.timestamps;
  save.disabled = false;
}).catch(() => { feedback.textContent = 'Could not load settings. Reopen this page.'; });

document.addEventListener('change', () => { feedback.textContent = ''; });
save.addEventListener('click', async () => {
  save.disabled = true;
  try {
    const settings = normalizeSettings({paper:paper.value, size:Number(size.value), timestamps:timestamps.checked});
    await chrome.storage.local.set({settings});
    feedback.textContent = 'Saved on this device.';
  } catch {
    feedback.textContent = 'Could not save settings. Please try again.';
  } finally { save.disabled = false; }
});
