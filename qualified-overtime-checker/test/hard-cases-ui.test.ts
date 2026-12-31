// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Files, MemoryFileStore } from '../src/store/stores';
import { mountApp, type AuthHooks } from '../src/ui/app';

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 25; i++) await tick();
};
let root: HTMLElement;
const status = () => root.querySelector('p.status')?.textContent;

async function mount(hooks?: AuthHooks) {
  const browser = new MemoryFileStore('browser');
  let n = 0;
  await mountApp(root, { files: new Files(browser), auth: hooks, newId: () => `id${++n}`, confirm: () => true, saveDelay: 0 });
  await settle();
  return browser;
}

async function importCsv(text: string) {
  const input = root.querySelector('#hours-file') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([text], 'a.csv')] });
  input.dispatchEvent(new Event('change'));
  await settle();
}

function change(id: string, value: string) {
  const el = root.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement;
  el.value = value;
  el.dispatchEvent(new Event('change'));
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '<main id="app"></main>';
  root = document.getElementById('app') as HTMLElement;
});

const CSV = [
  'Employee,Date,Pay Type,Hours,Rate,Amount,Pay Date',
  ...[2, 3, 4, 5, 6].map((d) => `Rosa,2026-03-0${d},Server,9,2.13,,2026-03-13`),
  'Rosa,2026-03-06,Tips,,,300,2026-03-13',
  'Rosa,2026-03-04,Night differential,4,1.5,,2026-03-13',
  'Rosa,2026-03-31,Quarterly bonus,,,130,2026-04-10',
  'Rosa,2026-09-30,Quarterly bonus,,,80,2026-10-09',
].join('\n');

describe('milestone 3 in the page', () => {
  it('reports bonus, differential and tips lines, and opens the settings', async () => {
    await mount();
    await importCsv(CSV);
    const report = root.querySelector('.report')?.textContent ?? '';
    expect(report).toContain('2 bonus or commission lines are spread over the weeks they were earned in');
    expect(report).toContain('1 shift differential or premium line is added to its week\u2019s pay.');
    expect(report).toContain('1 line is a tip, gift, discretionary bonus or expense');
    expect(root.querySelector('details.more')?.hasAttribute('open')).toBe(true);
    // Week bonus period: both bonuses fall on weeks with no hours.
    expect(root.querySelector('.warn')?.textContent).toMatch(/2 bonuses fell on no worked week/);
  });

  it('changes the minimum wage, the bonus period and the spreading', async () => {
    const browser = await mount();
    await importCsv(CSV);
    const bad = change('min-wage', 'lots');
    await settle();
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(status()).toBe('"lots" is not an hourly wage.');
    change('min-wage', '16.66');
    await settle();
    expect(status()).toBe('Tip-credit hours now count at $16.66 an hour.');
    change('bonus-period', 'quarter');
    await settle();
    expect(status()).toBe('Bonuses re-spread over their period.');
    expect(root.querySelector('.warn')?.textContent ?? '').toMatch(/1 bonus fell on no worked week of its period/);
    change('bonus-alloc', 'per-hour');
    await settle();
    const saved = await browser.get('id1');
    expect(saved?.settings).toMatchObject({ minimumWage: 16.66, bonusPeriod: 'quarter', bonusAllocation: 'per-hour' });
  });

  it('mounts sign-in at the right of the header\'s top bar, and points to it until signed in', async () => {
    let cb: (u: { id: string; email: string | null } | null) => void = () => {};
    let mounted: HTMLElement | null = null;
    const hooks: AuthHooks = {
      mount: (el) => {
        mounted = el;
        el.append(Object.assign(document.createElement('button'), { textContent: 'Magic link' }));
      },
      onUser: (c) => (cb = c),
      accountStore: () => new MemoryFileStore('account'),
    };
    await mount(hooks);
    const area = root.querySelector('header .top-bar > .top-auth') as HTMLElement;
    expect(mounted).toBe(area);
    expect(area.getAttribute('aria-label')).toBe('Account');
    // The light and dark mode switch comes between the title and sign-in.
    expect(area.previousElementSibling?.tagName).toBe('HW-THEME-TOGGLE');
    expect(area.previousElementSibling?.previousElementSibling?.tagName).toBe('H1');
    expect(root.querySelector('.email-toggle')).toBeNull(); // the template's "Magic link" opens the email form now
    expect(root.textContent).toContain('Sign in at the top of the page');
    cb({ id: 'u', email: 'a@x.org' });
    await settle();
    expect(root.textContent).not.toContain('Sign in at the top of the page');
  });
});
