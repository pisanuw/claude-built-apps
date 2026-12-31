/** AC-47 and AC-48: the editor's model, and the deck the draft's routes play. */
import { describe, expect, it } from 'vitest';
import { playDeckOf, UNTITLED, type Draft } from '../src/core/deck';
import { blockersOf, countLine, DeckEditor, EDIT_MESSAGES, markLine, marksOf, UNDO_DEPTH } from '../src/core/editor';
import { CATEGORY_WORDS, drawable } from '../src/core/kidsafe';

const words = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ t: `Word ${from + i}` }));
const draft = (over: Partial<Draft> = {}): Draft => ({ title: 'Deck', topic: '', cards: words(28), source: 'pasted', ...over });

describe('AC-47 the kid-safe marks', () => {
  it('marks two cards, the title, the topic note and a clue, each with its category in words', () => {
    const d = draft({ title: 'Shit list', topic: 'Bring cocaine', cards: [...words(26), { t: 'shit' }, { t: 'f u c k' }, { t: 'Cat', h: 'Not porn' }] });
    const m = marksOf(d);
    expect(m.title).toEqual(['profanity']);
    expect(m.topic).toEqual(['drugs']);
    expect(m.cards[26].t).toEqual(['profanity']);
    expect(m.cards[27].t).toEqual(['profanity']);
    expect(m.cards[28].t).toEqual([]);
    expect(m.cards[28].h).toEqual(['sexual']);
    expect(markLine(m.title)).toBe('Not kid-safe: rude words');
    expect(markLine(['sexual', 'link'])).toBe('Not kid-safe: sexual content, a link or an email address');
    expect(Object.keys(CATEGORY_WORDS).sort()).toEqual(['drugs', 'hate', 'link', 'profanity', 'self_harm', 'sexual', 'violence']);
  });

  it('counts "28 cards, 2 not kid-safe": all the cards, and how many of them are marked', () => {
    expect(countLine(28, 2)).toBe('28 cards, 2 not kid-safe');
    expect(countLine(28, 0)).toBe('28 cards');
    expect(countLine(1, 1)).toBe('1 card, 1 not kid-safe');
    const d = draft({ cards: [...words(26), { t: 'shit' }, { t: 'bastard' }] });
    const m = marksOf(d);
    expect(countLine(d.cards.length, m.cards.filter((c) => c.t.length).length)).toBe('28 cards, 2 not kid-safe');
  });

  it('leaves marked cards out of play; a marked title, topic note or clue blocks Save and Share, not Play', () => {
    expect(blockersOf(draft({ cards: [...words(26), { t: 'shit' }, { t: 'bastard' }] }))).toEqual({ play: [], save: [], share: [] });
    for (const d of [draft({ title: 'Shit' }), draft({ topic: 'cocaine' }), draft({ cards: [{ t: 'Cat', h: 'shit' }, ...words(5)] })]) {
      const b = blockersOf(d);
      expect(b.play).toEqual([]);
      expect(b.save).toEqual([EDIT_MESSAGES.markedText]);
      expect(b.share).toEqual([EDIT_MESSAGES.markedText]);
    }
    // Five cards, one marked: four to play.
    const four = blockersOf(draft({ cards: [...words(4), { t: 'shit' }] }));
    expect(four.play).toEqual(['At least 5 cards to play']);
    expect(four.save).toContain('At least 5 cards to play');
    expect(blockersOf(draft({ title: '' })).save).toEqual([EDIT_MESSAGES.needTitle]);
    expect(blockersOf(draft({ cards: words(5) })).play).toEqual([]);
  });

  it('"Remove not kid-safe cards" removes them at once, and one Undo brings them all back where they were', () => {
    const e = new DeckEditor(draft({ cards: [{ t: 'A' }, { t: 'shit' }, { t: 'B' }, { t: 'bastard' }, { t: 'C' }] }));
    expect(e.removeMarked()).toBe(2);
    expect(e.draft.cards.map((c) => c.t)).toEqual(['A', 'B', 'C']);
    expect(e.removeMarked()).toBe(0);
    expect(e.undoable).toBe(1);
    expect(e.undo()).toEqual({ at: [1, 3], skipped: 0 });
    expect(e.draft.cards.map((c) => c.t)).toEqual(['A', 'shit', 'B', 'bastard', 'C']);
  });

  it('the play deck leaves out marked cards and clues, and shows a marked or empty title as "Your deck"', () => {
    const d = draft({ title: 'Shit', topic: 'cocaine', cards: [{ t: 'Cat', h: 'shit' }, { t: 'shit' }, { t: 'Dog', h: 'Barks' }] });
    expect(playDeckOf(d)).toEqual({ title: UNTITLED, topic: '', cards: [{ t: 'Cat' }, { t: 'Dog', h: 'Barks' }] });
    expect(playDeckOf(draft({ title: '' })).title).toBe('Your deck');
    expect(playDeckOf(draft({ title: 'Farm', topic: 'Animals' }))).toMatchObject({ title: 'Farm', topic: 'Animals' });
  });
});

