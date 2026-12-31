import { describe, expect, it } from 'vitest';
import { ALERT_FROM, ALERT_LIMITS, alertDue, alertEmail, bypassAlertEmail, dueAlerts, triggeredAlerts, type AlertCounts } from '../src/signin/alerts.ts';
import {
  appDisplayName,
  BRAND_INDIGO,
  CODE_STYLE,
  PREHEADER_FILLER,
  PREHEADER_STYLE,
  emailChangeCurrentEmail,
  emailChangeNewEmail,
  emailLogoUrl,
  escapeHtml,
  footerHtml,
  footerText,
  headerHtml,
  inviteEmail,
  noticeEmail,
  recoveryEmail,
  renderEmail,
  signInEmail,
  signupEmail,
  SIGN_IN_FROM,
  STUDIO_LABEL,
  STUDIO_URL,
  SUPPORT_EMAIL,
} from '../src/signin/email.ts';
import type { EmailMessage } from '../src/signin/resend.ts';
import mainEmails from './fixtures/sign-in-emails-main.json';
import { MORE_APPS_NEW, MORE_APPS_OLD, withOldMoreAppsLink } from './hook-matrix.ts';

const NOW = new Date('2026-11-10T12:00:00Z');
const counts = (over: Partial<AlertCounts> = {}): AlertCounts => ({ ip_addresses_1h: 1, browser_addresses_1h: 1, email_requests_1h: 1, ip_challenge_failures_1h: 0, sent_1h: 1, alerts: {}, ...over });
const hashes = { email_hash: 'e'.repeat(64), ip_hash: 'a'.repeat(64), browser_hash: 'b'.repeat(64) };

