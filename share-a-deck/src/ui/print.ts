/**
 * The print sheet (`#/<deck>/print`, AC-42 to AC-45): the paper (A4 or Letter, the default from the region), the
 * format (cards, twelve to a page in 3 columns and 4 rows, or a numbered word list in two columns), cut lines and
 * clues, "Print" and "Back to the deck". The sheet on screen is drawn at its printed size in millimetres, so the
 * words are fitted on screen exactly as they print; only the sheet goes on paper (`@media print` in styles.css).
 */
import type { PlayDeck } from '../core/deck';
import { MESSAGES } from '../core/messages';
import { FIT_STEPS, PAPER, defaultPaper, pages, type Paper, type PrintFormat } from '../core/print';
import type { Track } from '../lib/analytics';
import { button, el, ignoreHeldKey, type Screen } from './dom';
import { fitText, type Overflows } from './fit';
import { checkbox, select } from './setup';

export interface PrintDeps {
  doc: Document;
  /** `window.print`. */
  print: () => void;
  track: Track;
  /** The browser's language, for the paper's default. */
  locale: () => string | undefined;
  /** The deck page's hash, for "Back to the deck". */
  backHash: string;
  /** How a word's overflow is measured (the browser's scroll sizes; a fake in jsdom). */
  overflows?: Overflows;
}

/** The class on `<html>` while the print view is open: `@media print` then puts only the sheet on paper. */
export const PRINT_ROUTE_CLASS = 'sad-print-route';

export interface PrintOptions {
  paper: Paper;
  format: PrintFormat;
  cuts: boolean;
  clues: boolean;
}

export function printScreen(deck: PlayDeck, deps: PrintDeps): Screen {
  const opts: PrintOptions = { paper: defaultPaper(deps.locale()), format: 'cards', cuts: true, clues: false };
  let mounted = false;

  const sheet = el('div', { class: 'sheet' });
  const scroll = el('div', { class: 'sheet-scroll', role: 'region', 'aria-label': MESSAGES.printPreview, tabindex: '0' }, sheet);

  function drawSheet(): void {
    sheet.dataset.paper = opts.paper;
    sheet.dataset.format = opts.format;
    sheet.dataset.cuts = opts.cuts ? 'on' : 'off';
    sheet.dataset.clues = opts.clues ? 'on' : 'off';
    if (opts.format === 'cards') {
      sheet.replaceChildren(
        ...pages(deck.cards).map((cards) =>
          el(
            'div',
            { class: 'sheet-page' },
            ...cards.map((c) =>
              el(
                'div',
                { class: 'print-card' },
                el('div', { class: 'print-word', dir: 'auto' }, c.t),
                opts.clues && c.h ? el('div', { class: 'print-clue', dir: 'auto' }, c.h) : null,
              ),
            ),
          ),
        ),
      );
    } else {
      sheet.replaceChildren(
        el(
          'div',
          { class: 'sheet-list' },
          el('h2', { class: 'print-list-title', dir: 'auto' }, deck.title),
          el(
            'ol',
            { class: 'print-list' },
            ...deck.cards.map((c) => el('li', { dir: 'auto' }, el('span', { class: 'print-list-word' }, c.t), opts.clues && c.h ? el('span', { class: 'print-clue' }, ` (${c.h})`) : null)),
          ),
        ),
      );
    }
    if (mounted) fit();
  }

  /** AC-44: each word from 28 pt down in steps to 11 pt, until it fits inside its card. */
  function fit(): void {
    if (opts.format !== 'cards') return;
    fitText([...sheet.querySelectorAll<HTMLElement>('.print-word')], FIT_STEPS, 'pt', deps.overflows);
  }

  const set = <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]) => {
    opts[k] = v;
    drawSheet();
  };

  const printButton = button(
    MESSAGES.print,
    () => {
      // AC-45: the event first (a print dialog can hold the page), with its format and nothing else.
      deps.track('print_opened', { format: opts.format });
      deps.print();
    },
    { class: 'primary', 'data-autofocus': true },
  );

  const controls = el(
    'div',
    { class: 'print-controls' },
    el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
    el('p', {}, MESSAGES.printHelp),
    el(
      'div',
      { class: 'print-fields' },
      select('Paper', opts.paper, ['a4', 'letter'] as Paper[], (p) => PAPER[p].label, (p) => set('paper', p), 'paper'),
      select('Format', opts.format, ['cards', 'list'] as PrintFormat[], (f) => (f === 'cards' ? 'Cards' : 'Word list'), (f) => set('format', f), 'format'),
      checkbox('Cut lines', opts.cuts, (v) => set('cuts', v), 'cuts'),
      checkbox('Show clues', opts.clues, (v) => set('clues', v), 'clues'),
    ),
    el('div', { class: 'actions' }, printButton, el('a', { href: deps.backHash, class: 'button' }, MESSAGES.backToDeck)),
  );

  drawSheet();
  deps.doc.documentElement.classList.add(PRINT_ROUTE_CLASS);
  const node = el('section', { class: 'print-view' }, controls, scroll);
  // A held Enter on the deck page's "Print cards" lands on "Print", which has the focus: its repeats press nothing (R3.1-3).
  node.addEventListener('keydown', ignoreHeldKey, true);

  return {
    node,
    mounted() {
      mounted = true;
      fit();
    },
    dispose() {
      deps.doc.documentElement.classList.remove(PRINT_ROUTE_CLASS);
    },
  };
}
