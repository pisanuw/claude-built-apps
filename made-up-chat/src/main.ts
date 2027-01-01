// Mounts the app. The theme switch is defined first, so the header's button works before the app draws.
import './lib/hw-theme.js';
import './styles.css';
import { detectDevice } from './export';
import { FontLoader, browserFontHost } from './fonts';
import { TOO_OLD, missingFeatures } from './support';
import { mount } from './ui/app';

const root = document.getElementById('app');
if (root && missingFeatures(window).length) {
  const p = document.createElement('p');
  p.className = 'noscript';
  p.textContent = TOO_OLD;
  root.replaceChildren(p);
} else if (root) {
  const loader = new FontLoader(browserFontHost(document), new URL('fonts/', document.baseURI).href);
  mount(root, { loadFonts: () => loader.load(), device: detectDevice(window) });
}
