/** The page's entry: the theme switch first (so the header's button is defined), the stylesheet, then the app. */
import './lib/hw-theme.js';
import './styles.css';
import { mountApp } from './ui/app';

const main = document.getElementById('main');
if (!main) throw new Error('index.html needs <main id="main">');
mountApp(main);
