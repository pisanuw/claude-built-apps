/** Starts the page. The light and dark switch is defined first, before the header is drawn. */
import './lib/hw-theme.js';
import './styles.css';
import { mountSignIn } from './lib/auth';
import { hasSupabase } from './lib/supabase';
import { mountApp } from './ui/app';
import { workerRunner } from './ui/runner';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
mountApp(root, {
  runMatch: workerRunner(),
  // Sign-in appears only in a build with the public Supabase values (deploy/target.yml); preview builds stay offline.
  mountSignIn: hasSupabase() ? (el) => void mountSignIn(el) : undefined,
});