describe('the sign-in email', () => {
  const link = 'https://paste-md.hintwise.org/?token_hash=abc&type=email';
  it('names the app when the slug is the link\'s own subdomain', () => {
    expect(appDisplayName('paste-md', 'https://paste-md.hintwise.org/x')).toBe('Paste Md');
    expect(appDisplayName('free-money', 'https://paste-md.hintwise.org/')).toBeNull();
    expect(appDisplayName('x', 'not a url')).toBeNull();
  });
  it('has the link, the expiry and the ignore line in text and HTML', () => {
    const m = signInEmail('ann@example.com', link, 'Paste Md');
    expect(m.from).toBe(SIGN_IN_FROM);
    expect(m.to).toEqual(['ann@example.com']);
    expect(m.subject).toBe('Your sign-in link for Paste Md');
    expect(m.text).toContain('sign in to Paste Md (paste-md.hintwise.org)');
    expect(m.text).toContain(`\n\n${link}\n\n`);
    expect(m.text).toContain('expires in about an hour. If you did not ask for it, ignore this email.');
    expect(m.text).not.toMatch(/\d{1,2}:\d{2}/);
    expect(m.html).toContain('href="https://paste-md.hintwise.org/?token_hash=abc&amp;type=email"');
    expect(m.html).toContain('ignore this email');
  });
  it('names another site when the link goes through Auth (the hook)', () => {
    const m = signInEmail('ann@example.com', 'https://ref.supabase.co/auth/v1/verify?token=t&type=magiclink', null, 'how-of-happiness.netlify.app');
    expect(m.text).toContain('sign in to how-of-happiness.netlify.app:');
  });
  it('has the hook\'s sign-up and recovery emails (it has no code email: Auth\'s code is never sent, 22 Nov 2026)', () => {
    const s1 = signupEmail('ann@example.com', 'https://ref.supabase.co/auth/v1/verify?token=t&type=signup', 'wcv.example.org');
    expect(s1.subject).toBe('Confirm your email address');
    expect(s1.text).toContain('To finish signing up at wcv.example.org, confirm your email address:');
    const r = recoveryEmail('ann@example.com', 'https://ref.supabase.co/auth/v1/verify?token=t&type=recovery');
    expect(r.subject).toBe('Reset your password');
    for (const m of [s1, r]) expect(m.from).toBe(SIGN_IN_FROM);
  });
  it('puts the code first in the body when the app has the code box: text and a large monospace block, then the link', () => {
    const page = 'https://paste-md.hintwise.org/';
    const m = signInEmail('ann@example.com', link, 'Paste Md', undefined, {}, { code: '004217', page });
    expect(m.text).toBe(
      [
        'Your sign-in code for Paste Md is in this email. Type it in the browser where you asked for it.',
        'Here is your code to sign in to Paste Md (paste-md.hintwise.org). It works only in the browser where you asked for it, and only once. Do not share it with anyone: nobody from HintWise will ever ask you for it. If you did not ask for it, ignore this email.',
        '004217',
        // The way back names the template's own label.
        `The code works for 10 minutes. Closed that tab? Open this page in that same browser and choose "Type a code I asked for in this browser": ${page}`,
        'Or sign in with this link instead. It works in any browser, for about an hour.',
        link,
      ].join('\n\n') + `\n\n----\n${m.text.split('\n\n----\n')[1]}`,
    );
    expect(m.text).toContain('Or sign in with this link instead. It works in any browser, for about an hour.');
    expect(m.text).toContain(`\n\n${link}\n\n`);
    expect(m.text.indexOf('004217')).toBeLessThan(m.text.indexOf(link));
    expect(m.text).toContain('If you did not ask for it, ignore this email.');
    expect(m.text).toContain('You got this because someone asked to sign in to Paste Md with this address.');
    expect(m.html).toContain(`<p style="${CODE_STYLE}">004217</p>`);
    expect(CODE_STYLE).toMatch(/monospace;font-size:32px;/);
    expect(CODE_STYLE).toContain('user-select:all');
    expect(m.html).toContain(`<a class="hw-link" href="${page}"`);
    expect(m.html).toContain('href="https://paste-md.hintwise.org/?token_hash=abc&amp;type=email"');
    expect(m.html.indexOf('004217')).toBeLessThan(m.html.indexOf('token_hash=abc'));
    const plain = signInEmail('ann@example.com', link, null, undefined, {}, { code: '004217', page });
    expect(plain.text).toContain('Here is your code to sign in to paste-md.hintwise.org. It works only');
  });
  it('keeps the code out of the subject and the inbox preview: the subject is the link-only email\'s, so a mailbox threads them', () => {
    const page = 'https://paste-md.hintwise.org/';
    for (const [code, app] of [['004217', 'Paste Md'], ['987650', null]] as const) {
      const m = signInEmail('ann@example.com', link, app, undefined, {}, { code, page });
      const linkOnly = signInEmail('ann@example.com', link, app);
      expect(m.subject).toBe(linkOnly.subject);
      expect(m.subject).toBe(app ? 'Your sign-in link for Paste Md' : 'Your sign-in link');
      for (const d of new Set(code)) expect(m.subject).not.toContain(d);
      expect(m.html).toContain(`<title>${m.subject}</title>`);
      // The preview line: a hidden preheader first in the body, without the code, then blank filler.
      const body = m.html.slice(m.html.indexOf('<body'));
      const pre = body.match(/^<body[^>]*><div style="([^"]*)">([^<]*)<\/div>/)!;
      expect(pre[1]).toBe(PREHEADER_STYLE);
      expect(pre[2].startsWith(`Your sign-in code for ${app ?? 'paste-md.hintwise.org'} is in this email. Type it in the browser where you asked for it.`)).toBe(true);
      expect(pre[2].endsWith(PREHEADER_FILLER)).toBe(true);
      expect(pre[2].slice(0, -PREHEADER_FILLER.length)).not.toMatch(/[0-9]/); // no digit at all, so no part of the code
      expect(pre[2]).not.toContain(code);
      expect(m.html.indexOf(code)).toBeGreaterThan(m.html.indexOf(PREHEADER_FILLER) + PREHEADER_FILLER.length);
      expect(m.text.startsWith(pre[2].slice(0, -PREHEADER_FILLER.length))).toBe(true); // the text part leads with the same line
      expect(m.text).toContain(`\n\n${code}\n\n`);
    }
    // In the text part, the code comes past what any client takes for a preview (JMAP: up to 256
    // characters, from either part), with no digit before it: for the shortest host and a long name.
    const cases: Array<[string, string | null, string]> = [
      ['https://localhost/?token_hash=abc&type=email', null, '010101'],
      ['https://paste-md.hintwise.org/?token_hash=abc&type=email', 'Paste Md', '989898'],
      ['https://a-very-long-app-name-for-small-business-owners.hintwise.org/?token_hash=abc&type=email', 'A Very Long App Name For Small Business Owners', '123456'],
    ];
    const at: number[] = [];
    for (const [href, app, code] of cases) {
      const m = signInEmail('ann@example.com', href, app, undefined, {}, { code, page });
      const first = m.text.indexOf(code);
      at.push(first);
      expect(first).toBeGreaterThanOrEqual(300);
      expect(m.text.slice(0, first)).not.toMatch(/[0-9]/);
      expect(m.html.slice(0, m.html.indexOf(`>${code}<`))).not.toContain(code);
    }
    expect(at[0]).toBe(Math.min(...at)); // the unnamed short host is the closest call
    expect(PREHEADER_STYLE).toContain('display:none');
    expect(signInEmail('ann@example.com', link, 'Paste Md').html).not.toContain(PREHEADER_STYLE);
  });
  it('leaves the link-only email and the hook\'s magic link byte for byte as on main before the code (22 Nov 2026), but for the More apps link', () => {
    // test/fixtures/sign-in-emails-main.json: these same calls rendered by main's email.ts at 4864b8a.
    // Its codeEmail and reauthenticationEmail entries went with those emails on 22 Nov 2026: no email
    // carries Auth's code any more (test/fixtures/hook-plans-main.json pins every hook email).
    // The More apps link moved to hintwise.org on 10 Dec 2026; withOldMoreAppsLink puts the old one
    // back (and throws unless the new one is there exactly once), so every other byte is still main's.
    const look = { optOutUrl: 'https://auth.hintwise.org/functions/v1/email-optout?t=v1.abc.sig', logoUrl: 'https://auth.hintwise.org/storage/v1/object/public/brand/hintwise-wordmark-email@2x.png' };
    const href = 'https://pluck-lab.hintwise.org/app?token_hash=hashed-1&type=email&email_hint=a***%40example.com';
    expect(withOldMoreAppsLink(signInEmail('Ann+news@Example.com', href, 'Pluck Lab', undefined, look))).toEqual(mainEmails.signInLinkOnly);
    expect(withOldMoreAppsLink(signInEmail('ann@example.com', href, null))).toEqual(mainEmails.signInLinkOnlyPlain);
    expect(withOldMoreAppsLink(signInEmail('ann@example.com', 'https://ref.supabase.co/auth/v1/verify?token=t&type=magiclink', null, 'wcv.example.org', look))).toEqual(mainEmails.hookMagicLink);
    expect(Object.keys(mainEmails)).toEqual(['signInLinkOnly', 'signInLinkOnlyPlain', 'hookMagicLink']);
  });
  it('sends the link alone without a code', () => {
    for (const m of [signInEmail('ann@example.com', link, 'Paste Md'), signInEmail('ann@example.com', link, 'Paste Md', undefined, {}, null)]) {
      expect(m.subject).toBe('Your sign-in link for Paste Md');
      expect(m.text).not.toContain('code');
      expect(m.html).not.toContain(CODE_STYLE);
    }
  });
  it('uses the plain subject when the app is not known', () => {
    const m = signInEmail('ann@example.com', link, null);
    expect(m.subject).toBe('Your sign-in link');
    expect(m.text).toContain('sign in to paste-md.hintwise.org:');
  });
  it('escapes everything in the HTML', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const m = renderEmail({ to: 'a@b.org', subject: 's', intro: ['<b>hi</b>'], code: '<1>', outro: ['bye & go'] });
    expect(m.html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    expect(m.html).toContain('&lt;1&gt;');
    expect(m.html).toContain('bye &amp; go');
    expect(m.text).toBe('<b>hi</b>\n\n<1>\n\nbye & go\n');
    expect(m.html).not.toContain('<hr');
  });
});

