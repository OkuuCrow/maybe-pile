/**
 * §3.11 Plan my weekend. Enter the time you have (total, or per-day blocks); Maybe Pile
 * proposes Up Next / Planned items whose remaining-time estimates (Pile Time) fit.
 * Pure local logic (src/domain/weekend-plan.ts), deterministic per seed; Re-roll changes
 * the seed. Items without estimates are listed so you can give them one.
 */
import { useId, useState } from 'react';
import { MEDIA_TYPES, type MediaType } from '../../../shared/enums';
import { formatMinutes } from '../../../domain/progress';
import type { ResponseTypes23 } from '../../../shared/ipc-contract-23';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { typeLabelPlural } from '../../app/strings';
import { useToast } from '../../app/toast';
import { TypeBadge } from '../../components/Bits';

type Plan = ResponseTypes23['insights:weekend'];

export function WeekendPage() {
  const app = useApp();
  const toast = useToast();
  const gid = useId();
  const [mode, setMode] = useState<'total' | 'days'>('total');
  const [total, setTotal] = useState(6);
  const [days, setDays] = useState({ Friday: 2, Saturday: 4, Sunday: 3 });
  const [types, setTypes] = useState<MediaType[]>([]);
  const [moodId, setMoodId] = useState('');
  const [manual, setManual] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState(1);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const moods = useAsync(() => call(getApi().moods.list()).catch(() => []), []);

  const blocks =
    mode === 'total'
      ? [{ label: 'This weekend', minutes: Math.round(Math.max(0, Math.min(24, total)) * 60) }]
      : Object.entries(days).map(([label, h]) => ({
          label,
          minutes: Math.round(Math.max(0, Math.min(24, h)) * 60),
        }));

  const run = async (s: number) => {
    setBusy(true);
    try {
      setPlan(
        await call(
          getApi().insights.weekend({
            blocks,
            types: types.length ? types : null,
            moodId: moodId || null,
            manual,
            seed: s,
          }),
        ),
      );
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  const ids = plan ? plan.blocks.flatMap((b) => b.items.map((i) => i.id)) : [];
  return (
    <div className="page weekend-page">
      <h1>Plan my weekend</h1>
      <p className="muted">
        Picks things from Up Next and Planned that fit the time you have, using their remaining-time
        estimates. Nothing is changed until you add the plan to Up Next.
      </p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(seed);
        }}
      >
        <fieldset className="segmented">
          <legend>Time you have</legend>
          <label className="radio-pill">
            <input
              type="radio"
              name={`${gid}-mode`}
              checked={mode === 'total'}
              onChange={() => setMode('total')}
            />{' '}
            Total
          </label>
          <label className="radio-pill">
            <input
              type="radio"
              name={`${gid}-mode`}
              checked={mode === 'days'}
              onChange={() => setMode('days')}
            />{' '}
            Per day
          </label>
        </fieldset>
        {mode === 'total' ? (
          <div className="field field-inline">
            <label htmlFor={`${gid}-total`}>Hours in total</label>
            <input
              id={`${gid}-total`}
              className="input input-inline"
              type="number"
              min={0}
              max={24}
              step={0.5}
              value={total}
              onChange={(e) => setTotal(Number(e.target.value))}
            />
          </div>
        ) : (
          <div className="row wrap">
            {Object.entries(days).map(([d, h]) => (
              <div key={d} className="field field-inline">
                <label htmlFor={`${gid}-${d}`}>{d} (hours)</label>
                <input
                  id={`${gid}-${d}`}
                  className="input input-inline"
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={h}
                  onChange={(e) => setDays((x) => ({ ...x, [d]: Number(e.target.value) }))}
                />
              </div>
            ))}
          </div>
        )}
        <fieldset className="check-group">
          <legend>Only these types (optional)</legend>
          {MEDIA_TYPES.map((t) => (
            <label key={t} className="check-inline">
              <input
                type="checkbox"
                checked={types.includes(t)}
                onChange={(e) => setTypes((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))}
              />{' '}
              {typeLabelPlural(t)}
            </label>
          ))}
        </fieldset>
        {(moods.data ?? []).length > 0 && (
          <div className="field field-inline">
            <label htmlFor={`${gid}-mood`}>Mood</label>
            <select
              id={`${gid}-mood`}
              className="input input-inline"
              value={moodId}
              onChange={(e) => setMoodId(e.target.value)}
            >
              <option value="">Any</option>
              {(moods.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="button-row">
          <button type="submit" className="button button-primary" disabled={busy}>
            Plan it
          </button>
        </div>
      </form>
      {plan && (
        <section className="card" aria-labelledby={`${gid}-result`} aria-live="polite">
          <h2 id={`${gid}-result`}>
            {plan.usedMinutes > 0
              ? `${formatMinutes(plan.usedMinutes)} of ${formatMinutes(plan.budgetMinutes)} planned`
              : 'Nothing fits yet'}
          </h2>
          {plan.blocks.map((b) => (
            <div key={b.label}>
              <h3>
                {b.label}{' '}
                <span className="muted">
                  ({formatMinutes(b.usedMinutes)} of {formatMinutes(b.budgetMinutes)})
                </span>
              </h3>
              {b.items.length === 0 ? (
                <p className="muted">Nothing fits in this block.</p>
              ) : (
                <ul className="plain-list">
                  {b.items.map((i) => (
                    <li key={i.id} className="row">
                      <a href={`#/item/${i.id}`}>{i.title}</a> <TypeBadge type={i.type as MediaType} />
                      <span className="muted">about {formatMinutes(i.minutes)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {plan.tooLong > 0 && (
            <p className="muted">{plan.tooLong} item(s) are longer than your longest block.</p>
          )}
          <div className="button-row">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => (setSeed(seed + 1), void run(seed + 1))}
            >
              Re-roll
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={busy || ids.length === 0}
              onClick={() =>
                void call(getApi().items.bulk({ action: 'addUpNext', ids }))
                  .then(() => (toast.success('Added the plan to Up Next.'), app.bumpData()))
                  .catch((e: unknown) => toast.error(errorOf(e)))
              }
            >
              Add to Up Next
            </button>
          </div>
          {plan.unknown.length > 0 && (
            <details className="weekend-unknown">
              <summary>
                {plan.excludedUnknown} item(s) have no time estimate and were left out — add estimates
              </summary>
              <p className="muted">
                Pile Time had no estimate for these. Enter minutes to include them in this plan (saved
                estimates can be set on the item page).
              </p>
              <ul className="plain-list">
                {plan.unknown.map((u) => (
                  <li key={u.id} className="row">
                    <label htmlFor={`${gid}-u-${u.id}`}>{u.title}</label>
                    <input
                      id={`${gid}-u-${u.id}`}
                      className="input input-inline"
                      type="number"
                      min={1}
                      max={100000}
                      placeholder="minutes"
                      value={manual[u.id] ?? ''}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setManual((m) => {
                          const rest = Object.fromEntries(Object.entries(m).filter(([k]) => k !== u.id));
                          return Number.isInteger(v) && v >= 1 ? { ...rest, [u.id]: v } : rest;
                        });
                      }}
                    />
                  </li>
                ))}
              </ul>
              <button type="button" className="button button-small" onClick={() => void run(seed)}>
                Plan again with these
              </button>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
