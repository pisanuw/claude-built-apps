/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then Today. Milestone 1a mounts no sign-in and makes no
 * request: the crowd counts arrive with milestone 2 and sign-in with milestone 5 (SPEC, PLAN.md).
 */
import './lib/hw-theme.js';
import './styles.css';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
mountApp(root);
