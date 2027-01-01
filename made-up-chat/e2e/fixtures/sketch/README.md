# The sketch's drawing code, unchanged

`render.js` is the whole page script of the sketch the owner tried and approved on 1 January 2027, copied byte for
byte (sha256 `56d1479b497f6c9576ccc682ea22b4a406357f89f41153c92877f35073172909`). It is the reference for AC-1: `e2e/ac1-sketch.spec.ts` loads it as a classic script
in a test page that holds the seven element ids it looks up (`c`, `skins`, `ex`, `opts`, `msgs`, `add`, `dl`) and the
12 `@font-face` rules pointing at the app's font files, sets its state `st`, calls its `draw()`, and compares the
pixels with the app's renderer in the same browser. Never edit this file.

## Allowed differences

The app draws differently from this file only here, each recorded in the project's build/DECISIONS.md:

1. "Open tabs" is drawn clamped to 0 to 100, as a number (AC-8; D-4). The sketch draws what is typed. So they differ
   above 100, below 0 and when the field is empty, and also for a number inside the range typed in another form:
   "007" and "1e1" are drawn as 7 and 10, where the sketch draws the text as typed. The fixtures use plain numbers
   inside the range, where both draw the same.
2. "Signal bars" and "Battery %" are clamped before drawing (AC-8; D-4). This changes no pixel: the sketch's own
   drawing already bounds both values (`i<st.sig` for the bars, `Math.max(.06,Math.min(1,st.bat/100))` for the
   battery), so the clamp is listed only because the app's code has it.
3. The photo in the WhatsApp header is drawn from a copy 240 pixels on its shorter side (at most 2,048 on the longer),
   made when the photo is chosen (D-25); the sketch drew the file at its own size. The circle is 120 pixels across at
   3x, so the copy is twice that. A photo larger than 240 pixels on its shorter side is resampled twice, so the
   circle's pixels can differ from the sketch's, most for a photo just over 240 (in Manager's check, nearly the whole
   circle for a 241-pixel one, by a few levels, and not visibly). AC-1 hands both renderers the same image, so its fixtures do not see this.

Where a word is cut: both cut a word wider than a line at the longest prefix that fits, including inside runs of
joined emoji (R1.2-1). The app finds it with fewer measurements, reading the grapheme boundaries only as far as a line
needs (R1.3-1); `ac1-sketch.spec.ts` checks runs of five joined sequences at 37 lengths each.

