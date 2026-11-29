import './lib/hw-theme.js';
import './ui/styles.css';
import { start } from './ui/app';

document.documentElement.dataset.drill = 'h13';
void start(document.getElementById('app')!);
