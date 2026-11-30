/** Starts the page. The light and dark switch is defined first, before the header is drawn. */
import './lib/hw-theme.js';
import './ui/styles.css';
import { mount } from './ui/app';
import { supabaseHistory } from './lib/history';
import { supabaseKeys } from './lib/keys';
import { supabaseData } from './lib/data';
import { getSupabase, hasSupabase } from './lib/supabase';

const root = document.getElementById('app');
if (!root) throw new Error('index.html needs <div id="app">');
const client = hasSupabase() ? getSupabase() : null;
mount(root, {
  client,
  checkUrl: (import.meta.env.VITE_CHECK_URL as string | undefined) || null,
  // Each person gets a store of their own that names them in every call; row level security keeps it to their rows (AC-57 to AC-63, R6.1-1).
  history: client ? (user) => supabaseHistory(client, user.id) : undefined,
  keys: client ? (user) => supabaseKeys(client, user.id) : undefined,
  data: client ? (user) => supabaseData(client, user.id) : undefined,
});
