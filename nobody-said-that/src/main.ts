/**
 * Entry: the light and dark switch first (its element is in index.html's top bar), then the stylesheet as a file
 * (Vite links it in the head, after the theme snippet), then the page.
 */
import './lib/hw-theme.js';
import './styles.css';
import { startApp } from './ui/app';

const main = document.getElementById('app');
if (!main) throw new Error('index.html needs <main id="app">');
startApp(main);
