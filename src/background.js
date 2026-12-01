/*
 * tiny-a11y-extension -- the service worker.
 *
 * Stores the last persona so it can be re-applied, and nothing else. No
 * telemetry, no remote calls, no data leaves the browser.
 */

'use strict';

chrome.runtime.onInstalled.addListener(async () => {
  const state = await chrome.storage.local.get('persona');
  if (!state.persona) {
    await chrome.storage.local.set({ persona: null });
  }
});