describe('alert rules', () => {
  it('stay quiet below every threshold', () => {
    expect(triggeredAlerts(counts({ ip_addresses_1h: 4, browser_addresses_1h: 4, email_requests_1h: 4, ip_challenge_failures_1h: 2, sent_1h: 100 }))).toEqual([]);
  });
  it('fire at the thresholds', () => {
    expect(triggeredAlerts(counts({ ip_addresses_1h: ALERT_LIMITS.addressesPerHour }))).toEqual(['many-addresses']);
    expect(triggeredAlerts(counts({ browser_addresses_1h: 5 }))).toEqual(['many-addresses']);
    expect(triggeredAlerts(counts({ email_requests_1h: 5 }))).toEqual(['address-repeated']);
    expect(triggeredAlerts(counts({ ip_challenge_failures_1h: 3 }))).toEqual(['challenge-failures']);
    expect(triggeredAlerts(counts({ sent_1h: 101 }))).toEqual(['volume']);
    expect(triggeredAlerts(counts({ ip_addresses_1h: '9' as unknown as number, email_requests_1h: 7, ip_challenge_failures_1h: 4, sent_1h: 500 }))).toEqual(['many-addresses', 'address-repeated', 'challenge-failures', 'volume']);
  });
  it('ignore the IP counts when the IP is unknown', () => {
    expect(triggeredAlerts(counts({ ip_addresses_1h: 50, ip_challenge_failures_1h: 50 }), false)).toEqual([]);
  });
  it('send each kind at most once an hour', () => {
    expect(alertDue(null, NOW)).toBe(true);
    expect(alertDue('garbage', NOW)).toBe(true);
    expect(alertDue('2026-11-10T11:30:00Z', NOW)).toBe(false);
    expect(alertDue('2026-11-10T11:00:00Z', NOW)).toBe(true);
    const c = counts({ email_requests_1h: 6, sent_1h: 200, alerts: { 'address-repeated': '2026-11-10T11:59:00Z', volume: '2026-11-10T09:00:00Z' } });
    expect(dueAlerts(c, NOW)).toEqual(['volume']);
    expect(dueAlerts(counts({ sent_1h: 200, alerts: undefined }), NOW)).toEqual(['volume']);
  });
});

