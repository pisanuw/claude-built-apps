# Made-Up Chat

Write both sides of a chat and save it as a picture of a phone screen. It is for anyone who makes up chats for fun: a
joke for a group chat, a meme, a teaching example, or a "what it would say if…" picture to send a friend. No account,
no sign-up, free. The picture carries a small "Made-up chat" line underneath, on by default.

Open it at **https://made-up-chat.hintwise.org**, on a phone or a computer.

![Made-Up Chat: a message is typed and the phone-screen picture beside it changes at once; then the same page with a
messenger-style chat and a coding chat, and the page in dark mode. Every chat shown is one of the app's own invented
examples.](demo.gif)

## How to use it

1. Choose a look: a chat in a phone browser, a coding app's chat tab, or a messenger chat. Each comes in dark and light.
2. Start from one of the three examples, or press "New chat", and type both sides. The picture changes as you type.
3. Set the little things if you like: the title, the phone's clock, the signal bars, the battery, a name and a photo
   for the messenger look, a time and an emoji reaction under each message.
4. Press the picture to see it large, just as it will be saved. "Close" or a press beside it goes back.
5. Press "Share picture" on a phone (the share menu opens, so the picture can go to Photos or straight into a chat), or
   "Save picture" on a computer (it downloads `made-up-chat.png`).

Stuck for an answer? Type your side, then "Suggest replies": AI writes up to three replies for the other side, in the
tone you describe if you like. Edit one and "Use this one" puts it in the chat. This needs your own Anthropic API key
(pasted once, kept in your browser). Free replies without a key, up to a daily limit, are built but not switched on yet:
until HintWise switches them on, the page does not offer them.

Made-Up Chat is not made by or connected with Anthropic, WhatsApp or Meta. Free. Do not pass a made-up chat off as
real.

## What is kept, and where

- What you type and the photo you choose stay in the open page on your device. None of it is saved: a reload starts
  again. None of it is sent anywhere unless you press "Suggest replies" or "Try again".
- When you ask for replies, your browser sends the messages of the chat (the last 20 that have text, each cut to 500
  characters) and your note on how they should sound straight to Anthropic, with your key. The photo, the name, the
  title, the times and the reactions are never sent. Anthropic handles the request under its own terms; it does not
  pass through HintWise, and neither this app nor HintWise keeps it.
- Free replies, once they are switched on: a Cloudflare check runs first, in the page (Cloudflare handles it under its
  own terms). Then your browser sends the same messages and note to this app's own server, which sends them through
  the HintWise gateway to Anthropic. Neither this app's server nor the gateway stores the words. The gateway records
  each call's tokens and cost, with every visitor counted as one, and HintWise's admins see those numbers.
- Your Anthropic key, if you paste it, is kept in this browser (in its local storage, as `hintwise.anthropicKey`) until
  you press "Forget my key" or clear the site's data. It is sent only to Anthropic, with your requests. The key field
  is a password field, so some browsers offer to save the key in their list of passwords; if you say yes, the browser
  keeps that copy itself, and "Forget my key" does not reach it.
- **To forget your key:** press "Forget my key" under "AI replies". It is removed from this browser at once, and any
  other tab open on the page asks for a key before its next request.
- The light or dark choice for the page itself is kept in this browser (`hw-theme`), until you clear the site's data.
- Visits are counted without cookies by HintWise's own analytics, stored with the platform (on Supabase). Each event
  names this app and holds when it happened, the page, the site you came from, the kind of device (phone, tablet or
  computer), how long the page was open, the sites of links you follow out of it, up to three script errors with
  quoted text, email addresses and long numbers taken out, and that a picture was saved, shared or shown to press and
  hold, with the look. It also holds a visitor code that changes every day: the platform makes it from your network
  address and browser with a key it replaces each day, and does not store the address. Never what you type or the
  photo.
- There is no account. To remove what is kept, press "Forget my key" or clear the site's data in your browser.

## Limitations

- The dark looks were matched to real screens; the light looks, a few icons and some spacing are guesses.
- On a small phone the picture of one screen is shown smaller, so that the button to save it fits on the first screen
  (press it to see it large); with "Show the whole chat" on and a chat longer than one screen, the picture is shown at
  the page's width and you scroll to see it all. The saved picture is full size either way.
- The messenger look uses your device's own font, so letters and emoji look a little different on each device.
- A very long chat shown whole is saved at a lower resolution (786 pixels wide above about 4,700 points), and above
  about 10,700 points it is too long for one picture.
- Scripts written right to left are not laid out right to left.
- It needs Safari 16, Chrome 99 or Firefox 125, or a later version; an older browser gets a sentence saying so.

## For developers

TypeScript, Vite and plain DOM. The one runtime dependency is Anthropic's browser library, which the page loads only
when replies are first asked for (`src/ai.ts`); the prompt, its limits and the reader of the answer are in
`src/replies.ts`. Free replies (`src/free.ts` in the page) are built only with `VITE_FREE_REPLIES=on`; they go to the
Netlify Function `netlify/functions/api.ts` (logic in `src/server/replies.ts`), which checks Cloudflare's token and
calls the HintWise gateway with the app's key (`.env.example` names the settings; without them it answers 503). The
three looks are canvas renderers in `src/render/`, ported number for number from the sketch the owner approved; `e2e/ac1-sketch.spec.ts` compares their pixels with the sketch's
own code (`e2e/fixtures/sketch/render.js`, never edited). The fonts in `public/fonts/` are Schibsted Grotesk (with a
plain capital "I") and Newsreader, both under the SIL Open Font License (texts beside them).

```bash
npm install
npm run dev          # http://localhost:5173
npm run lint && npm run typecheck && npm run coverage && npm run build
npm run e2e          # Playwright, on its own ports 4263 and 4264 (the free build), serving each build with its _headers;
                     # also axe in light and dark (AC-32), then Lighthouse alone, last, on a copy with the footer
                     # (AC-31, port 4265)
node scripts/og-image.mjs   # redraws public/og.png, the 1200 by 630 link picture
```
