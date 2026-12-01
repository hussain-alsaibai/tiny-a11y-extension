/*
 * tiny-a11y-extension -- the popup.
 *
 * Lists the personas, sends the chosen one to the page, and renders what
 * that person cannot do. The consequence is the headline; the rule id is
 * the footnote.
 */

'use strict';

(async function () {
  const personasEl = document.getElementById('personas');
  const summaryEl = document.getElementById('summary');
  const findingsEl = document.getElementById('findings');
  const listEl = document.getElementById('finding-list');
  const clearBtn = document.getElementById('clear');

  let tab = null;
  try {
    tab = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = tab && tab[0];
  } catch (e) {
    tab = null;
  }

  function send(message) {
    return new Promise((resolve) => {
      if (!tab) return resolve(null);
      try {
        chrome.tabs.sendMessage(tab.id, message, (response) => {
          if (chrome.runtime.lastError) return resolve(null);
          resolve(response);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  // render the persona buttons
  for (const persona of PERSONAS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'persona';
    button.dataset.persona = persona.id;
    button.setAttribute('aria-pressed', 'false');

    const name = document.createElement('span');
    name.className = 'persona-name';
    name.textContent = persona.name;

    const summary = document.createElement('span');
    summary.className = 'persona-summary';
    summary.textContent = persona.summary;

    const note = document.createElement('span');
    note.className = 'persona-note';
    note.textContent = persona.note;

    button.append(name, summary, note);
    button.addEventListener('click', () => choose(persona, button));
    personasEl.appendChild(button);
  }

  async function choose(persona, button) {
    const response = await send({ type: 'apply-persona', persona });
    if (!response || !response.ok) {
      summaryEl.textContent = 'Could not reach this page. Chrome extensions cannot script chrome:// pages, the web store, or a PDF viewer.';
      return;
    }
    for (const other of personasEl.querySelectorAll('.persona')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    const findings = response.findings || [];
    const blockers = findings.filter((f) => f.severity === 'blocker').length;
    summaryEl.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = persona.name;
    summaryEl.append(strong);
    summaryEl.append(document.createTextNode(
      ' is now using this page. ' +
      (findings.length
        ? findings.length + ' thing' + (findings.length === 1 ? '' : 's') + ' break for them' +
          (blockers ? ', ' + blockers + ' of which stop the task entirely' : '') + '.'
        : 'Nothing obvious broke for them on this page.')
    ));
    renderFindings(findings);
  }

  function renderFindings(findings) {
    listEl.innerHTML = '';
    if (!findings.length) {
      findingsEl.hidden = true;
      return;
    }
    findingsEl.hidden = false;
    const order = { blocker: 0, serious: 1, moderate: 2, minor: 3 };
    findings.sort((a, b) => (order[a.severity] || 9) - (order[b.severity] || 9));
    for (const finding of findings) {
      const li = document.createElement('li');
      li.className = 'finding sev-' + finding.severity;

      const sev = document.createElement('span');
      sev.className = 'sev';
      sev.textContent = finding.severity;

      const consequence = document.createElement('p');
      consequence.className = 'consequence';
      consequence.textContent = finding.consequence;

      const what = document.createElement('p');
      what.className = 'what';
      what.textContent = finding.message;

      const fix = document.createElement('p');
      fix.className = 'fix';
      fix.textContent = finding.fix;

      const rule = document.createElement('code');
      rule.className = 'rule';
      rule.textContent = finding.rule + (finding.wcag ? ' / ' + finding.wcag : '');

      li.append(sev, consequence, what, fix, rule);
      listEl.appendChild(li);
    }
  }

  clearBtn.addEventListener('click', async () => {
    await send({ type: 'clear' });
    for (const other of personasEl.querySelectorAll('.persona')) {
      other.setAttribute('aria-pressed', 'false');
    }
    summaryEl.textContent = 'Turned off. The page is exactly as it was.';
    findingsEl.hidden = true;
  });
})();
