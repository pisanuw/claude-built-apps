/**
 * A class link, `#/class/<code>` (AC-69), and the line every screen shows while this browser is in a class.
 *
 * The link needs no sign-in: it shows the class's name, a nickname made of two words from the lists that ship with the
 * app (src/core/nicknames.ts), "Another name", a note of what the instructor will see, and "Join". There is no text
 * field. A nickname someone in the class already has is swapped for another one to join with; a full class says "This
 * class is full.". After joining (with the member hash, SHA-256 of the device id and the class code), every screen
 * shows "In class <name>: <nickname>" with "Leave class", which removes the member and their class answers.
 *
 * Every call goes to the database with the public key only (src/lib/class-api.ts): no session token, even when the
 * player is signed in (AC-70).
 */
import { nicknameOf, randomPair, type Pair } from '../core/nicknames';
import { CLASS_CODE } from '../server/classes';
import { memberHash, type ClassNote } from '../lib/class-store';
import type { Ctx, Screen } from './app';
import { h } from './dom';
import { io as pageIo } from './me';

export const CLASS_TEXT = {
  loading: 'Loading',
  notHere: 'That class is not here.',
  notHereWhy: 'The link may be mistyped, or the instructor deleted the class.',
  unreachable: 'Could not reach the class. Try again.',
  preview: 'Classes work on line-break.hintwise.org, not in this preview.',
  full: 'This class is full.',
  sees:
    'Your instructor will see this nickname and, for each level, your first setting in the class with its score and moves, and your best World 4 result. Your classmates see only results grouped together, with no nickname. No name, email address or account is sent.',
  before: 'Levels you set before joining count in the class once you set them again.',
  keeps:
    'This browser keeps the class, your nickname and a code made from its device id until you leave the class. If this browser’s data is cleared, only your instructor can remove you.',
  other: 'You are already in another class. To join this one, use “Leave class” at the top of the page first; your nickname and answers in that class are removed.',
  taken: 'Every nickname tried is taken. Press Join to try others.',
  leaveAsk: 'Your nickname and your answers in this class are removed.',
  left: 'You left the class.',
  gone: 'You are no longer in this class.',
  /** Shown instead of Join while this browser keeps a sign-in session the page could not check (R6.3-1). */
  unchecked:
    'Your sign-in could not be checked just now (the connection may be down), so you cannot join yet: a join now could not tell whose class it is. Try again once you are back online.',
} as const;

/** How many taken nicknames are swapped for others before the page asks to press Join again. */
export const NAME_TRIES = 8;

const nick = (p: Pair) => nicknameOf(p.adjective, p.noun) ?? '';

