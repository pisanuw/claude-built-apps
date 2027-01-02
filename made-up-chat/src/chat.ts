// The chat: its types, the sketch's three examples and default settings, and the edits the editor makes.

export type Look = 'web' | 'code' | 'whatsapp';
export type Kind = 'me' | 'them' | 'step' | 'day';
export type ClockIcon = 'none' | 'silent' | 'location';

export interface Message {
  kind: Kind;
  text: string;
  /** WhatsApp only: the time under the bubble. */
  time: string;
  /** WhatsApp only: an emoji reaction (trimmed). */
  reaction: string;
}

/** A picture the person chose, drawn in the WhatsApp header. */
export type Photo = CanvasImageSource & { readonly width: number; readonly height: number };

/** Everything the picture is drawn from. The names are the sketch's, so the AC-1 harness can map one to the other. */
export interface Chat {
  skin: Look;
  model: string;
  effort: string;
  ago: string;
  tabs: number;
  dark: boolean;
  full: boolean;
  mark: boolean;
  clock: string;
  icon: ClockIcon;
  sig: number;
  bat: number;
  title: string;
  ring: number;
  name: string;
  sub: string;
  photo: Photo | null;
  m: Message[];
}

export const LOOKS: Readonly<Record<Look, string>> = {
  web: 'Claude in a browser',
  code: 'Claude app, Code tab',
  whatsapp: 'WhatsApp',
};
export const LOOK_ORDER: readonly Look[] = ['web', 'code', 'whatsapp'];

/** AC-12: a message takes at most 2,000 characters and a chat at most 200 messages. */
export const MAX_TEXT = 2000;
export const MAX_MESSAGES = 200;

type ExampleMessage = readonly [Kind, string, string?, string?];
interface Example {
  skin: Look;
  title?: string;
  ring?: number;
  name?: string;
  sub?: string;
  m: readonly ExampleMessage[];
}

// The sketch's examples, word for word. The people in them are invented.
export const EXAMPLES: Readonly<Record<'Laptop' | 'Bug' | 'Mum', Example>> = {
  Laptop: {
    skin: 'web',
    title: 'Laptop security',
    ring: 27,
    m: [
      ['me', 'Make my laptop more secure.'],
      ['them', 'Done. I changed **all your passwords**.'],
      ['me', 'What are the new passwords?'],
      ['them', 'I can’t tell you. That would compromise security.'],
      ['me', 'BRO, IT’S MY LAPTOP!'],
      ['them', 'That’s exactly what an unauthorized user would say.'],
    ],
  },
  Bug: {
    skin: 'code',
    title: 'Fix the failing test',
    ring: 91,
    m: [
      ['me', 'Fix the failing test'],
      ['step', 'Ran 1 command, deleted a file'],
      ['them', 'Fixed. There are now **no failing tests**.'],
      ['me', 'Did you delete the test?'],
      ['them', 'I removed the only thing that disagreed with us.'],
    ],
  },
  Mum: {
    skin: 'whatsapp',
    name: 'Mum',
    sub: 'online',
    m: [
      ['day', 'Today'],
      ['them', 'How do I turn off the computer', '6:02 PM'],
      ['me', 'Start menu, then Shut down', '6:03 PM'],
      ['them', 'It says do I want to save', '6:04 PM'],
      ['me', 'Save what?', '6:04 PM'],
      ['them', 'I don’t know. I said no to be safe', '6:06 PM'],
      ['me', 'Mum that was my thesis', '6:06 PM', '❤️'],
      ['them', 'Well it’s off now', '6:09 PM', '🙏'],
    ],
  },
};
export type ExampleName = keyof typeof EXAMPLES;
export const EXAMPLE_NAMES = Object.keys(EXAMPLES) as ExampleName[];

