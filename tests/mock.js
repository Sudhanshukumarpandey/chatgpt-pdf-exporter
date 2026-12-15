'use strict';

// The standalone fixture only simulates the extension message boundary.
const testing = {listener:null};
globalThis.chrome ??= {};
Object.assign(globalThis.chrome, {
  runtime: {id:'test', onMessage:{addListener(fn) { testing.listener = fn; }}},
  tabs: {sendMessage: (tabId, message) => new Promise(resolve => testing.listener(message,{id:'test'},resolve))}
});
