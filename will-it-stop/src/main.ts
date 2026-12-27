/**
 * The entry: the theme switch first (so <hw-theme-toggle> is defined before the page draws), the stylesheet as a
 * file (Vite links it in the head, after the theme snippet), then Today. Since milestone 2 the page asks the Data API
 * for the crowd counts when the build has the public Supabase values, with the anon key only (AC-28); sign-in comes
 * with milestone 5 (SPEC, PLAN.md).
 */
import './lib/hw-theme.js';
import './styles.css';
import { crowdFor } from './lib/crowd';
import { mountApp } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
mountApp(root, { crowd: crowdFor(import.meta.env) });