describe('alert emails', () => {
  it('go from builder@hintwise.org with counts and short hashes, no raw IP or address', () => {
    const m = alertEmail('many-addresses', counts({ ip_addresses_1h: 7, browser_addresses_1h: 2 }), { hashes, email: 'ann@example.com', app: 'paste-md', outcome: 'wait' }, 'owner@x.org');
    expect(m.from).toBe(ALERT_FROM);
    expect(m.to).toEqual(['owner@x.org']);
    expect(m.subject).toBe('HintWise sign-in alert: one IP or browser asked for many addresses');
    expect(m.text).toContain('7 different addresses (IP hash aaaaaaaaaaaaaaaa)');
    expect(m.text).toContain('2 different addresses (browser hash bbbbbbbbbbbbbbbb)');
    expect(m.text).toContain("where ip_hash like 'aaaaaaaaaaaaaaaa%'");
    expect(m.text).toContain('app paste-md, outcome wait');
    expect(m.text).not.toContain('ann@example.com');
  });
  it('point at the browser rows when the IP is unknown', () => {
    const m = alertEmail('many-addresses', counts({ browser_addresses_1h: 6 }), { hashes, ipKnown: false }, 'o@x.org');
    expect(m.text).not.toContain('IP hash');
    expect(m.text).toContain("where browser_hash like 'bbbbbbbbbbbbbbbb%'");
    expect(m.text).toContain('app (unknown), outcome (unknown)');
  });
  it('name the address only for the repeated-address alert', () => {
    const m = alertEmail('address-repeated', counts({ email_requests_1h: 6 }), { hashes, email: 'ann@example.com' }, 'o@x.org');
    expect(m.text).toContain('links for ann@example.com were asked for 6 times');
    expect(m.text).toContain("email_hash like 'eeeeeeeeeeeeeeee%'");
    expect(alertEmail('address-repeated', counts(), { hashes: { ...hashes, email_hash: null } }, 'o@x.org').text).toContain('links for one address');
  });
  it('report failed challenges and volume', () => {
    expect(alertEmail('challenge-failures', counts({ ip_challenge_failures_1h: 4 }), { hashes }, 'o@x.org').text).toContain('4 Turnstile checks failed from one IP');
    const v = alertEmail('volume', counts({ sent_1h: 150 }), { hashes }, 'o@x.org');
    expect(v.text).toContain('150 sign-in links went out in the last hour');
    expect(v.text).not.toContain('select created_at');
  });
  it('report a bypass with the hashed address and the return host', () => {
    const m = bypassAlertEmail('o@x.org', { emailHash: 'c'.repeat(64), actionType: 'magiclink', redirectHost: 'old-app.netlify.app' });
    expect(m.subject).toBe('HintWise sign-in alert: a sign-in email went around sign-in-link');
    expect(m.text).toContain('email a magiclink directly');
    expect(m.text).toContain('Address hash cccccccccccccccc; return page old-app.netlify.app.');
    const none = bypassAlertEmail('o@x.org', { emailHash: null, actionType: 'signup', redirectHost: null });
    expect(none.text).toContain('Address hash (none); return page (none).');
    expect(none.text).not.toContain('select created_at');
  });
});

