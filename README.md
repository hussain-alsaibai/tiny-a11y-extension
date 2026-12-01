# tiny-a11y-extension

> **See your page through someone else's eyes.** A Chrome extension that
> simulates six accessibility personas on the page you are looking at right
> now. No dependencies, no build step, no telemetry.

The sibling project [tiny-a11y](https://github.com/hussain-alsaibai/tiny-a11y)
*asks* what breaks for a person. This extension *shows* them.

---

## Install it

1. Clone this repo.
2. `chrome://extensions` -> enable **Developer mode**.
3. **Load unpacked** -> pick this directory.
4. Open any page, click the tiny-a11y icon, pick a person.

There is no build step. `manifest.json` points straight at `src/`.

---

## What it does

Pick a person and the page changes in front of you, so you can see what they
see:

| persona | what changes |
|---|---|
| **Keyboard only** | mouse-only targets greyed out, a thick focus ring on everything, unnamed controls striped and labelled `(no name)` |
| **Screen reader** | landmarks outlined and tagged `[main]` / `[nav]`, headings tagged `[h2]`, unlabelled fields flagged `[no label]` |
| **Low vision** | all text scaled to 22px, low-contrast text greyed to near-invisible, fixed-width text released to reflow |
| **Colour blind** | red/green ambiguous text flattened to grey, colour-only elements flagged `[colour only]` |
| **Deaf** | video without captions tagged `[no captions - nothing to hear]`, audio tagged `[no transcript]` |
| **Cognitive** | all animation and transition stopped, infinite animations flagged `[would never stop]` |

Underneath, the same 19 rules as the Python library run against the **live
DOM** - computed styles, real focus order, real contrast - and each finding
says what it breaks:

> **A keyboard user can focus this control but hears nothing, so they cannot
> know what pressing it will do.**

**Turn it off** and the page is exactly as it was. The undo path is the
product: a tool you cannot switch off is a tool nobody installs twice.

---

## Why an extension, and not just the CLI

The CLI reads HTML. The extension reads a **rendered** page, so it can see
things a static parse cannot:

- the **computed** contrast of text against the background that is actually
  behind it, not the one in the stylesheet
- the **rendered** font size, after every cascade
- a background **image**, which makes the colour underneath unknown
- a **real** animation, from the computed style rather than an inline one

That is why the extension is a separate artefact rather than a flag on the
library: it catches a different class of defect.

---

## What it does NOT do, honestly

Each persona states its own limitation in the popup, because a simulation
that oversells itself is worse than none:

- **No persona is the real person.** The keyboard simulation shows focus
  rings and unreachable targets; it cannot tell you whether the focus order
  *feels* right to someone who navigates by keyboard every day.
- **The screen reader does not read to you.** It shows structure. It cannot
  tell you whether a label is *useful*, only whether one exists.
- **The low-vision simulation is one point on a spectrum.** It does not model
  every eye condition, and it cannot tell you whether your type scale is
  comfortable over a long read.
- **The deaf simulation cannot caption your video.** It can only show you
  that the caption track is not there.
- **The cognitive simulation stops motion.** It cannot tell you whether your
  copy is too long, too dense, or too fast.

And the hard limits:

- It cannot run on `chrome://` pages, the Chrome Web Store, or a PDF viewer.
- Nothing leaves your browser. No telemetry, no network calls, no
  permissions beyond reading the page you are on.

---

## The five bugs a real page found

The DOM tests exist because **a fixture cannot show you that `<title>` has
textContent but paints nothing**. Each of these was a false-positive flood on
a live site before it was fixed, and each has a regression test:

1. **`<title>`, `<script>`, `<head>` were measured as text.** They have
   textContent and paint nothing. python.org: 305 findings -> 74.
2. **An ancestor was measured for its children's text.** `textContent`
   includes descendants, so one paragraph made every ancestor look like a
   text element.
3. **`rgba(0, 0, 0, 0)` was read as BLACK.** It is *transparent*. The
   background walk stopped at the body and read the page as black-on-black.
4. **Text over a background IMAGE was measured against the wrong colour.**
   python.org has white body text inside a blue header; the text is `#444` on
   white (10.9:1) but the walk found the header's blue and reported 3.5:1.
5. **A link wrapping an image was reported unnamed.** Wikipedia's 20
   file-description links are named by their image's `alt` text.

Plus two modelling errors found the same way:

- **Syntax highlighting inside `<pre>`/`<code>` is exempt.** WCAG 1.4.3 has
  an exception for text in code blocks; a keyword colour is chosen to be
  distinguishable from the other keywords, not to be readable as prose.
- **`width: 100%` is not a fixed width.** It reflows perfectly. Wikipedia's
  percentage-width paragraphs were 21 false findings.

python.org went from **305 findings to 15**. Wikipedia from 33 to 13, and
all 13 are genuine.

---

## Tests

```
npm test
```

72 checks: the pure functions, the persona catalogue, **rule parity with the
Python library** (every extension rule id must exist in `tiny-a11y`), and
the DOM tests, which run against a **real browser** through Playwright.

The DOM tests skip cleanly if Playwright is not installed - but that means
they do not run, so run them locally before you trust a green suite.

---

## Files

```
manifest.json          the MV3 manifest
src/personas.js        the six personas and the 19 rule ids
src/detect.js          the detector - runs in the page
src/content.js         applies a persona, and undoes it
src/popup.{html,css,js}  the popup
src/background.js      the service worker
test/test_extension.js  72 checks, including the DOM ones
icons/                 the icon, generated from code
```

---

## License

MIT.
