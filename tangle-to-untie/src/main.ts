/** Mounts the puzzle. The theme switch is defined first, so the header draws with it. */
import './lib/hw-theme.js';
import './styles.css';
import { mount } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
mount(root);
