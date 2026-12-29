/**
 * Line Break's entry: the theme switch first (so its element is defined before the header upgrades), the stylesheet,
 * then the page (src/ui/start.ts). Sign-in and the account are used only when the build has the Supabase values
 * (deploy/target.yml).
 */
import './lib/hw-theme.js';
import './styles.css';
import { supabaseAccount, type DataClient } from './lib/account-api';
import { getSupabase, hasSupabase } from './lib/supabase';
import { supabaseRules } from './lib/rule-api';
import { supabaseTeach, type TeachClient } from './lib/teach-api';
import { startApp } from './ui/start';

startApp(
  document,
  hasSupabase()
    ? {
        client: getSupabase(),
        accountFor: (token) => supabaseAccount(getSupabase() as unknown as DataClient, undefined, token),
        rulesFor: (token) => supabaseRules(getSupabase() as unknown as DataClient, token),
        teachFor: (token) => supabaseTeach(getSupabase() as unknown as TeachClient, token),
      }
    : {},
);
