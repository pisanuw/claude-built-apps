/**
 * Netlify Scheduled Function `purge` (AC-36), bundled by scripts/build-function.mjs into netlify/functions/purge.mjs,
 * which also appends its schedule, `export const config = { schedule: "@daily" }` (Netlify reads it from the function
 * file; deploy/target.yml needs no setting). The public Supabase URL and anon key are baked in at build time, as for
 * `api`, or set on the site. A failed run throws, so Netlify's log shows it; a run logs nothing else.
 */
import { envValues } from './netlify';
import { runPurge } from './purge';

declare const __SUPABASE_URL__: string;
declare const __SUPABASE_ANON_KEY__: string;

export default async function purge(): Promise<Response> {
  const baked = { url: typeof __SUPABASE_URL__ === 'string' ? __SUPABASE_URL__ : '', key: typeof __SUPABASE_ANON_KEY__ === 'string' ? __SUPABASE_ANON_KEY__ : '' };
  const { url, key } = envValues(process.env, baked);
  const counts = await runPurge(url, key, fetch);
  return Response.json(counts);
}
