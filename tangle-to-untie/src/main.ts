/**
 * Mounts the puzzle. The theme switch is defined first, so the header draws with it. In a build with sign-in (the
 * Supabase values), the sign-in library and the signed-in layer load after the first drawing, in their own chunk
 * (src/ui/account.ts; AC-38, AC-44).
 */
import './lib/hw-theme.js';
import './styles.css';
import { mount } from './ui/app';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const signIn = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
const app = mount(root, { signIn });
if (signIn) void import('./ui/account').then((m) => m.mountAccount(app, root));
