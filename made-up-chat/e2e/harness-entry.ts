// Bundled by e2e/harness.ts into the AC-1 test page, beside the sketch's own render.js: the app's renderer.
import { applyExample, defaultChat } from '../src/chat';
import { isApple } from '../src/render/common';
import { drawPicture } from '../src/render/picture';

Object.assign(window, { MadeUpRender: { applyExample, defaultChat, drawPicture, apple: isApple(navigator) } });
