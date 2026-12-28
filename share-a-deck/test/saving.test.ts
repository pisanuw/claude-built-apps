// @vitest-environment jsdom
/**
 * The pieces of milestone 5a's saving under jsdom: the dialog (labelled, the focus kept inside, Escape, the focus
 * back), the share panel ("Copy link" with and without the clipboard, "Stop sharing" asks first), and the saver's
 * answers when the person changes or the database refuses (AC-58, AC-59, AC-62).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryWorld, DeckRefusal, type DeckRepository } from '../src/lib/repository';
import { ask } from '../src/ui/dialog';
import { makeSaver, refusalNode, sharePanel } from '../src/ui/saving';

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const host = () => {
  document.body.innerHTML = '<main><button id="opener">Open</button><section id="host"></section></main>';
  return document.getElementById('host')!;
};
const key = (el: Element, k: string, shift = false) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
afterEach(() => (document.body.innerHTML = ''));

describe('the dialog', () => {
  it('is labelled, keeps the focus inside on Tab and Shift+Tab, and Escape closes it with the focus back on the opener', async () => {
    const h = host();
    const opener = document.getElementById('opener')!;
    opener.focus();
    const answer = ask({ host: h, title: 'Delete deck', confirm: 'Delete deck' });
    const box = h.querySelector('[role="dialog"]')!;
    expect(box.getAttribute('aria-labelledby')).toBe(box.querySelector('h2')!.id);
    const [ok, cancel] = [...box.querySelectorAll('button')];
    expect(document.activeElement).toBe(ok);
    cancel.focus();
    key(cancel, 'Tab');
    expect(document.activeElement).toBe(ok);
    key(ok, 'Tab', true);
    expect(document.activeElement).toBe(cancel);
    key(cancel, 'a');
    expect(h.querySelector('[role="dialog"]')).not.toBeNull();
    key(cancel, 'Escape');
    expect(await answer).toBe(false);
    expect(h.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('the share panel', () => {
  it('copies with the clipboard, or selects the link for copying by hand when there is none or it refuses', async () => {
    const h = host();
    const written: string[] = [];
    let refuse = false;
    const panel = sharePanel({ code: 'ember777cake', host: h, clipboard: { writeText: async (t) => (refuse ? Promise.reject(new Error('no')) : void written.push(t)) }, stop: async () => null, onStopped: () => undefined });
    h.append(panel);
    const link = panel.querySelector<HTMLInputElement>('.share-link')!;
    expect(link.value).toBe('https://share-a-deck.hintwise.org/#/d/ember777cake');
    expect(link.readOnly).toBe(true);
    panel.querySelector<HTMLButtonElement>('button')!.click();
    await flush();
    expect(written).toEqual(['https://share-a-deck.hintwise.org/#/d/ember777cake']);
    expect(panel.querySelector('.share-status')!.textContent).toBe('The link is copied.');
    refuse = true;
    panel.querySelector<HTMLButtonElement>('button')!.click();
    await flush();
    expect(panel.querySelector('.share-status')!.textContent).toBe('Copy the selected link by hand (Ctrl+C or Command+C).');
    expect(document.activeElement).toBe(link);
    const bare = sharePanel({ code: 'ember777cake', host: h, clipboard: null, stop: async () => null, onStopped: () => undefined });
    h.append(bare);
    bare.querySelector<HTMLButtonElement>('button')!.click();
    expect(bare.querySelector('.share-status')!.textContent).toContain('by hand');
  });

  it('"Stop sharing" asks first, and only a confirmed one stops', async () => {
    const h = host();
    let stops = 0;
    const said: unknown[] = [];
    const panel = sharePanel({ code: 'ember777cake', host: h, stop: async () => (stops++, null), onStopped: (o) => said.push(o) });
    h.append(panel);
    const stop = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Stop sharing')!;
    stop.click();
    // R5a.2-5 (c): the question starts on Cancel, so Enter does not end a link by accident.
    expect(document.activeElement?.textContent).toBe('Cancel');
    [...h.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === 'Cancel')!.click();
    await flush();
    expect(stops).toBe(0);
    stop.click();
    h.querySelector<HTMLButtonElement>('[role="dialog"] button.primary')!.click();
    await flush();
    expect(stops).toBe(1);
    expect(said).toEqual([null]);
  });
});

/** Answers yes to the share question that `p` raises in `h` (AC-87), and returns its outcome. */
async function yes<T>(p: Promise<T>, h: HTMLElement): Promise<T> {
  await flush();
  [...h.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === 'Share deck')?.click();
  return p;
}

