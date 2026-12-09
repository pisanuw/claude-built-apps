/**
 * Screen 5 (SPEC section 4; US-12): class ladders. `#/classes` creates one (AC-66), joins one with a code (AC-67;
 * the join step says who can see the ladder and links to the privacy note, AC-68 with CR-6) and lists the person's
 * class ladders; `#/class/<id>` shows a class ladder's standings and matches to its members (AC-68), and to its
 * teacher also every member, the sources entered, "Remove", "Withdraw", "Rotate the code" and "Delete" (AC-68,
 * AC-69). The database decides who may do what (0001's class functions); the page shows its words.
 */
import type { ClassLadder, LadderMatch, LadderStore, Member } from '../lib/ladder.ts';
import { el, errorLine, retryBox, when } from './dom.ts';
import { botLink, loadStandings, LOADING_STANDINGS, mapName, NOT_FOUND, NO_LADDER_HERE, playersOf, replayCell, type PageCtx } from './ladder.ts';
import { joinNote } from './privacy.ts';

export const NO_CLASSES = 'You are not in a class ladder yet. Create one or enter a join code.';
export const WRONG_CODE = 'No ladder has that code';
export const SIGN_IN_FOR_CLASSES = 'Sign in to create or join a class ladder.';

export interface ClassPageCtx extends PageCtx {
  confirm: (text: string) => boolean;
  go: (hash: string) => void;
}

/** The person's class ladders, with the words for an empty list. */
function classList(list: ClassLadder[]): HTMLElement {
  if (list.length === 0) return el('p', { class: 'empty' }, NO_CLASSES);
  return el('ul', { class: 'class-list' }, ...list.map((c) => el('li', {}, el('a', { href: `#/class/${c.id}`, class: 'class-link' }, c.name), ' ', el('span', { class: 'muted' }, c.role === 'teacher' ? '(you teach it)' : '(student)'))));
}

/** `#/classes`. */
export function mountClassesPage(root: HTMLElement, ctx: ClassPageCtx): void {
  const listBox = el('div', { id: 'class-list' });
  const section = el('section', { class: 'pane classes', 'aria-labelledby': 'classes-heading' }, el('h2', { id: 'classes-heading' }, 'Classes'));
  root.replaceChildren(section);
  if (!ctx.ladder) return void section.append(el('p', {}, NO_LADDER_HERE));
  if (!ctx.person) return void section.append(el('p', {}, SIGN_IN_FOR_CLASSES));
  const store = ctx.ladder;
  const me = ctx.person;

  const code = el('input', { type: 'text', id: 'join-code', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', 'aria-describedby': 'join-note join-error' });
  const joinBtn = el('button', { type: 'submit', id: 'join-class' }, 'Join');
  const joinError = el('p', { id: 'join-error', class: 'save-error', role: 'alert' });
  joinError.hidden = true;
  const joinForm = el('form', { class: 'class-form', id: 'join-form' }, el('h3', {}, 'Join a class ladder'), el('label', { for: 'join-code' }, 'Join code'), code, joinBtn, joinNote(), joinError);
  joinForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    joinBtn.disabled = true;
    void store.joinClass(code.value).then((r) => {
      joinBtn.disabled = false;
      if (!ctx.live()) return;
      if (r.ok) return ctx.go(`#/class/${r.value}`);
      joinError.textContent = r.message;
      joinError.hidden = false;
    });
  });

  const name = el('input', { type: 'text', id: 'class-name', maxlength: '60', autocomplete: 'off', 'aria-describedby': 'class-name-rule create-status' });
  const createBtn = el('button', { type: 'submit', id: 'create-class' }, 'Create');
  const createStatus = el('p', { id: 'create-status', role: 'status' });
  const createForm = el(
    'form',
    { class: 'class-form', id: 'create-form' },
    el('h3', {}, 'Create a class ladder'),
    el('label', { for: 'class-name' }, 'Ladder name'),
    el('p', { class: 'hint', id: 'class-name-rule' }, 'A name of 3 to 60 characters. You can teach up to 5 class ladders. You get a join code to give your students.'),
    name,
    createBtn,
    createStatus,
  );
  createForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    createBtn.disabled = true;
    void store.createClass(name.value).then((r) => {
      createBtn.disabled = false;
      if (!ctx.live()) return;
      createStatus.className = r.ok ? '' : 'save-error';
      createStatus.textContent = r.ok ? `Created. The join code is ${r.value.joinCode}.` : r.message;
      if (r.ok) {
        name.value = '';
        void loadList();
      }
    });
  });

  section.append(el('h3', {}, 'Your class ladders'), listBox, joinForm, createForm);
  async function loadList(): Promise<void> {
    listBox.replaceChildren(el('p', { role: 'status' }, 'Loading your class ladders...'));
    const r = await store.myClasses(me.id);
    if (!ctx.live()) return;
    if (!r.ok) return retryBox(listBox, `Could not load your class ladders. ${r.message}`, () => void loadList());
    listBox.replaceChildren(classList(r.value));
  }
  void loadList();
}