export function mountClass(main: HTMLElement, code: string, ctx: Ctx): Screen {
  let closed = false;
  let name: string | null = null;
  let pair: Pair = randomPair(ctx.random);
  let joining = false;
  /** The device id is renewed at most once on this screen, so "Try again" after a lost reply joins with the same hash. */
  let renewed = false;
  const section = h('section', { class: 'screen class-join', 'aria-labelledby': 'class-title' });
  main.replaceChildren(section);

  const title = (text: string) => h('h1', { id: 'class-title', tabindex: '-1' }, text);
  const back = () => h('p', {}, h('a', { href: '#/', class: 'button' }, 'Back to the levels'));
  const keepFocus = () => section.contains(main.ownerDocument.activeElement);

  function notHere() {
    section.replaceChildren(title(CLASS_TEXT.notHere), h('p', {}, CLASS_TEXT.notHereWhy), back());
  }

  function unreachable(retry: () => void) {
    const again = h('button', { type: 'button', class: 'button' }, 'Try again');
    again.addEventListener('click', retry);
    return h('div', { class: 'class-error' }, h('p', { role: 'status' }, CLASS_TEXT.unreachable), again);
  }

  const unchecked = () => ctx.cloud.person() === null && ctx.storedSignIn() !== null;

  function draw() {
    if (closed || name === null) return;
    const hadFocus = keepFocus();
    const note = ctx.classes.current();
    if (note?.code === code) {
      const solved = Object.keys(ctx.progress().levels).length > 0;
      section.replaceChildren(
        title(`Class: ${note.name}`),
        h('p', { class: 'lead' }, 'You are in this class as ', h('strong', {}, nicknameOf(note.adjective, note.noun) ?? ''), '.'),
        h('p', {}, CLASS_TEXT.sees),
        h('p', { class: 'buttons' }, h('a', { href: '#/', class: 'button primary' }, solved ? 'Back to the levels' : 'Play level 1')),
      );
    } else if (note) {
      section.replaceChildren(title(`Class: ${name}`), h('p', { role: 'note' }, CLASS_TEXT.other), back());
    } else if (unchecked()) {
      // Nobody on the page, but a kept session it could not read: the person at the screen may be its owner, whose own
      // member a join should keep, or someone else, who must not get it. So no join until the sign-in is checked.
      const again = h('button', { type: 'button', class: 'button' }, 'Try again');
      again.addEventListener('click', () => pageIo.reload());
      section.replaceChildren(title(`Join the class ${name}`), h('div', { class: 'note unchecked', role: 'status' }, h('p', {}, CLASS_TEXT.unchecked), again), back());
    } else {
      const another = h('button', { type: 'button', class: 'button' }, 'Another name');
      const join = h('button', { type: 'button', class: 'button primary', 'aria-disabled': String(joining) }, joining ? 'Joining' : 'Join');
      const status = h('div', { class: 'join-status', role: 'status' });
      another.addEventListener('click', () => {
        if (joining) return;
        pair = randomPair(ctx.random, [pair]);
        nameEl.textContent = nick(pair);
      });
      join.addEventListener('click', () => void doJoin(join, status));
      const nameEl = h('strong', { class: 'nickname' }, nick(pair));
      section.replaceChildren(
        title(`Join the class ${name}`),
        h('p', { class: 'lead' }, 'Play Line Break with your class. You need no account: you get a made-up nickname.'),
        // A polite live region around the name alone, so "Another name" and a taken name's swap are heard (R6.1-6).
        h('p', { class: 'nickname-line' }, h('span', { class: 'nickname-say', 'aria-live': 'polite', 'aria-atomic': 'true' }, 'Your nickname: ', nameEl), ' ', another),
        h('p', {}, CLASS_TEXT.sees),
        h('p', {}, CLASS_TEXT.before),
        h('p', { class: 'small' }, CLASS_TEXT.keeps),
        h('p', { class: 'buttons' }, join),
        status,
      );
    }
    if (hadFocus) (section.querySelector('h1') as HTMLElement | null)?.focus();
  }

  async function doJoin(button: HTMLElement, status: HTMLElement) {
    if (joining || name === null) return;
    if (unchecked()) {
      draw();
      return;
    }
    joining = true;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Joining';
    status.replaceChildren();
    // Another person's class note on this browser: a new device id first, so this member is not theirs (R6.2-1). Once
    // for this screen: a retry after a lost reply joins with the same hash, so the server answers the member it made.
    if (!renewed) {
      renewed = true;
      ctx.classes.renewBeforeJoin();
    }
    const hash = memberHash(ctx.device.id(), code);
    const tried: Pair[] = [];
    let done = false;
    for (let i = 0; i < NAME_TRIES && !done; i++) {
      const r = await ctx.classApi.join(code, hash, pair.adjective, pair.noun);
      if (closed) return;
      if (r.kind === 'ok') {
        ctx.classes.join({ code, name, adjective: r.value.adjective, noun: r.value.noun, hash });
        done = true;
        joining = false;
        draw();
        (section.querySelector('h1') as HTMLElement | null)?.focus();
        return;
      }
      if (r.kind === 'error' && r.code === 'name_taken') {
        // A nickname someone already has: another one, then join with it.
        tried.push(pair);
        pair = randomPair(ctx.random, tried);
        const shown = section.querySelector('.nickname');
        if (shown) shown.textContent = nick(pair);
        continue;
      }
      joining = false;
      button.setAttribute('aria-disabled', 'false');
      button.textContent = 'Join';
      if (r.kind === 'error' && r.code === 'full') status.replaceChildren(h('p', {}, CLASS_TEXT.full));
      else if (r.kind === 'error' && r.code === 'not_found') notHere();
      else status.replaceChildren(unreachable(() => void doJoin(button, status)));
      return;
    }
    joining = false;
    button.setAttribute('aria-disabled', 'false');
    button.textContent = 'Join';
    status.replaceChildren(h('p', {}, CLASS_TEXT.taken));
  }

  function load() {
    section.replaceChildren(title('Join a class'), h('p', { role: 'status' }, CLASS_TEXT.loading));
    if (!CLASS_CODE.test(code)) {
      notHere();
      return;
    }
    void ctx.classApi.info(code).then((r) => {
      if (closed) return;
      const hadFocus = keepFocus();
      if (r.kind === 'ok') {
        name = r.value.name;
        draw();
      } else if (r.kind === 'error') notHere();
      else if (r.kind === 'preview') section.replaceChildren(title('Join a class'), h('p', {}, CLASS_TEXT.preview), back());
      else section.replaceChildren(title('Join a class'), unreachable(load));
      if (hadFocus) (section.querySelector('h1') as HTMLElement | null)?.focus();
    });
  }
  load();
  const off = ctx.classes.on(() => draw());
  return {
    sync: () => draw(),
    destroy: () => {
      closed = true;
      off();
    },
  };
}

