import { useState } from 'react';
import { parseHex, contrastRatio } from '../color/color.js';
import { suggestFix, planFixes, NEAR_IDENTICAL } from '../color/analyze.js';

/** One sentence per fix that "Apply all" leaves out, naming the color and the collision that stops it. */
function skippedText(plan, target, done) {
  return plan.skipped
    .map((s) => {
      const before = plan.applied.filter((a) => s.after.includes(a.index));
      const c = s.conflict;
      let why = `no lightness of it reaches ${target}:1`;
      if (c && c.ratio !== undefined) {
        why += ` without a new clash; the nearest would drop its contrast with ${c.hex} below ${target}:1`;
      } else if (c) {
        const how = c.d < NEAR_IDENTICAL ? 'nearly identical to' : 'hard to tell apart from';
        why += ` without a new clash; the nearest would be ${how} ${c.hex} under ${c.label.toLowerCase()}`;
      }
      const sentence = before.length ? `Once ${before.map((a) => `${a.hex} replaces ${a.from}`).join(' and ')}, ${why}` : why[0].toUpperCase() + why.slice(1);
      return `Apply all ${done ? 'left' : 'leaves'} out the fix for ${s.from}. ${sentence}.`;
    })
    .join(' ');
}

/** One sentence per pair of fixed colors that stays hard to tell apart (as it already was in the user's palette). */
function stillText(plan, done) {
  const hexOf = (i, fixed) => (fixed ? plan.palette[i] : plan.applied.find((a) => a.index === i).from);
  return plan.still
    .map((p) => {
      const how = p.severity === 'critical' ? 'nearly identical' : 'hard to tell apart';
      const view = p.label.toLowerCase();
      const was = `${hexOf(p.i, false)} and ${hexOf(p.j, false)}`;
      return done
        ? `${hexOf(p.i, true)} and ${hexOf(p.j, true)} still look ${how} under ${view}, as ${was} did.`
        : `${was} already look ${how} under ${view} (the Confusion report lists the pair), and their fixes keep them so.`;
    })
    .concat(plan.still.length ? ['Give one of each such pair a second cue, such as a shape, an icon or an outline.'] : [])
    .join(' ');
}

