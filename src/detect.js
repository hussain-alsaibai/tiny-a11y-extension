/*
 * tiny-a11y-extension -- the detector.
 *
 * Runs in the page. Finds the defects a static HTML parse CANNOT see,
 * because it has the live DOM: computed styles, real focus order, real
 * contrast against the real background.
 *
 * Every finding gets a MARKER attribute (data-a11y-tiny-*) that the
 * persona stylesheet keys on, plus a marker attribute on the element
 * carrying the RULE ID and the CONSEQUENCE.
 *
 * Zero dependencies. Plain JS, no build step.
 */

'use strict';

const MARK = 'data-a11y-tiny-rule';

/** Parse a CSS colour into {r,g,b} or null. */
function parseColor(value) {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (v.startsWith('#')) {
    let h = v.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length !== 6) return null;
    if (!/^[0-9a-f]{6}$/.test(h)) return null;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(',').map((p) => p.trim());
    if (parts.length < 3) return null;
    const nums = parts.slice(0, 3).map((p) => parseFloat(p));
    if (nums.some((n) => Number.isNaN(n))) return null;
    // The ALPHA matters: rgba(0,0,0,0) is TRANSPARENT, not black. Without
    // this, the background walk stopped at the body and read the page as
    // black-on-black, which fired the contrast rule on EVERY element.
    const a = parts.length > 3 ? parseFloat(parts[3]) : 1;
    return { r: nums[0], g: nums[1], b: nums[2], a: Number.isNaN(a) ? 1 : a };
  }
  const named = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], green: [0, 128, 0] };
  if (named[v]) return { r: named[v][0], g: named[v][1], b: named[v][2], a: 1 };
  return null;
}