describe('the saver', () => {
  const world = new MemoryWorld();
  const A = 'a';
  world.addPerson(A, true);
  const deck = { title: 'T', topic: '', cards: [1, 2, 3, 4, 5].map((n) => ({ t: `W${n}` })), source: 'typed' as const };

  it('drops an answer that arrives after the person changed, and words refusals and failures', async () => {
    let who: string | null = A;
    let repo: DeckRepository = world.repository(A);
    const saver = makeSaver({ person: () => who, repo: () => repo, track: () => undefined });
    const at = { host: host() };
    expect((await saver.save(deck, null, at)).kind).toBe('saved');
    // The person changes while the save is under way.
    let finish: () => void = () => undefined;
    const real = world.repository(A);
    repo = Object.assign(Object.create(real), { create: (d: typeof deck) => new Promise((res) => (finish = () => res(real.create(d)))) });
    const pending = saver.save(deck, null, at);
    await flush();
    who = 'b';
    finish();
    expect((await pending).kind).toBe('stale');
    // Unshare: nobody, a refusal, a failure.
    who = null;
    expect(await saver.unshare('x')).toEqual({ kind: 'signIn' });
    who = A;
    repo = world.repository(A);
    expect(await saver.unshare('nope')).toMatchObject({ kind: 'refused', refusal: { code: 'no_such_deck' } });
    repo = Object.assign(Object.create(real), { unshare: () => Promise.reject(new Error('offline')) });
    expect(await saver.unshare('x')).toEqual({ kind: 'failed' });
    // A lost share_deck after the insert: the outcome carries the deck that was saved (R5a.1-1).
    repo = Object.assign(Object.create(real), { share: () => Promise.reject(new Error('offline')) });
    expect(await yes(saver.share(deck, null, at), at.host)).toMatchObject({ kind: 'failed', deck: { title: 'T' } });
    // A save that never happened carries none.
    repo = Object.assign(Object.create(real), { create: () => Promise.reject(new Error('offline')) });
    expect(await yes(saver.share(deck, null, at), at.host)).toEqual({ kind: 'failed' });
  });

  it('AC-87: Share asks first in a labelled dialog that says what anyone with the link sees; Cancel and Escape save and share nothing, and the focus goes back', async () => {
    const w = new MemoryWorld();
    w.addPerson(A, true);
    const saver = makeSaver({ person: () => A, repo: () => w.repository(A), track: () => undefined });
    const h = host();
    const opener = h.appendChild(document.createElement('button'));
    opener.focus();
    for (const how of ['cancel', 'escape'] as const) {
      const answer = saver.share(deck, null, { host: h, opener });
      await flush();
      const d = h.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(d.getAttribute('aria-modal')).toBe('true');
      expect(document.getElementById(d.getAttribute('aria-labelledby')!)!.textContent).toBe('Share this deck?');
      expect(d.textContent).toContain('Anyone with the link sees the title, the topic note, and the cards with their clues, and nothing about you.');
      // The top-tier recheck (fix 3): a copy made from the link is not reached by Stop sharing or a deletion.
      expect(d.textContent).toContain('A signed-in adult with the link can also keep their own copy with Make my own copy; that copy is theirs, and it stays after you stop sharing or delete your deck.');
      expect(d.contains(document.activeElement)).toBe(true);
      if (how === 'cancel') [...d.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
      else d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(await answer).toEqual({ kind: 'cancelled' });
      expect(document.activeElement).toBe(opener);
      expect([...w.decks.values()]).toHaveLength(0);
    }
    // The nearest case: confirmed, the deck is saved and shared once.
    const answer = saver.share(deck, null, { host: h, opener });
    await flush();
    [...h.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Share deck')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(await answer).toMatchObject({ kind: 'shared' });
    expect([...w.decks.values()].map((d) => !!d.shareCode)).toEqual([true]);
  });

  it('asks the adult question again only for a person who has not confirmed, and a change during the question drops it', async () => {
    world.addPerson('c', false);
    let who: string | null = 'c';
    const saver = makeSaver({ person: () => who, repo: () => world.repository('c'), track: () => undefined });
    const h = host();
    const answer = saver.adult({ host: h });
    await flush();
    expect(h.querySelector('[role="dialog"]')).not.toBeNull();
    who = 'd';
    h.querySelector<HTMLInputElement>('[role="dialog"] input')!.click();
    h.querySelector<HTMLButtonElement>('[role="dialog"] button.primary')!.click();
    expect(await answer).toBe('stale');
    expect(world.people.get('c')!.adultConfirmedAt).toBeNull();
    who = null;
    expect(await saver.adult({ host: h })).toBe(false);
  });

  it('words every refusal code, and a field it cannot place by name only', () => {
    for (const code of ['not_signed_in', 'adult_not_confirmed', 'bad_deck', 'no_such_deck', 'sharing_blocked', 'deck_hidden', 'too_few_cards', 'failed'] as const) {
      expect(refusalNode(new DeckRefusal(code)).textContent!.length).toBeGreaterThan(10);
    }
    const n = refusalNode(new DeckRefusal('not_kid_safe', 'not_kid_safe', [{ field: 'Card 9', category: 'hate' }]));
    expect(n.querySelector('li')!.textContent).toBe('Card 9 (hate or slurs)');
  });
});
