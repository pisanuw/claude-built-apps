/** Line Break's entry: the theme switch first (so its element is defined before the header upgrades), the stylesheet, then the app. */
import './lib/hw-theme.js';
import './styles.css';
import { localStore } from './lib/store';
import { makeCtx, mountApp } from './ui/app';

const main = document.getElementById('main');
if (!main) throw new Error('index.html needs <main id="main">');
mountApp(main, makeCtx(localStore()));
