// AC-1: the app's renderer draws the same pixels as the sketch's own render.js, for each look, dark and light.
// AC-4 (in part): the app's first state is the sketch's.
import { expect, test } from '@playwright/test';
import { openHarness } from './harness';

type Row = [string, string, string, string];
interface Fixture {
  name: string;
  settings?: Record<string, string | number | boolean>;
  m: Row[];
  photo?: boolean;
}
interface Result {
  look: string;
  dark: boolean;
  sketch: [number, number];
  app: [number, number];
  diff: number;
}

// Page globals: the sketch's top-level `st` and `draw`, and the app's bundled renderer (e2e/harness-entry.ts).
declare const st: Record<string, unknown>;
declare function draw(): void;
declare const MadeUpRender: {
  defaultChat(): Record<string, unknown>;
  applyExample(s: Record<string, unknown>, n: string): void;
  drawPicture(c: HTMLCanvasElement, s: Record<string, unknown>, apple: boolean): unknown;
  apple: boolean;
};

const r = (kind: string, text: string, time = '9:41', reaction = ''): Row => [kind, text, time, reaction];

// The example Laptop with message 2 replaced: how Manager typed the runs that broke AC-1 on d684071 (acceptance/m1.md,
// "Verdict on d684071").
const laptopWith = (name: string, text: string, settings: Fixture['settings'] = {}): Fixture => ({
  name,
  settings: { title: 'Laptop security', ring: 27, ...settings },
  m: [
    r('me', 'Make my laptop more secure.'),
    r('them', text),
    r('me', 'What are the new passwords?'),
    r('them', 'I can’t tell you. That would compromise security.'),
    r('me', 'BRO, IT’S MY LAPTOP!'),
    r('them', 'That’s exactly what an unauthorized user would say.'),
  ],
});