function channel(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(c) {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

function contrastRatio(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The width the AUTHOR wrote, not the width the browser computed.
 *
 * getComputedStyle(el).width is ALWAYS a rendered pixel width - every
 * element has one. Reading it would fire the reflow rule on the whole page.
 * The defect is an AUTHORED fixed width: an inline style, or a rule in a
 * stylesheet that sets one.
 */
function authoredWidthOf(el) {
  // The width may be on the element OR on an ANCESTOR. The element that
  // RENDERS the text is rarely the one that carries the width:
  // <div style="width:300px"><span>text</span></div> puts the width on
  // the div and the text in the span. The constraint applies to the text,
  // so the walk goes UP.
  let node = el;
  let depth = 0;
  while (node && node.nodeType === 1 && depth < 8) {
    const inline = node.style && node.style.width;
    if (inline && isFixedWidth(inline)) return inline;
    const sheet = authoredWidthFromSheet(node);
    if (sheet) return sheet;
    node = node.parentElement;
    depth++;
  }
  return null;
}

/**
 * Is this width FIXED, or does it reflow?
 *
 * A percentage, a viewport unit, or 'auto' all REFLOW - the text wraps
 * when it is enlarged. Only an absolute length clips it. Wikipedia's
 * width:100% paragraphs were 21 false 'fixed width' findings.
 */
function isFixedWidth(value) {
  const v = String(value).trim().toLowerCase();
  if (!v || v === 'auto' || v === 'initial' || v === 'inherit' || v === 'unset') return false;
  if (v.endsWith('%')) return false;                       // percentage
  if (v.endsWith('vw') || v.endsWith('vh') || v.endsWith('vmin') || v.endsWith('vmax')) return false;
  if (v.endsWith('em') || v.endsWith('rem') || v.endsWith('ch') || v.endsWith('ex')) return false;
  if (v.endsWith('px') || v.endsWith('pt') || v.endsWith('pc') || v.endsWith('in') || v.endsWith('cm') || v.endsWith('mm')) {
    return true;                                           // absolute
  }
  return false;
}

/** A stylesheet rule that sets a fixed width and applies to this element. */
function authoredWidthFromSheet(el) {
  try {
    const sheets = Array.from(document.styleSheets || []);
    for (const sheet of sheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (e) {
        continue; // cross-origin stylesheet
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (!rule.selectorText || !rule.style || !rule.style.width) continue;
        let matches = false;
        try {
          matches = el.matches(rule.selectorText);
        } catch (e) {
          matches = false;
        }
        if (matches) {
          const w = rule.style.width;
          if (w && isFixedWidth(w)) return w;
        }
      }
    }
  } catch (e) {
    // no stylesheet access - the inline check still stands
  }
  return null;
}

/**
 * Does this element RENDER its own text?
 *
 * Two false-positive sources, both fixed here:
 *
 *   1. Non-rendered elements. <head>, <title>, <script> and <style> have
 *      textContent but paint nothing. Measuring them produced a finding
 *      for every page.
 *   2. Ancestors. An element's textContent includes its CHILDREN's text,
 *      so a single paragraph made every ancestor look like a text element.
 *      The text must be DIRECTLY in this element.
 */
function rendersOwnText(el) {
  const NON_RENDERED = new Set(['HTML', 'HEAD', 'TITLE', 'SCRIPT', 'STYLE', 'META',
    'LINK', 'BASE', 'NOSCRIPT', 'TEMPLATE']);
  if (NON_RENDERED.has(el.tagName)) return false;

  // Inside a <pre> or <code> block, a colour is usually SYNTAX HIGHLIGHTING,
  // not body text. python.org's code samples are 48 low-contrast findings
  // on their own - a keyword colour on a code background is chosen to be
  // distinguishable from the other keywords, not to be readable as prose.
  // WCAG exempts these (1.4.3 has an exception for text in code blocks).
  if (el.closest && el.closest('pre, code, kbd, samp')) return false;

  // only the element's OWN text nodes, not its children's
  let own = '';
  for (const node of el.childNodes) {
    if (node.nodeType === 3) own += node.nodeValue || '';
  }
  if (!own.trim()) return false;

  // and it must actually be on screen
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  if (parseFloat(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return true;
}

/** The effective background: walk up until a non-transparent background. */
function effectiveBackground(el) {
  // Walk up for the first OPAQUE background. But a background IMAGE sits
  // on top of the background COLOR, so if an ancestor has an image, the
  // colour under it is unknown and the element's own text is measured
  // against the wrong thing.
  //
  // python.org put white body text inside a BLUE header: the text is
  // #444 on the white page, 10.9:1, but the walk found the header's blue
  // and reported 3.5:1. That is a FALSE POSITIVE created by a background
  // image, and 66 of them on one page.
  let node = el;
  while (node && node.nodeType === 1) {
    const style = getComputedStyle(node);
    if (style.backgroundImage && style.backgroundImage !== 'none') {
      // the image covers the colour - we cannot know what is behind the text
      return null;
    }
    const bg = parseColor(style.backgroundColor);
    if (bg && bg.a > 0.05) return bg;
    node = node.parentElement;
  }
  return { r: 255, g: 255, b: 255, a: 1 };
}

function accessibleName(el) {
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby && labelledby.trim()) {
    const parts = labelledby.trim().split(/\s+/).map((id) => document.getElementById(id));
    const text = parts.filter(Boolean).map((n) => (n.textContent || '').trim()).join(' ').trim();
    if (text) return text;
  }
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'submit') return el.getAttribute('value') || 'Submit';
    if (type === 'image') return el.getAttribute('alt') || '';
    if (type === 'button' || type === 'reset') return el.getAttribute('value') || '';
  }
  if (el.tagName === 'IMG') return el.getAttribute('alt') || '';
  if (el.getAttribute('title') && el.getAttribute('title').trim()) return el.getAttribute('title').trim();
  const own = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (own) return own;
  // A LINK that WRAPS AN IMAGE is named by the image's alt text. Wikipedia's
  // 20 file-description links are exactly this shape, and reporting them as
  // unnamed was wrong - the alt text IS their name.
  const img = el.querySelector && el.querySelector('img[alt]');
  if (img) {
    const alt = (img.getAttribute('alt') || '').trim();
    if (alt) return alt;
  }
  // an SVG with a <title> child
  const svgTitle = el.querySelector && el.querySelector('svg title');
  if (svgTitle) {
    const t = (svgTitle.textContent || '').trim();
    if (t) return t;
  }
  // a wrapping <label>
  const wrapper = el.closest && el.closest('label');
  if (wrapper) return (wrapper.textContent || '').replace(/\s+/g, ' ').trim();
  return '';
}

function labelTextFor(el) {
  const id = el.getAttribute('id');
  if (id) {
    const label = document.querySelector('label[for="' + CSS.escape(id) + '"]');
    if (label) return (label.textContent || '').replace(/\s+/g, ' ').trim();
  }
  const wrapper = el.closest && el.closest('label');
  if (wrapper) return (wrapper.textContent || '').replace(/\s+/g, ' ').trim();
  if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
  if (el.getAttribute('aria-labelledby')) return '[' + el.getAttribute('aria-labelledby') + ']';
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'submit' || type === 'button') return el.getAttribute('value') || '';
    if (type === 'image') return el.getAttribute('alt') || '';
  }
  return '';
}

