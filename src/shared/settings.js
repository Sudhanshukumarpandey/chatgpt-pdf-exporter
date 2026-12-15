'use strict';

function normalizeSettings(value) {
  return {
    paper: value?.paper === 'Letter' ? 'Letter' : 'A4',
    size: [10, 11, 12, 14].includes(value?.size) ? value.size : 11,
    timestamps: value?.timestamps === true
  };
}

async function readSettings() {
  return normalizeSettings((await chrome.storage.local.get('settings')).settings);
}