/**
 * The line every screen shows while this browser is in a class (AC-69): "In class <name>: <nickname>" with "Leave
 * class", one confirmation, then the member and their class answers are removed. It also says, once, when the class
 * is left or the member is gone.
 */
export function mountClassBar(bar: HTMLElement, ctx: Ctx): () => void {
  let asking = false;
  let leaving = false;
  let error = false;
  let shownCode: string | null = null;

  const draw = () => {
    const note = ctx.classes.current();
    const hadFocus = bar.contains(bar.ownerDocument.activeElement);
    if (note?.code !== shownCode) {
      // Another class, or none: a question or an error about the class before goes.
      asking = false;
      error = false;
      shownCode = note?.code ?? null;
    }
    if (!note) {
      const why = ctx.classes.farewell();
      const message = why === 'left' ? CLASS_TEXT.left : why === 'gone' ? CLASS_TEXT.gone : null;
      bar.hidden = message === null;
      bar.replaceChildren(...(message ? [h('p', { role: 'status' }, message)] : []));
      if (hadFocus && message) bar.ownerDocument.getElementById('main')?.querySelector<HTMLElement>('h1')?.focus();
      return;
    }
    bar.hidden = false;
    const nickname = nicknameOf(note.adjective, note.noun) ?? '';
    const leave = h('button', { type: 'button', class: 'button small', 'aria-expanded': String(asking), 'aria-disabled': String(leaving) }, 'Leave class');
    leave.addEventListener('click', () => {
      if (leaving) return;
      asking = !asking;
      error = false;
      draw();
      (bar.querySelector(asking ? '.leave-yes' : '.leave') as HTMLElement | null)?.focus();
    });
    leave.classList.add('leave');
    // One text run, so a narrow screen wraps it as a sentence, not at the name (Manager's observation 2).
    const parts: HTMLElement[] = [h('p', { class: 'class-line' }, h('span', { class: 'class-what' }, 'In class ', h('strong', {}, note.name), ': ', nickname), ' ', leave)];
    if (asking) {
      const yes = h('button', { type: 'button', class: 'button small danger leave-yes', 'aria-disabled': String(leaving) }, leaving ? 'Leaving' : 'Yes, leave the class');
      const no = h('button', { type: 'button', class: 'button small' }, 'Stay');
      yes.addEventListener('click', () => void doLeave(note));
      no.addEventListener('click', () => {
        if (leaving) return;
        asking = false;
        draw();
        (bar.querySelector('.leave') as HTMLElement | null)?.focus();
      });
      parts.push(h('div', { class: 'confirm', role: 'group', 'aria-label': `Leave the class ${note.name}?` }, h('span', {}, `Leave the class ${note.name}? ${CLASS_TEXT.leaveAsk} `), yes, no));
    }
    if (error) parts.push(h('p', { role: 'status' }, CLASS_TEXT.unreachable));
    bar.replaceChildren(...parts);
    if (hadFocus && !bar.contains(bar.ownerDocument.activeElement)) (bar.querySelector('.leave') as HTMLElement | null)?.focus();
  };

  async function doLeave(note: ClassNote) {
    if (leaving) return;
    leaving = true;
    draw();
    const r = await ctx.classApi.leave(note.code, note.hash);
    leaving = false;
    // Left, or already gone from the class (removed, or the class deleted): either way this browser forgets it.
    if (r.kind === 'ok' || (r.kind === 'error' && r.code === 'not_found')) {
      asking = false;
      ctx.classes.forget(note.code, 'left');
      return;
    }
    error = true;
    draw();
  }

  const off = ctx.classes.on(draw);
  draw();
  return off;
}
