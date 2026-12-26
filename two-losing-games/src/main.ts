/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then the page and its hash routes. No sign-in yet, and no
 * request (SPEC section 7: sign-in arrives with milestone 4).
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const app = mountApp(root);
void app.route(window.location.hash);
window.addEventListener('hashchange', () => void app.route(window.location.hash));