const LOGO = 'https://auth.hintwise.org/storage/v1/object/public/brand/hintwise-wordmark-email@2x.png';
const STOP = 'https://auth.hintwise.org/functions/v1/email-optout?t=v1.abc.def';
const look = { optOutUrl: STOP, logoUrl: LOGO };
const footerOf = (m: EmailMessage): string[] => m.text.split('\n----\n')[1].trim().split('\n');

describe('the footer', () => {
  const HOOK = 'https://ref.supabase.co/auth/v1/verify?token=t&type=x';
  const cases: Array<[string, EmailMessage, string]> = [
    ['sign-in link', signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/?token_hash=a', 'Pluck Lab', undefined, look), "You got this because someone asked to sign in to Pluck Lab with this address. If it wasn't you, ignore it: nothing happens."],
    ['hook magic link', signInEmail('ann@example.com', HOOK, null, 'wcv.example.org', look), 'You got this because someone asked to sign in to wcv.example.org with this address.'],
    ['signup', signupEmail('ann@example.com', HOOK, 'wcv.example.org', look), "You got this because someone signed up at wcv.example.org with this address. If it wasn't you, ignore it: the address stays unconfirmed."],
    ['recovery', recoveryEmail('ann@example.com', HOOK, 'wcv.example.org', look), 'reset the password of the account with this address on wcv.example.org. If it wasn\'t you, ignore it: the password stays the same.'],
    ['invite', inviteEmail('ann@example.com', HOOK, 'pluck-lab.hintwise.org', look), 'You got this because someone invited this address to an account on pluck-lab.hintwise.org.'],
    ['email change, current', emailChangeCurrentEmail('ann@example.com', 'new@example.com', HOOK, null, look), 'move the account with this address to another address. If it wasn\'t you, ignore it and change your password'],
    ['email change, new', emailChangeNewEmail('new@example.com', HOOK, null, look), 'You got this because someone asked to use this address for an account.'],
    ['notification', noticeEmail('ann@example.com', 'password_changed_notification', 'pluck-lab.hintwise.org', look), 'You got this because the account with this address on pluck-lab.hintwise.org changed, and every change is reported to its address.'],
  ];
  it.each(cases)('%s: why, support, about and stop, in that order, in text and HTML', (_name, m, why) => {
    const lines = footerOf(m);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain(why);
    expect(lines[1]).toBe('Questions or trouble signing in? support@hintwise.org (or just reply).');
    expect(lines[2]).toBe('HintWise builds tools for small businesses, startups and educators. More apps: https://hintwise.org/');
    expect(lines[3]).toBe(`Stop all email from HintWise (sign-in links too): ${STOP}`);
    const foot = m.html.slice(m.html.indexOf('<hr'));
    const at = (needle: string) => foot.indexOf(needle);
    expect(at(escapeHtml(why))).toBeGreaterThan(0);
    expect(at(escapeHtml(why))).toBeLessThan(at('Questions or trouble signing in?'));
    expect(at('Questions or trouble signing in?')).toBeLessThan(at('HintWise builds tools'));
    expect(at('HintWise builds tools')).toBeLessThan(at('Stop all email from HintWise</a> (sign-in links too)'));
    expect(foot).toContain('<a class="hw-link" href="mailto:support@hintwise.org"');
    expect(foot).toContain('<a class="hw-link" href="https://hintwise.org/" style="color:#312E81;text-decoration:underline">hintwise.org</a>');
    expect(m.text + m.html).not.toContain('studio.hintwise.org');
    expect(foot).toContain(`<a class="hw-link" href="${escapeHtml(STOP)}"`);
    expect(m.reply_to).toBe(SUPPORT_EMAIL);
    expect(m.from).toBe(SIGN_IN_FROM);
  });
  it('links More apps to hintwise.org, named by its host, as the sites\' footer does since 7 Dec 2026', () => {
    expect(STUDIO_URL).toBe('https://hintwise.org/');
    expect(STUDIO_LABEL).toBe(new URL(STUDIO_URL).hostname);
    // Both footer forms, with and without an opt-out link or an app's own stop line.
    for (const opts of [{}, { appStop: { label: 'Stop Pluck Lab email', url: 'https://pluck-lab.hintwise.org/stop' } }]) {
      for (const optOut of [null, 'https://auth.hintwise.org/functions/v1/email-optout?t=v1.abc.sig']) {
        const text = footerText('Why.', optOut, opts).join('\n');
        const html = footerHtml('Why.', optOut, opts);
        expect(text.split(MORE_APPS_NEW.text)).toHaveLength(2);
        expect(html.split(MORE_APPS_NEW.html)).toHaveLength(2);
        expect(text + html).not.toContain(MORE_APPS_OLD.text);
        expect(text + html).not.toContain('studio.hintwise.org');
      }
    }
  });
  it('puts the old More apps link back only where the new one is, exactly once', () => {
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab');
    const old = withOldMoreAppsLink(m);
    expect(old.text).toContain(MORE_APPS_OLD.text);
    expect(old.html).toContain(MORE_APPS_OLD.html);
    expect(old.text.replace(MORE_APPS_OLD.text, MORE_APPS_NEW.text)).toBe(m.text);
    expect(() => withOldMoreAppsLink(old)).toThrow(/once/);
    expect(() => withOldMoreAppsLink({ text: m.text + m.text, html: m.html })).toThrow(/2 time/);
    expect(() => withOldMoreAppsLink({ text: 'no footer', html: m.html })).toThrow(/0 time/);
  });
  it('names support instead of a link when there is no opt-out link', () => {
    expect(footerText('Why.', null)[3]).toBe('To stop all email from HintWise (sign-in links too), write to support@hintwise.org.');
    expect(footerHtml('Why.', undefined)).toContain('To stop all email from HintWise (sign-in links too), write to <a class="hw-link" href="mailto:support@hintwise.org"');
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab');
    expect(footerOf(m)[3]).toContain('write to support@hintwise.org');
  });
  it('escapes the why line and the opt-out link', () => {
    const h = footerHtml('<b>"x"</b>', 'https://auth.hintwise.org/x?t=a&b="c"');
    expect(h).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(h).toContain('href="https://auth.hintwise.org/x?t=a&amp;b=&quot;c&quot;"');
    const m = signupEmail('ann@example.com', 'https://x/', '<script>.example', look);
    expect(m.html).not.toContain('<script>');
  });
  it('ends the body without a "HintWise" sign-off: the header names it', () => {
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab', undefined, look);
    expect(m.text.split('\n----\n')[0]).toMatch(/ignore this email\.\n*$/);
    expect(m.text).not.toMatch(/\n\nHintWise\n/);
    expect(m.html).not.toContain('<p>HintWise</p>');
    expect(m.html.match(/>HintWise</g)).toBeNull();
    expect(m.html).toContain('alt="HintWise"');
    const plain = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab');
    expect(plain.html.match(/>HintWise</g)).toHaveLength(1);
  });
  it('sets no colour on body text, and keeps the owner\'s alerts without a footer', () => {
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab', undefined, look);
    expect(m.html).toMatch(/<body style="[^"]*"/);
    expect(m.html.match(/<body style="([^"]*)"/)![1]).not.toContain('color');
    const alert = renderEmail({ to: 'o@x.org', subject: 's', intro: ['i'], outro: [] });
    expect(alert.text).not.toContain('----');
    expect(alert.reply_to).toBe(SUPPORT_EMAIL);
  });
});

describe('the header and the brand colours', () => {
  it('shows the logo at 100x28 with alt text, on a white panel', () => {
    const h = headerHtml(LOGO);
    expect(h).toContain(`<img src="${LOGO}" width="100" height="28" alt="HintWise"`);
    expect(h).toContain('bgcolor="#ffffff"');
    expect(h).toContain('role="presentation"');
    // With images off, the alt text reads as the wordmark.
    expect(h).toContain(`color:${BRAND_INDIGO};font-size:18px;font-weight:bold`);
  });
  it('falls back to the text wordmark: HintWise, deep indigo, bold, 18px', () => {
    for (const none of [null, undefined, '']) {
      expect(headerHtml(none)).toBe('<p class="hw-brand" style="margin:0 0 20px;color:#312E81;font-size:18px;font-weight:bold;line-height:28px">HintWise</p>');
    }
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab');
    expect(m.html.indexOf('class="hw-brand"')).toBeLessThan(m.html.indexOf('Here is your link'));
  });
  it('puts the logo first in every visitor email when it is set', () => {
    const m = recoveryEmail('ann@example.com', 'https://x.example/', 'x.example', { logoUrl: LOGO });
    expect(m.html.indexOf('<img')).toBeLessThan(m.html.indexOf('Someone asked'));
  });
  it('colours the button and links deep indigo, never the old blue, and lightens them in dark mode', () => {
    const m = signInEmail('ann@example.com', 'https://pluck-lab.hintwise.org/', 'Pluck Lab', undefined, look);
    expect(m.html).toContain('background-color:#312E81;color:#ffffff');
    expect(m.html).not.toMatch(/#1d4ed8/i);
    expect(m.html).not.toMatch(/#FF7A45/i);
    expect(m.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(m.html).toContain('@media (prefers-color-scheme:dark){.hw-brand{color:#E0E7FF !important}.hw-link{color:#A5B4FC !important}}');
    expect(m.html).toContain('<html lang="en">');
    expect(m.html).toContain('<title>Your sign-in link for Pluck Lab</title>');
  });
  it('accepts EMAIL_LOGO_URL only as https on hintwise.org', () => {
    expect(emailLogoUrl(LOGO)).toBe(LOGO);
    expect(emailLogoUrl(` ${LOGO} `)).toBe(LOGO);
    expect(emailLogoUrl('https://hintwise.org/logo.png')).toBe('https://hintwise.org/logo.png');
    for (const bad of [undefined, null, '', 'not a url', 'http://auth.hintwise.org/x.png', 'https://evil.example/x.png', 'https://hintwise.org.evil.example/x.png', 'https://u:p@auth.hintwise.org/x.png', 'https://auth.hintwise.org:8443/x.png', 'javascript:alert(1)', `https://auth.hintwise.org/${'a'.repeat(600)}`]) {
      expect(emailLogoUrl(bad), String(bad)).toBeNull();
    }
    expect(emailLogoUrl('https://auth.hintwise.org/a b"<.png')).toBe('https://auth.hintwise.org/a%20b%22%3C.png');
  });
});
