/**
 * "My models" (`#/models`, AC-56, AC-64): the signed-in person's saved models with "Open", "Rename", "Delete"
 * (after a confirmation), "Share" and "Stop sharing"; then "Export my data" and "Delete all my data". Every text
 * from the database goes in with `textContent` (AC-61). Each action says "Working..." and, when it fails, its own
 * sentence, and the list is unchanged. An answer that arrives after a change of person is dropped: the view is
 * given the person's era and checks it after every call (AC-58).
 */
import { formatCount } from '../core/model';
import { RepoError, type ModelRepository, type ModelSummary, type PersonData, type SavedModel, type SourceKind } from '../lib/models';
import { el } from './dom';
import { nameBox } from './names';
import { removedText, STATES } from './states';

export const OPEN = 'Open';
export const RENAME = 'Rename';
export const DELETE = 'Delete';
export const SHARE = 'Share';
export const STOP_SHARING = 'Stop sharing';
export const COPY_LINK = 'Copy link';
export const EXPORT = 'Export my data';
export const DELETE_ALL = 'Delete all my data';
export const SHARE_SENTENCE = 'Anyone with this link can see this model and its build steps.';
export const DELETE_ALL_ASK = 'Delete all your saved models, their links and the record of your visits? Your account stays.';
export const EXPORT_FILE = 'brick-by-constraint-data.json';
/** What the export says about `settings` (Manager's m4 note 4; review-m4-r1.md, Notes for Manager): they are the last search's. */
export const SETTINGS_NOTE =
  'settings: empty for the layout "Make bricks" made; otherwise the seed, effort and engine version of the last "Improve the layout" that changed it. That search started from the layout shown at the time, which may have been improved before, so the settings alone do not make this layout again; the bricks are the layout.';

export const HOW_MADE: Record<SourceKind, string> = { sample: 'Sample', vox: '.vox file', picture: 'Picture', drawn: 'Drawn' };

/** The export file (AC-64): its fields, equal to the saved rows. */
export function exportJson(data: PersonData, now: Date): string {
  return `${JSON.stringify(
    {
      exportedAt: now.toISOString(),
      visit: data.visit ? { firstSeen: data.visit.firstSeen, lastSeen: data.visit.lastSeen } : null,
      sharingBlockedAt: data.sharingBlockedAt,
      models: data.models.map((m) => ({
        name: m.name,
        source: m.source,
        voxels: m.voxels,
        bricks: m.bricks,
        settings: m.settings,
        metrics: m.metrics,
        createdAt: m.createdAt,
        shareCode: m.shareCode,
      })),
      notes: { settings: SETTINGS_NOTE },
    },
    null,
    2,
  )}\n`;
}

/** "12 Dec 2026, 14:05" in the visitor's own time. */
export function savedTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export interface ModelsViewDeps {
  /** The signed-in person's repository, or null while nobody is. */
  repo(): ModelRepository | null;
  /** Moves on every change of person; an answer from an older era is dropped. */
  era(): number;
  /** Puts a saved model in the editor; false when its voxels cannot be read. */
  open(m: SavedModel): boolean;
  /** A saved model was renamed or deleted (the page updates the open model's name or forgets its row). */
  renamed(id: string, name: string): void;
  deleted(id: string): void;
  /** Every saved model is gone ("Delete all my data"). */
  allDeleted(): void;
  download(fileName: string, type: string, text: string): void;
  copyText(text: string): Promise<void>;
  /** Counts an event (AC-62): `shared` when a link is made. */
  track(name: string, props: Record<string, string>): void;
  origin(): string;
  now(): Date;
}

export interface ModelsView {
  readonly element: HTMLElement;
  /** Loads the list again (the screen is shown, or a person signed in while it is). */
  load(): void;
  /** Forgets everything shown (a change of person). */
  clear(): void;
  /** Resolves when the last call has finished (tests). */
  settled(): Promise<void>;
}

const nameOk = (name: string): boolean => [...name].length >= 1 && [...name].length <= 60 && !/[\u0000-\u001f\u007f-\u009f]/.test(name); // eslint-disable-line no-control-regex

