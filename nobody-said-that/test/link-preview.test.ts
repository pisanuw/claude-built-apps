/**
 * The link preview (og: and twitter: tags, the canonical link and public/og.png), read from a real `vite build`: the
 * deploy publishes `dist/`, and a crawler reads the HTML only.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let dist = '';
beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'nst-preview-'));
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    stdio: 'pipe',
  });
}, 120_000);
afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('the link preview: what a crawler reads in the built page, without running a script', () => {
  const site = 'https://nobody-said-that.hintwise.org/';
  const head = () => {
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    return html.slice(0, html.indexOf('</head>')).replace(/<!--[\s\S]*?-->/g, '');
  };
  /** The value of a tag that must be there exactly once. */
  const one = (attr: 'property' | 'name', key: string) => {
    const found = [...head().matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)" />`, 'g'))];
    expect(found, `${attr}="${key}"`).toHaveLength(1);
    return found[0][1];
  };

  it('holds each og: and twitter: tag once, with the page\'s own title and description and absolute addresses', () => {
    const title = head().match(/<title>([^<]*)<\/title>/)![1];
    const description = one('name', 'description');
    expect(one('property', 'og:type')).toBe('website');
    expect(one('property', 'og:site_name')).toBe('HintWise');
    expect(one('property', 'og:url')).toBe(site);
    expect(one('property', 'og:title')).toBe(title);
    expect(one('property', 'og:description')).toBe(description);
    expect(one('property', 'og:image')).toBe(`${site}og.png`);
    expect(one('property', 'og:image:alt').length).toBeGreaterThan(40);
    expect(one('name', 'twitter:card')).toBe('summary_large_image');
    expect(one('name', 'twitter:title')).toBe(title);
    expect(one('name', 'twitter:description')).toBe(description);
    expect(one('name', 'twitter:image')).toBe(`${site}og.png`);
    expect(head().match(/<link rel="canonical"[^>]*>/g)).toEqual([`<link rel="canonical" href="${site}" />`]);
  });

  it('the image is in the build at the path the tags name: a PNG of the size they give, under 250 KB', () => {
    const png = fs.readFileSync(path.join(dist, new URL(one('property', 'og:image')).pathname));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect([one('property', 'og:image:width'), one('property', 'og:image:height')]).toEqual(['1200', '630']);
    expect(png.length).toBeLessThan(250 * 1024);
  });
});
