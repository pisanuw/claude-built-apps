# The sketch's drawing code, unchanged

`render.js` is the whole page script of the sketch the owner tried and approved on 1 January 2027, copied byte for
byte (sha256 `56d1479b497f6c9576ccc682ea22b4a406357f89f41153c92877f35073172909`). It is the reference for AC-1: `e2e/ac1-sketch.spec.ts` loads it as a classic script
in a test page that holds the seven element ids it looks up (`c`, `skins`, `ex`, `opts`, `msgs`, `add`, `dl`) and the
12 `@font-face` rules pointing at the app's font files, sets its state `st`, calls its `draw()`, and compares the
pixels with the app's renderer in the same browser. Never edit this file.

## Allowed differences

The app draws differently from this file only here, each recorded in the project's build/DECISIONS.md:

1. "Open tabs" is drawn clamped to 0 to 100, as a number (AC-8; D-4). The sketch draws what is typed. The fixtures
   use numbers inside the range, where both draw the same.
2. "Signal bars" and "Battery %" are clamped before drawing (AC-8; D-4). Inside the ranges both draw the same.
