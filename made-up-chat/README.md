# Made-Up Chat

Write both sides of a chat and save it as a picture of a phone screen. For jokes and examples: the picture carries a
small "Made-up chat" line underneath, on by default.

Address (once it is deployed): https://made-up-chat.hintwise.org

## What it does

- Choose a look: a chat in a phone browser, a coding app's chat tab, or a messenger chat. Each comes in dark and light.
- Start from one of three examples or an empty chat, and type both sides. The picture changes as you type.
- Set the little things: the title, the phone's clock, the signal bars, the battery, a name and a photo for the
  messenger look, a time and an emoji reaction under each message.
- Save the picture. On a phone the button opens the share menu, so the picture can go to Photos or straight into a
  chat; on a computer it downloads `made-up-chat.png`.

Made-Up Chat is not made by or connected with Anthropic, WhatsApp or Meta. Free. Do not pass a made-up chat off as
real.

## What is kept, and where

- What you type and the photo you choose stay in the open page on your device. None of it is sent anywhere or
  saved: a reload starts again.
- The light or dark choice for the page itself is kept in this browser (`hw-theme`), until you clear the site's data.
- Visits are counted without cookies by HintWise's own analytics, stored with the platform (on Supabase). Each event
  names this app and holds when it happened, the page, the site you came from, the kind of device (phone, tablet or
  computer), how long the page was open, the sites of links you follow out of it, up to three script errors with
  quoted text, email addresses and long numbers taken out, and that a picture was saved, shared or shown to press and
  hold, with the look. It also holds a visitor code that changes every day: the platform makes it from your network
  address and browser with a key it replaces each day, and does not store the address. Never what you type or the
  photo.
- There is no account, so there is nothing to delete.

## Limitations

- The dark looks were matched to real screens; the light looks, a few icons and some spacing are guesses.
- The messenger look uses your device's own font, so letters and emoji look a little different on each device.
- A very long chat shown whole is saved at a lower resolution (786 pixels wide above about 4,700 points), and above
  about 10,700 points it is too long for one picture.
- Scripts written right to left are not laid out right to left.
- It needs Safari 16, Chrome 99 or Firefox 125, or a later version; an older browser gets a sentence saying so.

## For developers

TypeScript, Vite and plain DOM; no runtime dependencies. The three looks are canvas renderers in `src/render/`, ported
number for number from the sketch the owner approved; `e2e/ac1-sketch.spec.ts` compares their pixels with the sketch's
own code (`e2e/fixtures/sketch/render.js`, never edited). The fonts in `public/fonts/` are Schibsted Grotesk (with a
plain capital "I") and Newsreader, both under the SIL Open Font License (texts beside them).

```bash
npm install
npm run dev          # http://localhost:5173
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e          # Playwright, on its own port 4263
node scripts/og-image.mjs   # redraws public/og.png, the 1200 by 630 link picture
```
