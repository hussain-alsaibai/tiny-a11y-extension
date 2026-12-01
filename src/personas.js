/*
 * tiny-a11y-extension -- the personas, as PAGE FILTERS.
 *
 * The Python library (tiny-a11y) ASKS what breaks for a person. This file
 * SIMULATES them: it changes the page so the person can tell you, by using
 * it, what you got wrong.
 *
 * That is the difference between a report and a demonstration. A report says
 * "this button has no accessible name". A demonstration shows you a page
 * where the keyboard user cannot reach the checkout button at all, and lets
 * them try to complete the task.
 *
 * Zero dependencies. Plain JS, no build step, no framework.
 */

'use strict';

/**
 * The persona catalogue. Each entry declares:
 *   id        the persona's id
 *   name      what to call them
 *   summary   the one-line promise shown in the popup
 *   filters   CSS selectors HIDDEN by this persona
 *   style     CSS injected into the page
 *   note      what this simulation CANNOT show (honesty matters more than
 *             a long list of features)
 */
const PERSONAS = [
  {
    id: 'keyboard',
    name: 'Keyboard only',
    summary: 'No mouse. Every control must be reachable and named.',
    note: 'Simulates REACH and NAME. It cannot tell you whether the focus order feels right to a real user.',
    style: [
      '*:focus-visible { outline: 4px solid #ff2d55 !important; outline-offset: 2px !important; box-shadow: 0 0 0 8px rgba(255,45,85,0.35) !important; }',
      '[data-a11y-tiny-unnamed] { background: repeating-linear-gradient(45deg, #ffe3e8, #ffe3e8 8px, #fff 8px, #fff 16px) !important; border: 3px dashed #ff2d55 !important; border-radius: 6px !important; }',
      '[data-a11y-tiny-unnamed]::after { content: " (no name)" !important; color: #b00020 !important; font-weight: 700 !important; font-size: 12px !important; }',
      '[data-a11y-tiny-positive-tabindex] { box-shadow: 0 0 0 4px #ff9500 !important; }',
      '[data-a11y-tiny-mouse-only] { opacity: 0.45 !important; filter: grayscale(1) !important; }',
      '[data-a11y-tiny-mouse-only]::after { content: " (mouse only)" !important; color: #6b6b6b !important; font-size: 12px !important; }',
      '[data-a11y-tiny-no-skip] { display: block !important; position: fixed !important; top: 0 !important; left: 0 !important; z-index: 2147483647 !important; background: #111 !important; color: #fff !important; padding: 10px 16px !important; font-weight: 600 !important; text-decoration: none !important; }',
    ].join('\n'),
    filters: [
      '[onclick]:not(button):not(a):not(input):not(select):not(textarea):not(summary):not([tabindex])',
      '[onmouseover]',
      '[onmouseenter]',
    ],
  },
  {
    id: 'screen-reader',
    name: 'Screen reader',
    summary: 'Hears the page. Navigates by headings and landmarks.',
    note: 'Simulates STRUCTURE. It cannot speak to you, and it cannot tell you whether a label is USEFUL, only whether one EXISTS.',
    style: [
      'main, nav, header, footer, aside, section[role], form, [role="main"], [role="navigation"] { outline: 2px dashed #2f6feb !important; outline-offset: -2px !important; }',
      'main::before, [role="main"]::before { content: " [main]" !important; color: #2f6feb !important; font-size: 11px !important; font-weight: 700 !important; }',
      'nav::before, [role="navigation"]::before { content: " [nav]" !important; color: #2f6feb !important; font-size: 11px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-unlabelled] { border: 3px solid #b00020 !important; }',
      '[data-a11y-tiny-unlabelled]::after { content: " [no label]" !important; color: #b00020 !important; font-size: 11px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-placeholder] { border: 3px dashed #ff9500 !important; }',
      '[data-a11y-tiny-placeholder]::after { content: " [placeholder only]" !important; color: #9a5b00 !important; font-size: 11px !important; font-weight: 700 !important; }',
      'h1::before, h2::before, h3::before, h4::before, h5::before, h6::before { content: " [h" attr(data-a11y-tiny-level) "]" !important; color: #7a3ff2 !important; font-size: 11px !important; font-weight: 700 !important; }',
    ].join('\n'),
    filters: [],
  },
  {
    id: 'low-vision',
    name: 'Low vision',
    summary: 'Small or low-contrast text is unreadable.',
    note: 'Simulates SIZE and CONTRAST. It cannot model every eye condition, and it cannot tell you whether your type scale is comfortable over a long read.',
    style: [
      'body, input, textarea, select, button, a, p, span, li, td, th, label, h1, h2, h3, h4, h5, h6 { font-size: 22px !important; line-height: 1.6 !important; }',
      '[data-a11y-tiny-low-contrast] { color: #b9b9b9 !important; background-color: #ffffff !important; }',
      '[data-a11y-tiny-low-contrast]::after { content: " [low contrast]" !important; color: #b00020 !important; font-size: 18px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-tiny-text] { font-size: 22px !important; }',
      '[data-a11y-tiny-tiny-text]::after { content: " [was " attr(data-a11y-tiny-original-size) "]" !important; color: #b00020 !important; font-size: 18px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-fixed-width] { max-width: 100% !important; width: auto !important; }',
      '[data-a11y-tiny-fixed-width]::after { content: " [fixed width]" !important; color: #9a5b00 !important; font-size: 18px !important; font-weight: 700 !important; }',
    ].join('\n'),
    filters: [],
  },
  {
    id: 'color-blind',
    name: 'Colour blind',
    summary: 'Colour that carries meaning on its own disappears.',
    note: 'Simulates the COLLAPSE of red and green. It cannot tell you which of your two greens is "wrong" - only that they now look the same.',
    style: [
      '[data-a11y-tiny-colour-only] { outline: 3px dashed #b00020 !important; }',
      '[data-a11y-tiny-colour-only]::after { content: " [colour only]" !important; color: #b00020 !important; font-size: 12px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-ambiguous-colour] { color: #8a8a8a !important; }',
      '[data-a11y-tiny-ambiguous-colour]::after { content: " [red/green ambiguous]" !important; color: #b00020 !important; font-size: 12px !important; font-weight: 700 !important; }',
    ].join('\n'),
    filters: [],
  },
  {
    id: 'deaf',
    name: 'Deaf / hard of hearing',
    summary: 'Audio with no transcript is nothing at all.',
    note: 'Simulates the MISSING TEXT. It cannot caption your video for you - it can only show you that the caption track is not there.',
    style: [
      'video:not([data-a11y-tiny-has-captions]), audio { outline: 3px dashed #b00020 !important; outline-offset: 3px !important; position: relative !important; }',
      'video:not([data-a11y-tiny-has-captions])::after { content: " [no captions - nothing to hear]" !important; display: block !important; position: absolute !important; top: 8px !important; left: 8px !important; background: #b00020 !important; color: #fff !important; padding: 4px 8px !important; font-size: 13px !important; font-weight: 700 !important; z-index: 10 !important; }',
      'audio::after { content: " [no transcript]" !important; display: block !important; color: #b00020 !important; font-size: 13px !important; font-weight: 700 !important; }',
    ].join('\n'),
    filters: [],
  },
  {
    id: 'cognitive',
    name: 'Cognitive difference',
    summary: 'Content that moves never stops, so it cannot be read.',
    note: 'Simulates MOTION and DISTRACTION. It cannot tell you whether your copy is too long, or too dense, or too fast.',
    style: [
      '* { animation: none !important; transition: none !important; scroll-behavior: auto !important; }',
      '[data-a11y-tiny-infinite-animation] { outline: 3px dashed #b00020 !important; }',
      '[data-a11y-tiny-infinite-animation]::after { content: " [would never stop]" !important; color: #b00020 !important; font-size: 13px !important; font-weight: 700 !important; }',
      '[data-a11y-tiny-long-animation] { outline: 3px dashed #ff9500 !important; }',
      '[data-a11y-tiny-long-animation]::after { content: " [runs " attr(data-a11y-tiny-duration) "]" !important; color: #9a5b00 !important; font-size: 13px !important; font-weight: 700 !important; }',
    ].join('\n'),
    filters: [],
  },
];

/**
 * The rule ids the extension can mark up. These are the SAME ids as the
 * Python library (tiny-a11y), so a finding from the CLI and a highlight
 * from the extension refer to the same defect.
 */
const RULES = [
  'a11y-keyboard-unnamed-control',
  'a11y-keyboard-positive-tabindex',
  'a11y-keyboard-mouse-only-handler',
  'a11y-keyboard-no-skip-link',
  'a11y-screen-reader-unlabelled-field',
  'a11y-screen-reader-placeholder-as-label',
  'a11y-screen-reader-no-headings',
  'a11y-screen-reader-no-landmarks',
  'a11y-screen-reader-heading-skip',
  'a11y-screen-reader-no-meta-description',
  'a11y-low-vision-tiny-text',
  'a11y-low-vision-contrast',
  'a11y-low-vision-fixed-width-text',
  'a11y-color-blind-colour-only-meaning',
  'a11y-color-blind-red-green',
  'a11y-deaf-video-no-captions',
  'a11y-deaf-audio-no-transcript',
  'a11y-cognitive-infinite-animation',
  'a11y-cognitive-long-animation',
];

module.exports = { PERSONAS, RULES };
