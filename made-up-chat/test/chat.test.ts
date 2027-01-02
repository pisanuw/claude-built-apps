// The chat model: the sketch's examples and defaults (AC-4), the kinds per look (AC-6), new messages (AC-5) and the
// canvas's accessible name (AC-18).
import { describe, expect, it } from 'vitest';
import { EXAMPLES, EXAMPLE_NAMES, LOOKS, MAX_MESSAGES, applyExample, defaultChat, describe as describeChat, drawnIn, kindsFor, newMessageAfter, placeReply, plainOf, type Kind } from '../src/chat';

describe('the chat', () => {
  it('names the three looks as the spec does', () => {
    expect(Object.values(LOOKS)).toEqual(['Claude in a browser', 'Claude app, Code tab', 'WhatsApp']);
  });

  it('AC-4: loads each example with its look and words, the times and reactions filled as the sketch does', () => {
    expect(EXAMPLE_NAMES).toEqual(['Laptop', 'Bug', 'Mum']);
    const st = defaultChat();
    applyExample(st, 'Laptop');
    expect(st).toMatchObject({ skin: 'web', title: 'Laptop security', ring: 27, dark: true, mark: true });
    expect(st.m.map((m) => [m.kind, m.text])).toEqual(EXAMPLES.Laptop.m.map(([k, t]) => [k, t]));
    expect(st.m.every((m) => m.time == '9:41' && m.reaction == '')).toBe(true);
    applyExample(st, 'Mum');
    expect(st).toMatchObject({ skin: 'whatsapp', name: 'Mum', sub: 'online', title: 'Laptop security' });
    expect(st.m[6]).toEqual({ kind: 'me', text: 'Mum that was my thesis', time: '6:06 PM', reaction: '❤️' });
    expect(st.m[0]).toEqual({ kind: 'day', text: 'Today', time: '9:41', reaction: '' });
    applyExample(st, 'Bug');
    expect(st).toMatchObject({ skin: 'code', title: 'Fix the failing test', ring: 91, name: 'Mum' });
  });

  it('does not share message objects between loads', () => {
    const a = defaultChat();
    applyExample(a, 'Bug');
    a.m[0].text = 'changed';
    const b = defaultChat();
    applyExample(b, 'Bug');
    expect(b.m[0].text).toBe('Fix the failing test');
  });

  it('AC-6: offers You, Claude and Step in the Claude looks, and You, Them and Date in WhatsApp', () => {
    expect(kindsFor('web').map(([, n]) => n)).toEqual(['You', 'Claude', 'Step']);
    expect(kindsFor('code').map(([, n]) => n)).toEqual(['You', 'Claude', 'Step']);
    expect(kindsFor('whatsapp').map(([, n]) => n)).toEqual(['You', 'Them', 'Date']);
    expect(drawnIn('whatsapp', 'step')).toBe(false);
    expect(drawnIn('whatsapp', 'day')).toBe(true);
    expect(drawnIn('web', 'day')).toBe(false);
    expect(drawnIn('code', 'step')).toBe(true);
  });

  it('AC-5: a new message takes the other side from the one above it, and its time', () => {
    const st = defaultChat();
    expect(newMessageAfter(st, 0)).toEqual({ kind: 'me', text: '', time: '9:41', reaction: '' });
    st.m = [{ kind: 'me', text: 'a', time: '6:00 PM', reaction: '' }, { kind: 'them', text: 'b', time: '', reaction: '' }, { kind: 'step', text: 's', time: '', reaction: '' }];
    expect(newMessageAfter(st, 1)).toMatchObject({ kind: 'them', time: '6:00 PM' });
    expect(newMessageAfter(st, 2)).toMatchObject({ kind: 'me', time: '9:41' });
    expect(newMessageAfter(st, 3).kind).toBe('me');
  });

  it('AC-18: the canvas\'s name holds the chat\'s text, message by message, as the look shows it', () => {
    const st = defaultChat();
    applyExample(st, 'Laptop');
    expect(describeChat(st)).toBe(
      'Preview: You: Make my laptop more secure. Claude: Done. I changed all your passwords. You: What are the new passwords? Claude: I can’t tell you. That would compromise security. You: BRO, IT’S MY LAPTOP! Claude: That’s exactly what an unauthorized user would say.',
    );
    applyExample(st, 'Mum');
    expect(describeChat(st).startsWith('Preview: Today Mum: How do I turn off the computer You: Start menu')).toBe(true);
    st.m = [];
    expect(describeChat(st)).toBe('Preview: an empty chat');
  });

  it('D-55: the name leaves out the bold and italic markers the Claude looks draw as styles, and only those', () => {
    const st = defaultChat();
    st.m = [
      { ...newMessageAfter(st, 0), kind: 'me', text: 'Is **this** *fine*?' },
      { ...newMessageAfter(st, 1), kind: 'them', text: 'It is **very** *much* fine: 2 * 3 = 6.' },
      { ...newMessageAfter(st, 2), kind: 'step', text: 'Read **file**' },
    ];
    for (const look of ['web', 'code'] as const) {
      st.skin = look;
      // Claude's message, as drawn: the markers are styles; the person's own message and a step are drawn as typed.
      expect(describeChat(st)).toBe('Preview: You: Is **this** *fine*? Claude: It is very much fine: 2  3 = 6. Read **file**');
    }
    // The nearest case the old name got right: WhatsApp draws the markers as typed, so the name keeps them.
    st.skin = 'whatsapp';
    st.m = st.m.slice(0, 2);
    expect(describeChat(st)).toBe(`Preview: You: Is **this** *fine*? ${st.name}: It is **very** *much* fine: 2 * 3 = 6.`);
    expect(plainOf('***both*** and **unclosed')).toBe('both and unclosed');
  });
});