const FIXTURES: Fixture[] = [
  {
    name: 'the example Laptop',
    settings: { title: 'Laptop security', ring: 27 },
    m: [
      r('me', 'Make my laptop more secure.'),
      r('them', 'Done. I changed **all your passwords**.'),
      r('me', 'What are the new passwords?'),
      r('them', 'I can’t tell you. That would compromise security.'),
      r('me', 'BRO, IT’S MY LAPTOP!'),
      r('them', 'That’s exactly what an unauthorized user would say.'),
    ],
  },
  {
    name: 'the example Bug',
    settings: { title: 'Fix the failing test', ring: 91 },
    m: [
      r('me', 'Fix the failing test'),
      r('step', 'Ran 1 command, deleted a file'),
      r('them', 'Fixed. There are now **no failing tests**.'),
      r('me', 'Did you delete the test?'),
      r('them', 'I removed the only thing that disagreed with us.'),
    ],
  },
  {
    name: 'the example Mum',
    settings: { name: 'Mum', sub: 'online' },
    m: [
      r('day', 'Today'),
      r('them', 'How do I turn off the computer', '6:02 PM'),
      r('me', 'Start menu, then Shut down', '6:03 PM'),
      r('them', 'It says do I want to save', '6:04 PM'),
      r('me', 'Save what?', '6:04 PM'),
      r('them', 'I don’t know. I said no to be safe', '6:06 PM'),
      r('me', 'Mum that was my thesis', '6:06 PM', '❤️'),
      r('them', 'Well it’s off now', '6:09 PM', '🙏'),
    ],
  },
  { name: 'an empty chat', m: [] },
  {
    name: 'a word longer than a line',
    m: [
      r('me', 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(2)),
      r('them', 'That is ' + 'y'.repeat(90) + ' indeed.'),
      r('me', 'ok'),
    ],
  },
  {
    name: 'a run of joined emoji and flags with no space, longer than a line',
    m: [r('me', '👨‍👩‍👧‍👦'.repeat(14) + '🇳🇿🇨🇦'.repeat(8)), r('them', 'ok' + '🧑🏽‍💻'.repeat(30)), r('me', 'é'.repeat(60) + 'ﬁ'.repeat(30))],
  },
  {
    name: 'a family emoji run of 13, where halving over code points cut elsewhere (R1.2-1)',
    m: [r('me', '👨‍👩‍👧‍👦'.repeat(13)), r('them', 'ab' + '👨‍❤️‍👨'.repeat(17))],
  },
  laptopWith("Manager's case: 👩‍❤️‍👨 × 25 in message 2", '👩‍❤️‍👨'.repeat(25)),
  laptopWith("Manager's case: 👩‍❤️‍👨 × 25 in message 2, whole chat", '👩‍❤️‍👨'.repeat(25), { full: true }),
  laptopWith("Manager's case: 👨‍👩‍👧‍👦 × 20 in message 2", '👨‍👩‍👧‍👦'.repeat(20)),
  laptopWith("Manager's case: 👨‍👩‍👧‍👦 × 20, a space, then flags × 12", '👨‍👩‍👧‍👦'.repeat(20) + ' ' + '🇪🇸🇯🇵🏳️‍🌈'.repeat(12)),
  laptopWith("Manager's case: 👨‍👩‍👧‍👦 × 40, a space, then flags × 25, whole chat", '👨‍👩‍👧‍👦'.repeat(40) + ' ' + '🇪🇸🇯🇵🏳️‍🌈'.repeat(25), { full: true }),
  laptopWith("Manager's cases that always passed: 🤦‍♂️, 👍🏽, 😂 and 🧑🏾‍💻 runs", ['🤦‍♂️'.repeat(30), '👍🏽'.repeat(40), '😂'.repeat(60), '🧑🏾‍💻'.repeat(30)].join(' ')),
  {
    name: 'a link',
    m: [
      r('me', 'Look at https://example.com/a/very/long/path/that/goes/on?query=1 please'),
      r('them', 'I read www.example.org and http://example.net/x twice.'),
    ],
  },
  {
    name: 'bold, italic, bullets and paragraphs',
    m: [
      r('me', 'Two lines\nin one question'),
      r('them', 'This is **bold**, this is *italic* and this is ***both*** at once.\n\n- one point\n- a **second** point that is long enough to wrap onto another line\nAnd a closing paragraph.'),
    ],
  },
  {
    name: 'day lines',
    m: [r('day', 'Yesterday'), r('me', 'Are you up?', '11:58 PM'), r('day', 'Today'), r('them', 'I am now', '7:01 AM', '😴'), r('day', 'Monday')],
  },
  {
    name: 'step lines',
    m: [
      r('step', 'Read 3 files'),
      r('me', 'Tidy the folder'),
      r('step', 'Moved 12 files into a folder called misc with a very long name that is cut short'),
      r('step', 'Deleted misc'),
      r('them', 'The folder is tidy.'),
      r('step', 'Done'),
    ],
  },
  {
    name: 'one and two emoji as a reaction',
    m: [r('them', 'Pizza tonight?', '5:10 PM', '😂'), r('me', 'Only if it has pineapple', '5:11 PM', '👍🔥'), r('me', 'Kidding', '5:11 PM', '🍕'), r('them', 'Blocked', '5:12 PM', '🙃😡')],
  },
  {
    name: 'a photo',
    photo: true,
    settings: { name: 'Sam Rivera-Okonkwo the Third of Her Name', sub: 'last seen today at 9:12 PM, probably asleep' },
    m: [r('them', 'Did you take my charger?', '9:00 PM'), r('me', 'Define take', '9:01 PM')],
  },
  {
    name: '"Show the whole chat" on',
    settings: { full: true, title: 'A long one' },
    m: Array.from({ length: 16 }, (_, i) =>
      r(i % 2 ? 'them' : 'me', i % 2 ? `Answer number ${i}, which runs for a while so that it needs **two** lines at least.` : `Question ${i}?`, `${i + 1}:0${i % 10} PM`),
    ),
  },
  { name: 'the "Made-up chat" line off', settings: { mark: false }, m: [r('me', 'Is this real?'), r('them', 'No.')] },
  {
    name: 'every setting changed',
    settings: {
      icon: 'silent',
      sig: 2,
      bat: 15,
      model: 'Model X',
      ago: '2 min ago',
      tabs: 7,
      clock: '12:07',
      ring: 0,
      title: 'A very long title that the header has to cut short with an ellipsis',
      name: 'Alex',
      sub: '',
    },
    m: [r('me', 'Hello'), r('them', 'Hi')],
  },
  {
    name: 'the location arrow, full signal and battery',
    settings: { icon: 'location', sig: 4, bat: 100, ring: 100, tabs: 100, title: '', effort: 'High' },
    m: [r('them', 'First, with nothing before it'), r('them', 'Second in a row'), r('me', 'Mine')],
  },
];

declare const APPLE: boolean;

test.describe('AC-4: the first state', () => {
  test.beforeEach(async ({ page }) => {
    await openHarness(page);
  });

  test('AC-4: the first state is the sketch\'s (the example "Laptop" in the browser look, dark, with the line on)', async ({ page }) => {
    const same = await page.evaluate(() => {
      const app = MadeUpRender.defaultChat();
      MadeUpRender.applyExample(app, 'Laptop');
      const sketch = { ...st, m: (st.m as string[][]).map(([kind, text, time, reaction]) => ({ kind, text, time, reaction })) };
      return { app: JSON.stringify(app), sketch: JSON.stringify(sketch) };
    });
    expect(same.app).toBe(same.sketch);
    expect(JSON.parse(same.app)).toMatchObject({ skin: 'web', dark: true, mark: true, title: 'Laptop security' });
  });
});

