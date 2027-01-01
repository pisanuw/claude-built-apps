// The prompt, its limits and the reader (SPEC section 6): AC-20, AC-22 and AC-23's words, without a browser.
import { describe, expect, it } from 'vitest';
import type { Kind, Message } from '../src/chat';
import { MAX_TOKENS, MODEL, REPLY_MAX, canSuggest, cutCodePoints, readReplies, replyInput, requestBody, systemPrompt, userContent } from '../src/replies';

const m = (kind: Kind, text: string, extra: Partial<Message> = {}): Message => ({ kind, text, time: '9:41', reaction: '', ...extra });
const answer = (text: string, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'text', text }] });

describe('cutCodePoints', () => {
  it('counts code points, so no emoji is split', () => {
    expect(cutCodePoints('😂😂😂', 2)).toBe('😂😂');
    expect(cutCodePoints('abc', 5)).toBe('abc');
    expect(cutCodePoints('', 3)).toBe('');
  });
});

describe('AC-20: when replies can be asked for', () => {
  it('when the last You or Them message that has text is from You', () => {
    expect(canSuggest([m('them', 'hi'), m('me', 'yo')])).toBe(true);
    expect(canSuggest([m('me', 'yo'), m('them', 'hi')])).toBe(false);
    expect(canSuggest([])).toBe(false);
    expect(canSuggest([m('me', '   ')])).toBe(false);
  });
  it('a blank message after yours (Enter adds one) and a step or date line do not count', () => {
    expect(canSuggest([m('them', 'hi'), m('me', 'yo'), m('them', '')])).toBe(true);
    expect(canSuggest([m('me', 'yo'), m('step', 'Ran 1 command'), m('day', 'Today')])).toBe(true);
    expect(canSuggest([m('them', 'hi'), m('step', 'Ran 1 command')])).toBe(false);
  });
});

describe('D-45: what is sent is what the function accepts', () => {
  it('each text is trimmed before it is cut, so a long run of spaces cannot leave a blank message', () => {
    const input = replyInput({ skin: 'web', m: [m('me', `${' '.repeat(600)}hi  `)] }, '');
    expect(input.messages).toEqual([{ who: 'me', text: 'hi' }]);
    // The nearest case: text inside is kept as typed, and the cut still counts code points.
    expect(replyInput({ skin: 'web', m: [m('me', ` a  b ${'😂'.repeat(600)}`)] }, '').messages[0].text).toBe(`a  b ${'😂'.repeat(495)}`);
  });
});

describe('AC-22: what is sent', () => {
  it('the last 20 You and Them messages that have text, blank ones left out first, who and text only', () => {
    const chat = Array.from({ length: 25 }, (_, i) => m(i % 2 ? 'them' : 'me', i == 12 ? '  ' : `m${i + 1}`, { time: 'T', reaction: 'R' }));
    chat.splice(3, 0, m('step', 'a step'), m('day', 'a day'));
    const input = replyInput({ skin: 'whatsapp', m: chat }, 'dry');
    expect(input.look).toBe('whatsapp');
    expect(input.note).toBe('dry');
    expect(input.messages.map((x) => x.text)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].map((i) => `m${i}`));
    expect(input.messages[0]).toEqual({ who: 'me', text: 'm5' });
    expect(Object.keys(input.messages[0])).toEqual(['who', 'text']);
  });
  it('cuts each text to 500 code points and the note to 200', () => {
    const input = replyInput({ skin: 'web', m: [m('me', '😂'.repeat(600))] }, 'é'.repeat(300));
    expect([...input.messages[0].text]).toHaveLength(500);
    expect([...input.note]).toHaveLength(200);
  });
  it('asks for the app\'s model with thinking off and at most 1,024 tokens, in one user message of JSON', () => {
    const input = replyInput({ skin: 'code', m: [m('me', 'Fix it "now"')] }, '');
    const body = requestBody(input);
    expect(body.model).toBe('claude-haiku-5-5');
    expect(MODEL).toBe('claude-haiku-5-5');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBe(MAX_TOKENS);
    expect(MAX_TOKENS).toBeLessThanOrEqual(1024);
    expect(body.messages).toEqual([{ role: 'user', content: userContent(input) }]);
    const json = JSON.parse(userContent(input).slice(userContent(input).indexOf('\n') + 1));
    expect(json).toEqual({ note: '', messages: [{ who: 'me', text: 'Fix it "now"' }] });
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'thinking']);
  });
  it('the instructions name the kind of chat, ask for three replies as JSON, and refuse real people and hateful or sexual content', () => {
    for (const look of ['web', 'code', 'whatsapp'] as const) {
      const s = systemPrompt(look);
      expect(s).toMatch(/three different short replies/);
      expect(s).toContain('Do not write as a real, named person');
      expect(s).toContain('hateful or sexual content');
      expect(s).toContain('{"replies":');
    }
    expect(systemPrompt('web')).toContain('AI assistant, in a web browser');
    expect(systemPrompt('code')).toContain('Code tab');
    expect(systemPrompt('whatsapp')).toContain('two people');
    expect(systemPrompt('whatsapp')).not.toContain('**bold**');
  });
});