describe('AC-23 and S2-2: where a chosen reply goes', () => {
  const chatOf = (...m: [Kind, string][]) => {
    const st = defaultChat();
    st.m = m.map(([kind, text], i) => ({ kind, text, time: `9:4${i}`, reaction: '' }));
    return st;
  };
  it('in place of the blank messages after the last message that has text (You "hi", then Enter\'s blank message)', () => {
    const st = chatOf(['me', 'hi'], ['them', '']);
    expect(placeReply(st, 'Hello there')).toBe(1);
    expect(st.m.map((m) => [m.kind, m.text, m.time])).toEqual([
      ['me', 'hi', '9:40'],
      ['them', 'Hello there', '9:40'],
    ]);
  });
  it('several blank messages of any kind are all replaced by the one reply', () => {
    const st = chatOf(['them', 'yo'], ['me', 'hi'], ['them', ' '], ['me', ''], ['step', '']);
    expect(placeReply(st, 'R')).toBe(2);
    expect(st.m.map((m) => m.text)).toEqual(['yo', 'hi', 'R']);
  });
  it('with no blank message it is added at the end; a blank message earlier in the chat stays', () => {
    const st = chatOf(['me', ''], ['them', 'a'], ['me', 'b']);
    expect(placeReply(st, 'R')).toBe(3);
    expect(st.m.map((m) => [m.kind, m.text])).toEqual([
      ['me', ''],
      ['them', 'a'],
      ['me', 'b'],
      ['them', 'R'],
    ]);
  });
  it('a full chat takes a reply only in place of a blank message', () => {
    const full = chatOf(...Array.from({ length: MAX_MESSAGES }, (_, i): [Kind, string] => [i % 2 ? 'them' : 'me', `m${i}`]));
    expect(placeReply(full, 'R')).toBe(-1);
    expect(full.m).toHaveLength(MAX_MESSAGES);
    full.m[MAX_MESSAGES - 1].text = '';
    expect(placeReply(full, 'R')).toBe(MAX_MESSAGES - 1);
    expect(full.m).toHaveLength(MAX_MESSAGES);
  });
});