function matchRows(ms: LadderMatch[], ladderId: string): HTMLElement {
  if (ms.length === 0) return el('p', { class: 'empty' }, 'No matches yet: the next round plays them.');
  const body = el('tbody');
  for (const m of ms.slice(0, 100)) {
    const result = m.winner === 'draw' ? 'Draw' : `${m.winner === 'a' ? m.aBot : m.bBot} won`;
    // The columns are the replay's sides, as its viewer names them (R5.1-2).
    const [pa, pb] = playersOf(m);
    body.append(el('tr', { 'data-match': m.matchId }, el('td', {}, botLink(ladderId, pa, false)), el('td', {}, botLink(ladderId, pb, false)), el('td', {}, mapName(m.mapId)), el('td', {}, result), el('td', {}, when(m.createdAt)), el('td', {}, replayCell(m, ladderId))));
  }
  return el('div', { class: 'table-wrap' }, el('table', { class: 'matches' }, el('thead', {}, el('tr', {}, ...['Player A', 'Player B', 'Map', 'Result', 'Date', 'Replay'].map((h) => el('th', { scope: 'col' }, h)))), body));
}

/** `#/class/<id>` (AC-68, AC-69). */
export function mountClassPage(root: HTMLElement, ctx: ClassPageCtx, ladderId: string): void {
  const heading = el('h2', { id: 'class-heading' }, 'A class ladder');
  const teacherBox = el('div', { id: 'teacher-tools' });
  // Words from the first moment, while the person's classes are read (AC-77: loading in plain words).
  const standings = el('div', { id: 'standings' }, el('p', { role: 'status', class: 'loading' }, LOADING_STANDINGS));
  const matches = el('div', { id: 'class-matches' });
  const section = el('section', { class: 'pane class-page', 'aria-labelledby': 'class-heading' }, heading);
  root.replaceChildren(section);
  if (!ctx.ladder) return void section.append(el('p', {}, NO_LADDER_HERE));
  if (!ctx.person) return void root.replaceChildren(el('section', { class: 'pane', id: 'not-found' }, el('h2', {}, NOT_FOUND)));
  const store: LadderStore = ctx.ladder;
  const me = ctx.person;
  section.append(teacherBox, el('h3', {}, 'Standings'), standings, el('h3', {}, 'Recent matches'), matches);

  void (async () => {
    const mine = await store.myClasses(me.id);
    if (!ctx.live()) return;
    if (!mine.ok) return retryBox(standings, `Could not load this class ladder. ${mine.message}`, () => mountClassPage(root, ctx, ladderId));
    const cls = mine.value.find((c) => c.id === ladderId) ?? null;
    if (cls) heading.textContent = cls.name;
    const teacher = cls?.role === 'teacher';
    if (cls && !teacher) teacherBox.replaceChildren(joinNote());
    let gone = false;
    const rows = await loadStandings(standings, ctx, { kind: 'class', id: ladderId }, {
      ladderId,
      onNotFound: () => (gone = true),
      agent: false,
      extraHeading: teacher ? 'Teacher' : 'Source',
      extra: (r) => {
        if (r.house) return null;
        const box = el('div', { class: 'bot-row' }, el('a', { href: `#/version/${r.versionId}` }, teacher ? 'Read the source' : 'Source, if shared'));
        if (teacher) {
          const w = el('button', { type: 'button', class: 'withdraw-entry' }, 'Withdraw');
          w.addEventListener('click', () => {
            if (!ctx.confirm(`Withdraw ${r.botName} from this ladder? It stops playing and leaves the standings; its past matches stay.`)) return;
            void store.withdraw(r.entryId).then((x) => {
              if (!ctx.live()) return;
              if (x.ok) mountClassPage(root, ctx, ladderId);
              else box.append(errorLine(x.message));
            });
          });
          box.append(w);
        }
        return box;
      },
    });
    if (!ctx.live()) return;
    // A person who is not a member, or a ladder that is gone: "Not found" and nothing else (AC-62's rule).
    if (gone) return void root.replaceChildren(el('section', { class: 'pane', id: 'not-found' }, el('h2', {}, NOT_FOUND)));
    if (!cls && rows) heading.textContent = 'A class ladder (you see it as a HintWise admin)';
    const ms = await store.matches(ladderId);
    if (!ctx.live()) return;
    if (ms.ok) matches.replaceChildren(matchRows(ms.value, ladderId));
    else retryBox(matches, `Could not load the matches. ${ms.message}`, () => mountClassPage(root, ctx, ladderId));
    if (teacher && cls) teacherTools(teacherBox, ctx, store, cls, () => mountClassPage(root, ctx, ladderId));
  })();
}