describe('reading the answer', () => {
  it('reads up to three replies from JSON, trimmed, blank and non-text ones left out', () => {
    expect(readReplies(answer('{"replies": [" One ", "", 2, "Two", "Three", "Four"]}'))).toEqual({ kind: 'replies', replies: ['One', 'Two', 'Three'] });
  });
  it('reads JSON in a code fence or with words around it, and text split over several blocks', () => {
    expect(readReplies(answer('```json\n{"replies": ["A"]}\n```'))).toEqual({ kind: 'replies', replies: ['A'] });
    // R3.1-2: a block that is not an object is skipped, never read.
    expect(readReplies({ stop_reason: 'end_turn', content: [null, 1, 'x'] })).toEqual({ kind: 'unreadable' });
    expect(readReplies({ stop_reason: 'end_turn', content: [null, { type: 'text', text: '{"replies": ["C"]}' }] })).toEqual({ kind: 'replies', replies: ['C'] });
    expect(readReplies(answer('Here you go: {"replies": ["B"]} Enjoy.'))).toEqual({ kind: 'replies', replies: ['B'] });
    const split = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"replies": ' }, { type: 'text', text: '["C"]}' }] };
    expect(readReplies(split)).toEqual({ kind: 'replies', replies: ['C'] });
  });
  it('an answer with no usable reply cannot be read', () => {
    for (const t of ['Sure!', '{"replies": []}', '{"replies": "one"}', '{"reply": ["x"]}', 'null', '{ broken', '} {']) expect(readReplies(answer(t)), t).toEqual({ kind: 'unreadable' });
    expect(readReplies({ stop_reason: 'max_tokens', content: [] })).toEqual({ kind: 'unreadable' });
  });
  it('an answer with no content array cannot be read (Manager\'s observation 1)', () => {
    expect(readReplies({ stop_reason: 'end_turn' })).toEqual({ kind: 'unreadable' });
    expect(readReplies({ stop_reason: 'end_turn', content: null })).toEqual({ kind: 'unreadable' });
  });
  it('a refusal is a declined request', () => {
    expect(readReplies(answer('{"replies": ["x"]}', 'refusal'))).toEqual({ kind: 'declined' });
  });
  it('a reply longer than a message box is cut to fit, without splitting an emoji', () => {
    const r = readReplies(answer(JSON.stringify({ replies: ['a' + '😂'.repeat(1500)] })));
    expect(r.kind).toBe('replies');
    const text = (r as { replies: string[] }).replies[0];
    expect(text.length).toBeLessThanOrEqual(REPLY_MAX);
    expect(text.length).toBe(1999);
    expect(text.endsWith('😂')).toBe(true);
  });
});
