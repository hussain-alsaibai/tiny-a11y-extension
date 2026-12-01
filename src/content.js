/*
 * tiny-a11y-extension -- the content script.
 *
 * Runs in the page. Applies the selected persona's filters and styles, and
 * marks the defects it found so the stylesheet can highlight them.
 *
 * The page is left exactly as it was when the persona is switched off. The
 * undo path is the whole product: a tool that cannot be turned off is a
 * tool nobody installs twice.
 */

'use strict';

(function () {
  const STYLE_ID = 'tiny-a11y-style';
  const FILTER_ID = 'tiny-a11y-filter';
  let active = null;

  function removeNode(id) {
    const node = document.getElementById(id);
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }

  function clearAll() {
    removeNode(STYLE_ID);
    removeNode(FILTER_ID);
    for (const el of document.querySelectorAll('[data-a11y-tiny-rule]')) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.startsWith('data-a11y-tiny-')) el.removeAttribute(attr.name);
      }
    }
    active = null;
  }

  function apply(persona) {
    clearAll();
    active = persona.id;

    // detect() marks the elements it finds
    const findings = detect(document);

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = persona.style;
    document.documentElement.appendChild(style);

    // filters: hide what this persona cannot use
    const hidden = [];
    for (const selector of persona.filters || []) {
      let matches = [];
      try {
        matches = Array.from(document.querySelectorAll(selector));
      } catch (e) {
        continue;
      }
      for (const el of matches) {
        if (hidden.indexOf(el) === -1) hidden.push(el);
      }
    }
    if (hidden.length) {
      const filterStyle = document.createElement('style');
      filterStyle.id = FILTER_ID;
      filterStyle.textContent = hidden
        .map((el) => {
          const id = el.id ? '#' + CSS.escape(el.id) : el.tagName.toLowerCase() + '[data-tiny-hide]';
          return id + ' { display: none !important; }';
        })
        .join('\n');
      document.documentElement.appendChild(filterStyle);
    }

    return findings;
  }

  // Messages from the popup
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;
    if (message.type === 'apply-persona') {
      const findings = apply(message.persona);
      sendResponse({ ok: true, findings, persona: message.persona.id });
      return true;
    }
    if (message.type === 'clear') {
      clearAll();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === 'detect-only') {
      sendResponse({ ok: true, findings: detect(document) });
      return true;
    }
    if (message.type === 'state') {
      sendResponse({ ok: true, persona: active });
      return true;
    }
    return false;
  });

  // A persona must not survive a navigation - the page underneath changed.
  window.addEventListener('pageshow', () => {
    if (active) clearAll();
  });
})();