export function mountModelsView(deps: ModelsViewDeps): ModelsView {
  const status = el('p', { id: 'models-status', class: 'models-status', role: 'status' });
  const list = el('ul', { class: 'model-list', 'aria-labelledby': 'models-heading' });
  const retry = el('button', { type: 'button', class: 'models-retry', text: 'Try again', hidden: true });
  const exportButton = el('button', { type: 'button', id: 'export-data', text: EXPORT });
  const deleteAll = el('button', { type: 'button', id: 'delete-all', text: DELETE_ALL });
  const deleteAllYes = el('button', { type: 'button', text: 'Yes, delete all my data' });
  const deleteAllNo = el('button', { type: 'button', text: 'Keep my data' });
  const deleteAllBox = el('div', { class: 'confirm', role: 'group', 'aria-label': DELETE_ALL, hidden: true }, el('p', { text: DELETE_ALL_ASK }), el('p', { class: 'actions' }, deleteAllYes, deleteAllNo));
  const dataStatus = el('p', { id: 'data-status', class: 'data-status', role: 'status' });
  // "Your data" shows only while someone is signed in: signed out its buttons would have no one to act for (R5a.1-7).
  const dataBox = el('div', { class: 'your-data', hidden: true }, el('h3', { text: 'Your data' }), el('p', { class: 'actions' }, exportButton, deleteAll), deleteAllBox, dataStatus);
  const element = el(
    'section',
    { id: 'models', class: 'models-screen', 'aria-labelledby': 'models-heading', hidden: true },
    el('h2', { id: 'models-heading', text: 'My models', tabindex: -1 }),
    el('p', {}, el('a', { href: '#/', class: 'button-link', text: 'Back to the workspace' })),
    status,
    retry,
    list,
    dataBox,
  );
  let pending: Promise<void> = Promise.resolve();
  let shown: ModelSummary[] = [];
  /** The link shown under a shared row, by model id, until the list is drawn again. */
  const links = new Map<string, string>();

  /** The latest list asked for: an older list that answers later is not drawn (R5a.1-6). */
  let listSeq = 0;

  /** Runs a call for the person of this era; its answer is used only while the era is the same. */
  const call = <T>(work: (repo: ModelRepository) => Promise<T>, done: (v: T) => void, failed: (e: unknown) => void): void => {
    const repo = deps.repo();
    if (!repo) return;
    const era = deps.era();
    pending = work(repo).then(
      (v) => {
        if (era === deps.era()) done(v);
      },
      (e: unknown) => {
        if (era === deps.era()) failed(e);
      },
    );
  };

  const rowStatus = (li: HTMLElement): HTMLElement => li.querySelector<HTMLElement>('.row-status')!;

  const drawRow = (m: ModelSummary): HTMLElement => {
    const count = typeof m.metrics.bricks === 'number' && Number.isSafeInteger(m.metrics.bricks) ? m.metrics.bricks : null;
    // "1 brick", "10 bricks" (R5a.1-8).
    const bricks = count === null ? '' : `${formatCount(count)} ${count === 1 ? 'brick' : 'bricks'}`;
    const verdict = typeof m.metrics.verdict === 'string' ? m.metrics.verdict : '';
    const facts = [HOW_MADE[m.source] ?? '', `saved ${savedTime(m.updatedAt)}`, bricks || 'no bricks', verdict].filter(Boolean).join(' · ');
    const li = el('li', { class: 'model-row', 'data-id': m.id });
    const name = el('h3', { class: 'model-name', text: m.name });
    const open = el('button', { type: 'button', text: OPEN, 'aria-label': `${OPEN} ${m.name}` });
    const rename = el('button', { type: 'button', text: RENAME, 'aria-label': `${RENAME} ${m.name}` });
    const del = el('button', { type: 'button', text: DELETE, 'aria-label': `${DELETE} ${m.name}` });
    const share = el('button', { type: 'button', text: m.shareCode ? STOP_SHARING : SHARE, 'aria-label': `${m.shareCode ? STOP_SHARING : SHARE} ${m.name}` });
    const extra = el('div', { class: 'row-extra' });
    li.append(name, el('p', { class: 'model-facts', text: facts }), el('p', { class: 'actions' }, open, rename, del, share), extra, el('p', { class: 'row-status', role: 'status' }));
    const say = (t: string) => (rowStatus(li).textContent = t);

    const showLink = (code: string): void => {
      const url = `${deps.origin()}/#/s/${code}`;
      links.set(m.id, url);
      const field = el('input', { type: 'text', class: 'share-link', readonly: true, value: url, 'aria-label': `Link to ${m.name}` });
      const copy = el('button', { type: 'button', text: COPY_LINK });
      copy.addEventListener('click', () => {
        deps.copyText(url).then(
          () => say('Copied the link.'),
          () => {
            field.select();
            say('Could not copy. Select the link and copy it.');
          },
        );
      });
      extra.replaceChildren(el('p', { class: 'share-sentence', text: SHARE_SENTENCE }), el('p', { class: 'share-row' }, field, copy));
    };
    if (m.shareCode) showLink(m.shareCode);

    open.addEventListener('click', () => {
      say(STATES.modelAction.loading);
      call(
        (repo) => repo.get(m.id),
        (saved) => {
          if (!saved) return say(STATES.modelAction.open);
          if (!deps.open(saved)) say(STATES.modelAction.unreadable);
        },
        () => say(STATES.modelAction.open),
      );
    });

    rename.addEventListener('click', () => {
      const field = nameBox(el('input', { type: 'text', class: 'rename-field', value: m.name, 'aria-label': `New name for ${m.name}` }));
      const ok = el('button', { type: 'submit', text: 'Save the name' });
      const no = el('button', { type: 'button', text: 'Keep the name' });
      const form = el('form', { class: 'rename-form' }, field, ok, no);
      no.addEventListener('click', () => {
        extra.replaceChildren();
        if (m.shareCode) showLink(m.shareCode);
        rename.focus();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const next = field.value.trim();
        if (!nameOk(next)) return say(STATES.save.badName);
        say(STATES.modelAction.loading);
        call(
          (repo) => repo.update(m.id, { name: next }),
          () => {
            deps.renamed(m.id, next);
            load();
          },
          () => say(STATES.modelAction.rename),
        );
      });
      extra.replaceChildren(form);
      field.focus();
    });

    del.addEventListener('click', () => {
      const yes = el('button', { type: 'button', text: 'Yes, delete' });
      const no = el('button', { type: 'button', text: 'Keep it' });
      const box = el('div', { class: 'confirm', role: 'group', 'aria-label': `${DELETE} ${m.name}` }, el('p', { text: `Delete "${m.name}"? Its link stops too. This cannot be undone.` }), el('p', { class: 'actions' }, yes, no));
      no.addEventListener('click', () => {
        extra.replaceChildren();
        if (m.shareCode) showLink(m.shareCode);
        del.focus();
      });
      yes.addEventListener('click', () => {
        say(STATES.modelAction.loading);
        call(
          (repo) => repo.remove(m.id),
          () => {
            deps.deleted(m.id);
            load();
          },
          () => say(STATES.modelAction.delete),
        );
      });
      extra.replaceChildren(box);
      no.focus();
    });

    share.addEventListener('click', () => {
      say(STATES.modelAction.loading);
      if (m.shareCode) {
        call(
          (repo) => repo.unshare(m.id),
          () => load(),
          () => say(STATES.modelAction.unshare),
        );
        return;
      }
      call(
        (repo) => repo.share(m.id),
        () => {
          deps.track('shared', {});
          load();
        },
        (e) => say(e instanceof RepoError && e.message === STATES.sharing.blocked ? STATES.sharing.blocked : STATES.modelAction.share),
      );
    });
    return li;
  };

  const draw = (models: ModelSummary[]): void => {
    shown = models;
    links.clear();
    list.replaceChildren(...models.map(drawRow));
    status.textContent = models.length === 0 ? STATES.models.empty : '';
  };

  function load(): void {
    if (!deps.repo()) {
      clear();
      status.textContent = STATES.models.signedOut;
      return;
    }
    dataBox.hidden = false;
    listSeq += 1;
    const seq = listSeq;
    // The list stays as it was while it loads again; only a first load shows the loading words.
    if (shown.length === 0) status.textContent = STATES.models.loading;
    retry.hidden = true;
    call(
      (repo) => repo.list(),
      (models) => {
        if (seq === listSeq) draw(models);
      },
      () => {
        if (seq !== listSeq) return;
        status.textContent = STATES.models.error;
        retry.hidden = false;
      },
    );
  }

  function clear(): void {
    listSeq += 1;
    dataBox.hidden = true;
    shown = [];
    links.clear();
    list.replaceChildren();
    status.textContent = '';
    dataStatus.textContent = '';
    retry.hidden = true;
    deleteAllBox.hidden = true;
  }

  retry.addEventListener('click', () => load());

  exportButton.addEventListener('click', () => {
    if (!deps.repo()) return;
    dataStatus.textContent = STATES.exportData.loading;
    call(
      (repo) => repo.personData(),
      (data) => {
        deps.download(EXPORT_FILE, 'application/json', exportJson(data, deps.now()));
        dataStatus.textContent = '';
      },
      () => (dataStatus.textContent = STATES.exportData.error),
    );
  });
  deleteAll.addEventListener('click', () => {
    deleteAllBox.hidden = false;
    deleteAllNo.focus();
  });
  deleteAllNo.addEventListener('click', () => {
    deleteAllBox.hidden = true;
    deleteAll.focus();
  });
  deleteAllYes.addEventListener('click', () => {
    deleteAllBox.hidden = true;
    if (!deps.repo()) return;
    dataStatus.textContent = STATES.deleteAll.loading;
    call(
      (repo) => repo.deleteMyData(),
      (r) => {
        deps.allDeleted();
        // A list still on its way is older than this: it is not drawn (R5a.1-6).
        listSeq += 1;
        draw([]);
        dataStatus.textContent = removedText(r.models, r.shares);
      },
      () => (dataStatus.textContent = STATES.deleteAll.error),
    );
  });

  return { element, load, clear, settled: () => pending };
}