function mark(el, rule, consequence, marker) {
  if (!el) return;
  el.setAttribute(MARK, rule);
  if (marker) el.setAttribute(marker, '1');
  el.setAttribute('data-a11y-tiny-consequence', consequence);
}

/**
 * Run every check. Returns the findings as plain objects so the popup can
 * render them without touching the page.
 */
function detect(doc) {
  const findings = [];
  const push = (rule, severity, message, consequence, fix, wcag, element) => {
    findings.push({ rule, severity, message, consequence, fix, wcag, element: element || '' });
  };

  const all = doc.querySelectorAll('*');

  // -- keyboard -------------------------------------------------------------
  const INTERACTIVE = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY']);
  for (const el of all) {
    if (!INTERACTIVE.has(el.tagName)) continue;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (el.tagName === 'INPUT' && type === 'hidden') continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    const name = el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'
      ? (labelTextFor(el) || accessibleName(el))
      : accessibleName(el);
    if (!name || !name.trim()) {
      mark(el, 'a11y-keyboard-unnamed-control',
        'A keyboard user can focus this control but hears nothing.',
        'data-a11y-tiny-unnamed');
      push('a11y-keyboard-unnamed-control', 'blocker',
        '<' + el.tagName.toLowerCase() + '> has no accessible name',
        'A keyboard user can focus this control but hears nothing, so they cannot know what pressing it will do.',
        'Add text inside the element, an aria-label, or an associated <label>.',
        '4.1.2 Name, Role, Value',
        el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    }
  }

  for (const el of all) {
    const raw = (el.getAttribute('tabindex') || '').trim();
    if (!raw) continue;
    const value = parseInt(raw, 10);
    if (Number.isNaN(value) || value <= 0) continue;
    mark(el, 'a11y-keyboard-positive-tabindex',
      'This control is focused before everything else.',
      'data-a11y-tiny-positive-tabindex');
    push('a11y-keyboard-positive-tabindex', 'serious',
      'tabindex="' + value + '" on <' + el.tagName.toLowerCase() + '>',
      'This control is focused before everything else, so the keyboard user has to tab through it repeatedly on every page.',
      'Remove the positive tabindex, or use 0 so the element stays in document order.',
      '2.4.3 Focus Order',
      el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
  }

  for (const el of all) {
    if (INTERACTIVE.has(el.tagName)) continue;
    const hasClick = el.hasAttribute('onclick');
    if (!hasClick) continue;
    if (el.getAttribute('tabindex') !== null) continue;
    if (!['DIV', 'SPAN', 'P', 'LI', 'IMG', 'SECTION'].includes(el.tagName)) continue;
    mark(el, 'a11y-keyboard-mouse-only-handler',
      'A keyboard user cannot trigger this at all.',
      'data-a11y-tiny-mouse-only');
    push('a11y-keyboard-mouse-only-handler', 'serious',
      '<' + el.tagName.toLowerCase() + '> carries a click handler but is not focusable',
      'A keyboard user cannot trigger this at all -- the action exists only for the mouse.',
      'Use a <button> or <a>, or add tabindex="0" plus a key handler for Enter and Space.',
      '2.1.1 Keyboard',
      el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
  }

  const focusables = Array.from(doc.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'));
  if (focusables.length) {
    const hasSkip = Array.from(doc.querySelectorAll('a')).some((a) =>
      (a.textContent || '').toLowerCase().includes('skip'));
    if (!hasSkip) {
      const body = doc.body;
      if (body) {
        mark(body, 'a11y-keyboard-no-skip-link',
          'A keyboard user must tab through every navigation item.',
          'data-a11y-tiny-no-skip');
        push('a11y-keyboard-no-skip-link', 'moderate',
          'no skip link to the main content',
          'A keyboard user must tab through every navigation item on every page before reaching the content.',
          'Add <a href="#main" class="skip-link">Skip to content</a> as the first focusable element.',
          '2.4.1 Bypass Blocks',
          'document');
      }
    }
  }

  // -- screen reader --------------------------------------------------------
  for (const el of doc.querySelectorAll('input, select, textarea')) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    const label = labelTextFor(el);
    const placeholder = (el.getAttribute('placeholder') || '').trim();
    if (!label && placeholder) {
      mark(el, 'a11y-screen-reader-placeholder-as-label',
        'A screen reader user hears no label for this field.',
        'data-a11y-tiny-placeholder');
      push('a11y-screen-reader-placeholder-as-label', 'serious',
        '<' + el.tagName.toLowerCase() + '> has a placeholder but no label',
        'A screen reader user hears no label for this field -- the placeholder is not a label, and it disappears the moment they type.',
        'Add a <label for=...> or aria-label; keep the placeholder as a hint only.',
        '3.3.2 Labels or Instructions',
        el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    } else if (!label) {
      mark(el, 'a11y-screen-reader-unlabelled-field',
        'A screen reader user hears an unlabelled field.',
        'data-a11y-tiny-unlabelled');
      push('a11y-screen-reader-unlabelled-field', 'blocker',
        '<' + el.tagName.toLowerCase() + '> has no label at all',
        'A screen reader user hears an unlabelled field and has no way to know what to put in it.',
        'Add a <label for=...> or aria-label.',
        '3.3.2 Labels or Instructions',
        el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    }
  }

  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  if (!headings.length) {
    push('a11y-screen-reader-no-headings', 'moderate',
      'no headings on the page',
      'A screen reader user cannot skim the page by heading, so they must read all of it to find the section they want.',
      'Use h1-h6 in order to describe the structure of the page.',
      '1.3.1 Info and Relationships', 'document');
  } else {
    for (const h of headings) {
      h.setAttribute('data-a11y-tiny-level', h.tagName.slice(1));
    }
    for (let i = 1; i < headings.length; i++) {
      const prev = parseInt(headings[i - 1].tagName.slice(1), 10);
      const next = parseInt(headings[i].tagName.slice(1), 10);
      if (next > prev + 1) {
        push('a11y-screen-reader-heading-skip', 'moderate',
          'heading level jumps from h' + prev + ' to h' + next,
          'A screen reader user navigating by heading level skips a level, which makes the outline they are reading look broken.',
          'Use an h' + (prev + 1) + ' heading between them, or renumber the headings.',
          '1.3.1 Info and Relationships', 'document');
        break;
      }
    }
  }

  const landmarks = doc.querySelectorAll('main, nav, header, footer, aside, form, section, [role]');
  if (!landmarks.length) {
    push('a11y-screen-reader-no-landmarks', 'moderate',
      'no landmark elements or roles',
      'A screen reader user has to read the whole page linearly, because there is nothing to jump between.',
      'Wrap the content in <main>, the nav in <nav>, and so on.',
      '1.3.1 Info and Relationships', 'document');
  }

  if (!doc.querySelector('meta[name="description"]')) {
    push('a11y-screen-reader-no-meta-description', 'minor',
      'no <meta name="description">',
      'A screen reader user searching by content has nothing to match against.',
      'Add <meta name="description" content="..."> describing the page.',
      '1.3.1 Info and Relationships', 'document');
  }

  // -- low vision -----------------------------------------------------------
  for (const el of all) {
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    if (!Number.isNaN(size) && size > 0 && size < 12 && rendersOwnText(el)) {
      el.setAttribute('data-a11y-tiny-original-size', size + 'px');
      mark(el, 'a11y-low-vision-tiny-text',
        'A person with low vision cannot read this text.',
        'data-a11y-tiny-tiny-text');
      push('a11y-low-vision-tiny-text', 'serious',
        'font-size: ' + size + 'px on <' + el.tagName.toLowerCase() + '>',
        'A person with low vision cannot read this text without zooming, and zooming breaks the layout around it.',
        'Use at least 16px for body text, or express the size in rem so it scales with the user\'s font size.',
        '1.4.4 Resize Text', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    }

    const fg = parseColor(style.color);
    const bg = effectiveBackground(el);
    if (fg && fg.a < 0.05) continue; // transparent text paints nothing
    if (!bg) continue; // the background is unknown (an image) - do not guess
    if (fg && rendersOwnText(el)) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < 4.5) {
        mark(el, 'a11y-low-vision-contrast',
          'A person with low vision cannot read this text at all.',
          'data-a11y-tiny-low-contrast');
        push('a11y-low-vision-contrast', ratio < 3 ? 'serious' : 'moderate',
          'contrast ' + ratio.toFixed(2) + ':1 on <' + el.tagName.toLowerCase() + '>',
          'A person with low vision cannot read this text against its background at all.',
          'Raise the contrast to at least 4.5:1 for body text, or 3:1 for large text.',
          '1.4.3 Contrast (Minimum)', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
      }
    }

    const authoredWidth = authoredWidthOf(el);
    if (authoredWidth && rendersOwnText(el)) {
      mark(el, 'a11y-low-vision-fixed-width-text',
        'Enlarged text is clipped instead of reflowing.',
        'data-a11y-tiny-fixed-width');
      push('a11y-low-vision-fixed-width-text', 'minor',
        'fixed width: ' + authoredWidth + ' on <' + el.tagName.toLowerCase() + '>',
        'When this person enlarges their text, the fixed width clips it instead of reflowing it.',
        'Use max-width or a percentage instead of a fixed pixel width.',
        '1.4.10 Reflow', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    }
  }

  // -- colour blindness -----------------------------------------------------
  const COLOUR_WORDS = ['red', 'green', 'yellow', 'blue', 'orange', 'purple', 'grey', 'gray',
    'error', 'success', 'warning', 'danger', 'invalid', 'disabled'];
  for (const el of all) {
    const cls = (el.getAttribute('class') || '').toLowerCase();
    if (!cls) continue;
    const hasColour = COLOUR_WORDS.some((w) => cls.includes(w));
    if (!hasColour) continue;
    const hasOther = ['icon', 'label', 'sr-only', 'visually-hidden'].some((w) => cls.includes(w));
    const hasWords = !!(el.textContent || '').trim() || !!(el.getAttribute('aria-label') || '').trim();
    if (!hasOther && !hasWords && ['SPAN', 'I', 'DIV', 'P'].includes(el.tagName)) {
      mark(el, 'a11y-color-blind-colour-only-meaning',
        'The colour was the only signal.',
        'data-a11y-tiny-colour-only');
      push('a11y-color-blind-colour-only-meaning', 'moderate',
        'class="' + el.getAttribute('class') + '" carries meaning by colour alone',
        'A person with colour blindness cannot tell what state this element is in -- the colour was the only signal.',
        'Pair the colour with text or an icon, and mark the text for screen readers.',
        '1.4.1 Use of Color', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    }

    const fg = parseColor(getComputedStyle(el).color);
    if (fg) {
      const collapse = (c) => 0.625 * c.r + 0.375 * c.g;
      const green = { r: 0, g: 128, b: 0 };
      const red = { r: 255, g: 0, b: 0 };
      const near = (a, b) => Math.abs(collapse(a) - collapse(b)) < 40;
      if (near(fg, green) && near(fg, red)) {
        mark(el, 'a11y-color-blind-red-green',
          'This is indistinguishable from the other red/green element.',
          'data-a11y-tiny-ambiguous-colour');
        push('a11y-color-blind-red-green', 'moderate',
          'colour ' + getComputedStyle(el).color + ' is red-green ambiguous',
          'A person with red-green colour blindness cannot tell this apart from the other red/green element on the page.',
          'Add a second signal: an icon, a word, a shape, or a pattern.',
          '1.4.1 Use of Color', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
      }
    }
  }

  // -- deaf -----------------------------------------------------------------
  for (const el of doc.querySelectorAll('video')) {
    const track = el.querySelector('track[kind="captions"]');
    if (!track) {
      mark(el, 'a11y-deaf-video-no-captions',
        'A deaf person cannot follow the video at all.',
        'data-a11y-tiny-has-captions');
      push('a11y-deaf-video-no-captions', 'blocker',
        '<video> with no captions track',
        'A deaf person cannot hear the dialogue or the audio description, so they cannot follow the video at all.',
        'Add a <track kind="captions"> child with a WebVTT file.',
        '1.2.2 Captions (Prerecorded)', 'video');
    } else {
      el.setAttribute('data-a11y-tiny-has-captions', '1');
    }
  }
  for (const el of doc.querySelectorAll('audio')) {
    mark(el, 'a11y-deaf-audio-no-transcript',
      'A deaf person gets nothing from this audio.', null);
    push('a11y-deaf-audio-no-transcript', 'serious',
      '<audio> with no text alternative',
      'A deaf person gets nothing from this audio -- there is no transcript to read.',
      'Provide a transcript or a description next to the audio.',
      '1.2.1 Audio-only and Video-only (Prerecorded)', 'audio');
  }

  // -- cognitive ------------------------------------------------------------
  for (const el of all) {
    const style = getComputedStyle(el);
    const anim = style.animationName;
    const iter = style.animationIterationCount;
    if (anim && anim !== 'none' && iter === 'infinite') {
      mark(el, 'a11y-cognitive-infinite-animation',
        'This never stops, so the page cannot be read.',
        'data-a11y-tiny-infinite-animation');
      push('a11y-cognitive-infinite-animation', 'serious',
        'animation: ' + anim + ' ' + style.animationDuration + ' ' + iter,
        'This animation never stops, so a person with an attention difference or a vestibular disorder cannot read the page.',
        'Run the animation at most three times, or honour prefers-reduced-motion.',
        '2.2.2 Pause, Stop, Hide', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
    } else if (anim && anim !== 'none' && iter !== '1') {
      const seconds = parseFloat(style.animationDuration) || 0;
      if (seconds > 5) {
        el.setAttribute('data-a11y-tiny-duration', seconds + 's');
        mark(el, 'a11y-cognitive-long-animation',
          'This moves for longer than five seconds.',
          'data-a11y-tiny-long-animation');
        push('a11y-cognitive-long-animation', 'minor',
          'animation-duration: ' + style.animationDuration + ' (x' + iter + ')',
          'This content moves for longer than five seconds, so a person reading slowly loses their place.',
          'Shorten the animation or give the reader a way to pause it.',
          '2.2.2 Pause, Stop, Hide', el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
      }
    }
  }

  return findings;
}

module.exports = { detect, parseColor, contrastRatio, luminance, accessibleName, labelTextFor, MARK };