export default function FixPanel({ colors, bgIndex, target, dispatch }) {
  const bg = colors[bgIndex];
  const palette = colors.map((c) => c.hex);
  const rows = colors
    .map((c, i) => ({ c, i }))
    .filter(({ i }) => i !== bgIndex)
    .map(({ c, i }) => {
      const ratio = contrastRatio(parseHex(c.hex), parseHex(bg.hex));
      const passes = ratio >= target;
      const fix = passes ? null : suggestFix(c.hex, bg.hex, target, { palette, index: i });
      return { c, i, ratio, passes, fix };
    });

  const failing = rows.filter((r) => !r.passes);
  const fixable = failing.filter((r) => r.fix?.hex);

  // "Apply all" checks each fix with the others already in, against the
  // user's own palette (planFixes); the plan says up front what goes in.
  const plan = fixable.length > 1 ? planFixes(palette, bgIndex, target, fixable.map((r) => r.i)) : null;
  const [result, setResult] = useState(null); // { key, text } after "Apply all", while the palette is what it made

  function applyAll() {
    for (const a of plan.applied) dispatch({ type: 'edit', id: colors[a.index].id, hex: a.hex });
    const n = plan.applied.length;
    const text = [
      plan.skipped.length ? `Applied ${n} of ${fixable.length} fixes.` : `Applied all ${n} fixes.`,
      skippedText(plan, target, true),
      stillText(plan, true),
    ]
      .filter(Boolean)
      .join(' ');
    setResult({ key: plan.palette.join(), text });
  }
  const shownResult = result && result.key === palette.join() ? result.text : '';

  return (
    <section className="section" aria-labelledby="fix-h">
      <div className="section__head">
        <h2 id="fix-h"><span className="tick">/</span>Fix studio</h2>
        {plan && plan.applied.length > 0 && (
          <button className="btn btn--primary" onClick={applyAll}>
            {plan.skipped.length ? `Apply ${plan.applied.length} of ${fixable.length} fixes` : `Apply all ${fixable.length} fixes`}
          </button>
        )}
      </div>
      {plan && plan.skipped.length > 0 && (
        <p className="section__sub fix-plan">
          {skippedText(plan, target, false)} Apply all gives each color in turn the nearest lightness that passes; other lightnesses may
          let every fix fit. Edit the colors by hand to try them, or give one of the pair a second cue (a shape, an icon or an outline).
        </p>
      )}
      {plan && plan.still.length > 0 && <p className="section__sub fix-plan">{stillText(plan, false)}</p>}
      <div role="status">{shownResult && <p className="section__sub fix-plan">{shownResult}</p>}</div>
      <p className="section__sub">
        Replacements that reach {target}:1 against the background <code style={{ fontFamily: 'var(--mono)' }}>{bg.hex}</code> by
        shifting only lightness: same hue, so your art direction survives the fix. A replacement is
        only offered if it pushes no pair across the 0.10 or 0.04 confusion line under any of the
        eight vision types.
      </p>

      {failing.length === 0 ? (
        <div className="empty">
          <span className="mark">✓</span>
          Every color already meets {target}:1 against the background. Nothing to fix.
        </div>
      ) : (
        failing.map((r) =>
          r.fix?.hex ? (
            <div className="finding" key={r.c.id}>
              <div className="fix-swap" aria-hidden="true">
                <i style={{ background: r.c.hex }} />
                <span className="pairbox__arrow">→</span>
                <i style={{ background: r.fix.hex }} />
              </div>
              <div className="finding__text">
                <code>{r.c.hex}</code> reads {r.ratio.toFixed(2)}:1 on the background. Nudged{' '}
                <strong>{r.fix.direction}</strong> to <code>{r.fix.hex}</code> it reaches{' '}
                <strong>{r.fix.ratio.toFixed(2)}:1</strong>.
              </div>
              <button
                className="btn btn--small"
                onClick={() => dispatch({ type: 'edit', id: r.c.id, hex: r.fix.hex })}
              >
                Apply
              </button>
            </div>
          ) : r.fix ? (
            <div className="finding" key={r.c.id}>
              <div className="fix-swap" aria-hidden="true">
                <i style={{ background: r.c.hex }} />
                <span className="pairbox__arrow">≈</span>
                <i style={{ background: r.fix.conflict.hex }} />
              </div>
              <div className="finding__text">
                <code>{r.c.hex}</code> reads {r.ratio.toFixed(2)}:1, but no lightness of this hue
                reaches {target}:1 without a new clash: the nearest one {r.fix.conflict.ratio !== undefined ? (
                  <>drops its contrast with <code>{r.fix.conflict.hex}</code> below {target}:1</>
                ) : (
                  <>
                    makes it {r.fix.conflict.d < NEAR_IDENTICAL ? 'nearly identical to' : 'hard to tell apart from'}{' '}
                    <code>{r.fix.conflict.hex}</code> under{' '}
                    <strong>{r.fix.conflict.label.toLowerCase()}</strong>
                  </>
                )}. Change its hue, or adjust the other color first.
              </div>
              <span className="tag tag--warning">no safe fix</span>
            </div>
          ) : (
            <div className="finding" key={r.c.id}>
              <div className="fix-swap" aria-hidden="true">
                <i style={{ background: r.c.hex }} />
              </div>
              <div className="finding__text">
                <code>{r.c.hex}</code> reads {r.ratio.toFixed(2)}:1, and no lightness of this hue
                can reach {target}:1 against <code>{bg.hex}</code>: the background is too close to
                the mid-tones. Lighten or darken the background, or use the 4.5:1 target.
              </div>
              <span className="tag tag--critical">no fix at {target}:1</span>
            </div>
          )
        )
      )}
    </section>
  );
}