describe('AC-48 the editor’s edits', () => {
  it('adds, edits in place and removes; refuses a card over 40 or a clue over 60 with the limit', () => {
    const e = new DeckEditor(draft({ cards: words(3) }));
    expect(e.add('  New   card ', ' a clue ')).toBeNull();
    expect(e.draft.cards[3]).toEqual({ t: 'New card', h: 'a clue' });
    expect(e.add('x'.repeat(40))).toBeNull();
    expect(e.add('y'.repeat(41))).toBe('A card can be at most 40 characters; this one has 41.');
    expect(e.add('ok', 'h'.repeat(61))).toBe('A clue can be at most 60 characters; this one has 61.');
    expect(e.add('ok2', 'h'.repeat(60))).toBeNull();
    expect(e.add('   ')).toBe(EDIT_MESSAGES.cardEmpty);
    expect(e.add('word 0')).toBe(EDIT_MESSAGES.cardRepeated);
    expect(e.editCard(0, 'Changed')).toBeNull();
    expect(e.draft.cards[0].t).toBe('Changed');
    expect(e.editCard(0, 'z'.repeat(41))).toBe(EDIT_MESSAGES.cardTooLong(41));
    expect(e.editCard(0, '')).toBe(EDIT_MESSAGES.cardCleared);
    expect(e.editCard(0, 'WORD 1')).toBe(EDIT_MESSAGES.cardRepeated);
    expect(e.editCard(0, 'changed')).toBeNull();
    expect(e.editCard(99, 'nothing')).toBeNull();
    expect(e.editClue(0, 'A clue')).toBeNull();
    expect(e.draft.cards[0]).toEqual({ t: 'changed', h: 'A clue' });
    expect(e.editCard(0, 'Kept clue')).toBeNull();
    expect(e.draft.cards[0]).toEqual({ t: 'Kept clue', h: 'A clue' });
    expect(e.editClue(0, 'c'.repeat(61))).toBe(EDIT_MESSAGES.clueTooLong(61));
    expect(e.editClue(0, '  ')).toBeNull();
    expect(e.draft.cards[0]).toEqual({ t: 'Kept clue' });
    expect(e.editClue(99, 'x')).toBeNull();
    e.remove(1);
    expect(e.draft.cards.map((c) => c.t)).toEqual(['Kept clue', 'Word 2', 'New card', 'x'.repeat(40), 'ok2']);
    e.remove(99);
    expect(e.undoable).toBe(1);
  });

  it('the title is 1 to 60 characters and the topic note up to 120', () => {
    const e = new DeckEditor(draft());
    expect(e.setTitle('t'.repeat(60))).toBeNull();
    expect(e.setTitle('t'.repeat(61))).toBe('A title can be at most 60 characters; this one has 61.');
    expect(e.draft.title).toBe('t'.repeat(60));
    expect(e.setTitle('')).toBeNull();
    expect(blockersOf(e.draft).save).toContain(EDIT_MESSAGES.needTitle);
    expect(e.setTopic('n'.repeat(120))).toBeNull();
    expect(e.setTopic('n'.repeat(121))).toBe('A topic note can be at most 120 characters; this one has 121.');
    e.setSource('generated');
    expect(e.draft.source).toBe('generated');
  });

  it('"Undo" brings back up to the last 10 removals, newest first, each where it was', () => {
    const e = new DeckEditor(draft({ cards: words(15) }));
    for (let i = 0; i < 11; i++) e.remove(0);
    expect(e.undoable).toBe(UNDO_DEPTH);
    const back: number[][] = [];
    for (let r = e.undo(); r; r = e.undo()) back.push(r.at);
    expect(back).toHaveLength(10);
    // The oldest removal (Word 0) is gone for good; the other ten are back in order.
    expect(e.draft.cards.map((c) => c.t)).toEqual(words(14, 1).map((c) => c.t));
    expect(e.undo()).toBeNull();
  });

  it('a deck filled to 200 since a removal keeps the removal until there is room; 200 is the most', () => {
    const e = new DeckEditor(draft({ cards: words(200) }));
    expect(e.add('one more')).toBe(EDIT_MESSAGES.deckFull);
    e.remove(5);
    expect(e.add('filler')).toBeNull();
    expect(e.undo()).toBeNull();
    expect(e.undoable).toBe(1);
    e.remove(0);
    expect(e.undo()).toEqual({ at: [0], skipped: 0 });
    expect(e.undo()).toBeNull();
    e.remove(199);
    expect(e.undo()).toEqual({ at: [199], skipped: 0 });
  });

  it('TR-sad-1: what the editor keeps has no direction control that reorders what is drawn', () => {
    const e = new DeckEditor(draft({ cards: words(2) }));
    e.setTitle('\u202Ekcuf deck');
    e.setTopic('a\u2066b\u2069');
    e.add('\u202Etihs', '\u202Dclue');
    e.editCard(0, 'x\u202Ay');
    e.editClue(1, '\u2067rtl\u2069');
    expect(e.draft).toEqual({ title: 'kcuf deck', topic: 'ab', cards: [{ t: 'xy' }, { t: 'Word 1', h: 'rtl' }, { t: 'tihs', h: 'clue' }], source: 'pasted' });
    expect(drawable('\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069ok\u200F')).toBe('ok\u200F');
  });

  it('R4.2-2 (D-101): of two cards in one removal that repeat each other, Undo brings back the first only', () => {
    // A draft from the tab is not de-duplicated by the editor, so one removal can hold a repeat: the guard of D-93.
    const e = new DeckEditor(draft({ cards: [{ t: 'shit' }, { t: 'Ant' }, { t: 'SHIT' }] }));
    expect(e.removeMarked()).toBe(2);
    expect(e.undo()).toEqual({ at: [0], skipped: 1 });
    expect(e.draft.cards.map((c) => c.t)).toEqual(['shit', 'Ant']);
  });

  it('R4.1-3: Undo leaves out a card that a card added or edited since repeats, and says how many', () => {
    const e = new DeckEditor(draft({ cards: [{ t: 'Cat' }, { t: 'Dog' }, { t: 'Owl' }] }));
    e.remove(0);
    expect(e.add('cat')).toBeNull();
    expect(e.undo()).toEqual({ at: [], skipped: 1 });
    expect(e.draft.cards.map((c) => c.t)).toEqual(['Dog', 'Owl', 'cat']);
    expect(EDIT_MESSAGES.notBack(1)).toBe('1 card was not brought back: it is already in the deck.');
    expect(EDIT_MESSAGES.notBack(2)).toBe('2 cards were not brought back: they are already in the deck.');
    // The nearest case the old code got right: nothing repeats, everything comes back in place.
    e.remove(0);
    expect(e.undo()).toEqual({ at: [0], skipped: 0 });
    // A group removal with one repeat: the other card still comes back; an edit to the same text counts too.
    const g = new DeckEditor(draft({ cards: [{ t: 'shit' }, { t: 'Ant' }, { t: 'bastard' }] }));
    g.removeMarked();
    expect(g.editCard(0, 'SHIT')).toBeNull();
    expect(g.undo()).toEqual({ at: [1], skipped: 1 });
    expect(g.draft.cards.map((c) => c.t)).toEqual(['SHIT', 'bastard']);
    // A repeat left out makes room: a full deck can still bring the rest back.
    const f = new DeckEditor(draft({ cards: Array.from({ length: 200 }, (_, i) => ({ t: `C${i}` })) }));
    f.remove(0);
    expect(f.add('c0')).toBeNull();
    expect(f.undo()).toEqual({ at: [], skipped: 1 });
  });
});