function teacherTools(box: HTMLElement, ctx: ClassPageCtx, store: LadderStore, cls: ClassLadder, again: () => void): void {
  const codeText = el('strong', { id: 'join-code-now' }, cls.joinCode ?? '');
  const status = el('p', { id: 'teacher-status', role: 'status' });
  const rotate = el('button', { type: 'button', id: 'rotate-code' }, 'Rotate the code');
  rotate.addEventListener('click', () => {
    if (!ctx.confirm('Make a new join code? The old code stops working; students who joined stay.')) return;
    void store.rotateCode(cls.id).then((r) => {
      if (!ctx.live()) return;
      if (r.ok) {
        codeText.textContent = r.value;
        status.textContent = 'A new join code is ready. The old one no longer works.';
      } else status.textContent = r.message;
    });
  });
  const del = el('button', { type: 'button', id: 'delete-class' }, 'Delete this ladder');
  del.addEventListener('click', () => {
    if (!ctx.confirm(`Delete ${cls.name}? Its entries, rounds, matches and replays are deleted. The bots stay with their owners.`)) return;
    void store.deleteClass(cls.id).then((r) => {
      if (!ctx.live()) return;
      if (r.ok) ctx.go('#/classes');
      else status.textContent = r.message;
    });
  });
  const members = el('div', { id: 'members' }, el('p', { role: 'status' }, 'Loading the members...'));
  box.replaceChildren(
    el('p', {}, 'You teach this ladder. Join code: ', codeText, '. Give it to your students; with it they join and enter their bots (3 each, 16 in all).'),
    el('div', { class: 'bot-row' }, rotate, del),
    status,
    el('h3', {}, 'Members'),
    members,
  );
  void store.members(cls.id).then((r) => {
    if (!ctx.live()) return;
    if (!r.ok) return retryBox(members, `Could not load the members. ${r.message}`, again);
    members.replaceChildren(memberTable(r.value, ctx, store, cls, again));
  });
}

function memberTable(list: Member[], ctx: ClassPageCtx, store: LadderStore, cls: ClassLadder, again: () => void): HTMLElement {
  const body = el('tbody');
  for (const m of list) {
    const cell = el('td');
    if (m.role === 'student') {
      const b = el('button', { type: 'button', class: 'remove-member' }, 'Remove');
      b.addEventListener('click', () => {
        if (!ctx.confirm(`Remove ${m.handle ?? 'this student'} from ${cls.name}? Their entries here are withdrawn.`)) return;
        void store.removeMember(cls.id, m.userId).then((r) => {
          if (!ctx.live()) return;
          if (r.ok) again();
          else cell.append(errorLine(r.message));
        });
      });
      cell.append(b);
    }
    body.append(el('tr', {}, el('td', {}, m.handle ?? '(no display name)'), el('td', {}, m.role), el('td', {}, when(m.joinedAt)), el('td', {}, String(m.entries)), cell));
  }
  return el('div', { class: 'table-wrap' }, el('table', { class: 'members' }, el('thead', {}, el('tr', {}, ...['Display name', 'Role', 'Joined', 'Entries', ''].map((h) => el('th', { scope: 'col' }, h)))), body));
}
