# HintWise design guide

For every new app, and for an older app when it gets a new look (owner, 1 January 2027).
It comes from a trial on two live apps, Will It Stop? and HAR Detective. What made them
better was not a style. It was deciding what the app is before choosing any colour, and
showing the app's own material on the first screen.

Accessibility, the footer, the Google button and the sign-in look keep their own rules
(`docs/new-app-guide.md`, `BUILD_ROUTINE.md`), and those win over this guide.

## 1. Write five lines before any CSS

Put them in the spec, or in the app's `build/DECISIONS.md` for a new look. If you cannot
fill one in, the design is not ready to start.

| Line | The question | Will It Stop? | HAR Detective |
|---|---|---|---|
| Product | What does a person do here, in one sentence? | Read a tiny program, bet whether it ever stops, check the proof | Turn a browser's record of a page into a ranked list of what slowed it |
| Character | Three words for its voice | dry, exact, tactile | evidential, exact, dry |
| World | Which real place or object does it belong to? | a card table at a games club | the browser's Network panel, marked with a highlighter |
| Moments | Which one or two screens will people remember? | jars that fill and empty as the program runs | one finding marked on the waterfall |
| Signature | The one visual idea that carries a meaning and comes back everywhere | the round counter: jars, chips, the day's five places | the marker stroke: "these are the requests in question" |

**The signature must mean something.** A shape or colour that is only decoration is not one.

**The swap test.** Put another app's name on the first screen. If the page still makes
sense, it is a template. Go back to World and Signature.

## 2. The first screen

- **Show the product itself, working,** not a description of it: a real example, a sample
  that is already open, today's puzzle. Run it through the app's own code, and label it as
  a sample.
- **One obvious first move.** One main button; everything else is quieter.
- **On a phone** (375 x 667, and 360 x 640 with wide fonts), the first move and something
  worth looking at are both visible without scrolling.
- **Say what it is in plain words,** and explain any term a newcomer would not know.
- No tall empty boxes. An area waiting for input shows what it will become.

## 3. Colour

- Near-neutral page and text. **One accent,** used for the main action and nothing else.
- Further colours only where they carry information, and each colour means one thing.
- Keep red for failure or high severity.
- Colour is never the only sign: add a word, a shape or a position.
- Design dark mode on its own. A colour that works on white often turns muddy on black.
- Text at least 4.5:1, control borders and icons that matter at least 3:1, in both modes,
  each pair in a test.

## 4. Lettering

- Two faces at most. System fonts are right for tools and dense data.
- When a face carries the character, **host it with the app** (an open licence such as the
  SIL OFL, a Latin subset, `woff2`, the licence kept), because a device's own font differs
  from phone to phone.
- Sentence case. No uppercase labels. Monospace only for code, addresses and measurements
  that line up.

## 5. Space and layout

- Spacing in steps of 4 px. Related things close together, different things clearly apart.
- Prefer a ruled list or a table to a grid of equal boxes. Put a box only round something
  that is one object.
- On a wide screen use the width: two columns that belong together, not a narrow column with
  an empty half.
- Look at every state: empty, one item, very long text, an error, the end of the list.

## 6. Motion and icons

- Motion only to explain a change. Under 200 ms for hover and press. Nothing moves with
  `prefers-reduced-motion`.
- Few icons, one weight, each with a word unless it is universally known. No emoji as icons,
  in headings or in the favicon.

## 7. Words

- The heading says what the person gets, in the words they would use.
- Buttons name the action: "Save picture", not "Submit".
- No hype, no exclamation marks, no claim the app cannot show.

## 8. Signs of a page nobody designed

Each of these needs a reason or has to go: blue or indigo on every link, button and border;
purple gradients and glows; a row of equal cards with an icon on top; small uppercase labels;
a coloured stripe down the left side of a box; a badge on everything; every button equally
loud; raw Markdown showing; a large heading over nothing.

## 9. Before asking for review

1. The five lines are written, and the first screen passes the swap test.
2. Pictures of the first screen and of one remembered moment, at 375 and 1280 px, light and dark.
3. Every page has the design, not only the first one with the others recoloured.
4. The link picture (`og:image`), the favicon and any demo picture show the same look.
5. Keyboard focus is visible, `forced-colors` and print work, axe finds nothing.
6. For a new look on a live app: behaviour, data and the meaning of the words are unchanged,
   and no test was weakened. The owner sees before and after pictures before the deploy.

## Source

The trial used the instructions of [unslop](https://github.com/heydamir/unslop) by Damir
Sokolovsky (CC BY 4.0) as a starting point. Writing the direction first and naming a
signature come from there. The rest is what we kept, changed or added after using it, in our
own words.