// Every iPhone and Mac takes the Apple branch (no letter-spacing correction for the system font); CI's Linux does not.
// So the fixtures run twice: as this browser is, and with navigator.platform reporting an iPhone (R1.1-7).
for (const apple of [false, true]) {
  test.describe(`AC-1: the same pixels as the sketch${apple ? ', Apple branch' : ''}`, () => {
    test.beforeEach(async ({ page }) => {
      if (apple) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'iPhone' }));
      await openHarness(page);
      expect(await page.evaluate(() => [MadeUpRender.apple, APPLE])).toEqual([apple, apple]);
    });

    for (const fx of FIXTURES) {
      test(fx.name, async ({ page }) => {
        const results = await page.evaluate(async (fx: Fixture): Promise<Result[]> => {
          let photo: HTMLImageElement | null = null;
          if (fx.photo) {
            // An abstract picture the test draws itself, wider than tall.
            const c = document.createElement('canvas');
            c.width = 300;
            c.height = 180;
            const x = c.getContext('2d')!;
            const g = x.createLinearGradient(0, 0, 300, 180);
            g.addColorStop(0, '#f06');
            g.addColorStop(1, '#0cf');
            x.fillStyle = g;
            x.fillRect(0, 0, 300, 180);
            x.fillStyle = '#ff0';
            x.beginPath();
            x.arc(150, 90, 50, 0, 7);
            x.fill();
            photo = new Image();
            photo.src = c.toDataURL();
            await photo.decode();
          }
          const out: Result[] = [];
          for (const look of ['web', 'code', 'whatsapp']) {
            for (const dark of [true, false]) {
              const base = { ...MadeUpRender.defaultChat(), ...fx.settings, skin: look, dark, photo };
              Object.assign(st, base, { m: fx.m.map((row) => [...row]) });
              draw();
              const a = document.getElementById('c') as HTMLCanvasElement;
              const b = document.getElementById('app') as HTMLCanvasElement;
              MadeUpRender.drawPicture(b, { ...base, m: fx.m.map(([kind, text, time, reaction]) => ({ kind, text, time, reaction })) }, MadeUpRender.apple);
              let diff = -1;
              if (a.width === b.width && a.height === b.height) {
                const da = a.getContext('2d')!.getImageData(0, 0, a.width, a.height).data;
                const db = b.getContext('2d')!.getImageData(0, 0, b.width, b.height).data;
                diff = 0;
                for (let i = 0; i < da.length; i += 4) {
                  if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2] || da[i + 3] !== db[i + 3]) diff++;
                }
              }
              out.push({ look, dark, sketch: [a.width, a.height], app: [b.width, b.height], diff });
            }
          }
          return out;
        }, fx);
        expect(results).toHaveLength(6);
        for (const res of results) {
          expect(res.app, `${res.look} ${res.dark ? 'dark' : 'light'}: size`).toEqual(res.sketch);
          expect(res.diff, `${res.look} ${res.dark ? 'dark' : 'light'}: pixels that differ`).toBe(0);
        }
      });
    }
  });
}

// R1.2-1: runs of joined emoji with no space, at many lengths, where a prefix can be narrower than a shorter one. Each
// chat holds a "me" and a "them" message; each is drawn in the three looks, dark.
const UNITS = ['👨‍👩‍👧‍👦', '👨‍👩‍👧', '👩‍👩‍👦', '👨‍❤️‍👨', '👩‍❤️‍👨'];
test.describe('AC-1: joined emoji at many lengths (R1.2-1)', () => {
  test.beforeEach(async ({ page }) => {
    await openHarness(page);
  });
  for (const unit of UNITS) {
    test(`${unit} repeated 4 to 40 times`, async ({ page }) => {
      const diffs = await page.evaluate((unit: string) => {
        const out: string[] = [];
        let count = 0;
        for (let reps = 4; reps <= 40; reps++) {
          const before = ['', 'a', 'ab'][reps % 3];
          const rows = [
            ['me', before + unit.repeat(reps), '9:41', ''],
            ['them', unit.repeat(reps + 1), '9:42', ''],
          ];
          for (const look of ['web', 'code', 'whatsapp']) {
            const base = { ...MadeUpRender.defaultChat(), skin: look, dark: true };
            Object.assign(st, base, { m: rows.map((row) => [...row]) });
            draw();
            const a = document.getElementById('c') as HTMLCanvasElement;
            const b = document.getElementById('app') as HTMLCanvasElement;
            MadeUpRender.drawPicture(b, { ...base, m: rows.map(([kind, text, time, reaction]) => ({ kind, text, time, reaction })) }, MadeUpRender.apple);
            const da = a.getContext('2d')!.getImageData(0, 0, a.width, a.height).data;
            const db = b.getContext('2d')!.getImageData(0, 0, b.width, b.height).data;
            let diff = a.width === b.width && a.height === b.height ? 0 : -1;
            for (let i = 0; diff >= 0 && i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2]) diff++;
            count++;
            if (diff !== 0) out.push(`${reps} ${look}: ${diff}`);
          }
        }
        return { out, count };
      }, unit);
      expect(diffs.count).toBe(111);
      expect(diffs.out).toEqual([]);
    });
  }
});
