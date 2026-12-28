// The light and dark mode switch (platform/src/theme), defined before anything is drawn.
import './lib/hw-theme.js';
import './styles.css';
import { mountApp } from './ui/app';

mountApp({ root: document.getElementById('app') as HTMLElement });