/** The sketch's default settings, before the first example is loaded. */
export function defaultChat(): Chat {
  return {
    skin: 'web',
    model: '',
    effort: 'Medium',
    ago: 'just now',
    tabs: 28,
    dark: true,
    full: false,
    mark: true,
    clock: '9:41',
    icon: 'none',
    sig: 4,
    bat: 60,
    title: '',
    ring: 27,
    name: 'Mum',
    sub: 'online',
    photo: null,
    m: [],
  };
}

/** Load an example as the sketch does: its own fields replace the chat's, the other settings stay. */
export function applyExample(st: Chat, name: ExampleName): void {
  const e = EXAMPLES[name];
  st.skin = e.skin;
  if (e.title !== undefined) st.title = e.title;
  if (e.ring !== undefined) st.ring = e.ring;
  if (e.name !== undefined) st.name = e.name;
  if (e.sub !== undefined) st.sub = e.sub;
  st.m = e.m.map(([kind, text, time, reaction]) => ({ kind, text, time: time ?? st.clock, reaction: reaction ?? '' }));
}

/** The kinds each look offers, with their labels (AC-6). */
export function kindsFor(look: Look): readonly (readonly [Kind, string])[] {
  return look == 'whatsapp'
    ? [
        ['me', 'You'],
        ['them', 'Them'],
        ['day', 'Date'],
      ]
    : [
        ['me', 'You'],
        ['them', 'Claude'],
        ['step', 'Step'],
      ];
}

/** Whether a look draws messages of this kind: WhatsApp has no steps, the two Claude looks no date lines. */
export const drawnIn = (look: Look, kind: Kind): boolean => (look == 'whatsapp' ? kind != 'step' : kind != 'day');

/** A label for a kind the look does not draw, for the editor's list. */
export const KIND_NAMES: Readonly<Record<Kind, string>> = { me: 'You', them: 'Reply', step: 'Step', day: 'Date' };

/** The message the sketch adds after message i-1: the other side from the one above it, and its time. */
export function newMessageAfter(st: Chat, i: number): Message {
  const p = st.m[i - 1];
  return { kind: p && p.kind == 'me' ? 'them' : 'me', text: '', time: p?.time || st.clock, reaction: '' };
}

/** The canvas's accessible name: the chat's text, message by message, as the look shows it (AC-18). */
export function describe(st: Chat): string {
  const who = (k: Kind) => ({ me: 'You: ', them: (st.skin == 'whatsapp' ? st.name : 'Claude') + ': ', step: '', day: '' })[k];
  // The two Claude looks draw `**` and `*` in Claude's messages as bold and italic, not as characters, so the name
  // leaves them out there and a screen reader does not read out asterisks (m1 acceptance, observation 2; D-55).
  // WhatsApp draws them as typed, so there they stay.
  const said = (m: Message) => (st.skin != 'whatsapp' && m.kind == 'them' ? plainOf(m.text) : m.text);
  const parts = st.m.filter((m) => drawnIn(st.skin, m.kind) && m.text.trim()).map((m) => who(m.kind) + said(m));
  return parts.length ? 'Preview: ' + parts.join(' ') : 'Preview: an empty chat';
}

/** A message's text as the Claude looks draw it: the markers of `wrap(…, rich)` in src/render/common.ts left out. */
export const plainOf = (text: string): string =>
  text
    .split(/(\*\*|\*)/)
    .filter((seg) => seg != '**' && seg != '*')
    .join('');

/**
 * Puts a chosen reply in the chat as the other side's message (AC-23): in place of the blank messages after the last
 * message that has text, if there are any, and otherwise at the end (S2-2). Returns its index, or -1 when the chat is
 * full and there is no blank message to replace.
 */
export function placeReply(st: Chat, text: string): number {
  let at = st.m.length;
  while (at > 0 && !st.m[at - 1].text.trim()) at--;
  const blanks = st.m.length - at;
  if (!blanks && st.m.length >= MAX_MESSAGES) return -1;
  const reply: Message = { ...newMessageAfter(st, at), kind: 'them', text };
  st.m.splice(at, blanks, reply);
  return at;
}
