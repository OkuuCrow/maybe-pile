/**
 * Settings → Features → Tracking (2.4, Full mode): manage sub-rating aspects and the
 * "How I experienced it" platform/format lists per media type, plus the tracking toggles
 * and the airing schedule options. Deleting an aspect that has values asks first and
 * offers "Keep it hidden instead" (archive), which keeps the ratings.
 */
import { useId, useState } from 'react';
import { MEDIA_TYPES, type MediaType } from '../../../shared/enums';
import type { AIRING_SOURCE_IDS, SettingsPatch, TrackingSettings as TS } from '../../../shared/schemas';
import type { AspectView, ExperienceOptionView } from '../../../shared/views-24';
import { MAX_ACTIVE_ASPECTS } from '../../../domain/aspects';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { typeLabel } from '../../app/strings';
import { useToast } from '../../app/toast';
import { Dialog, PromptDialog } from '../../components/Dialog';
import { Loading } from '../../components/Bits';
import { Checkbox, SelectField } from '../../components/Fields';
import { IconArrowDown, IconArrowUp } from '../../components/Icons';

const SOURCE_NAMES: Record<(typeof AIRING_SOURCE_IDS)[number], string> = {
  tvmaze: 'TVmaze',
  anilist: 'AniList',
  tmdb: 'TMDB',
};

export function TrackingSettings() {
  const app = useApp();
  const toast = useToast();
  const s = app.settings?.tracking;
  if (!s) return <Loading />;
  const save = async (t: TS) => {
    try {
      await app.updateSettings({ tracking: t } satisfies SettingsPatch);
      toast.show({ kind: 'info', message: 'Saved.' }, 1500);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const air = s.airing;
  const move = (i: number, d: number) => {
    const order = [...air.sourceOrder];
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j] as (typeof order)[number], order[i] as (typeof order)[number]];
    void save({ ...s, airing: { ...air, sourceOrder: order } });
  };
  return (
    <section className="subsection tracking-settings" aria-labelledby="ts-heading">
      <h3 id="ts-heading">Tracking</h3>
      <Checkbox
        label="Offer the average of my sub-ratings as the overall rating"
        hint="Shown as a suggestion only; your overall rating never changes by itself."
        checked={s.aspectSuggestion}
        onChange={(v) => void save({ ...s, aspectSuggestion: v })}
      />
      <Checkbox
        label="Count unwatched specials as gaps"
        hint="Season 0 episodes that have already aired."
        checked={s.gapsIncludeSpecials}
        onChange={(v) => void save({ ...s, gapsIncludeSpecials: v })}
      />
      <Checkbox
        label="Show a random highlight on Home"
        hint="Spoiler-flagged highlights of shielded items are never picked."
        checked={s.randomHighlightCard}
        onChange={(v) => void save({ ...s, randomHighlightCard: v })}
      />

      <h4>Airing this week</h4>
      <Checkbox
        label="Refresh the schedule when the app starts"
        hint="Off by default. Runs in the background a little after startup, only when online."
        checked={air.refreshOnStart}
        onChange={(v) => void save({ ...s, airing: { ...air, refreshOnStart: v } })}
      />
      <SelectField
        label="Week starts on"
        value={String(air.weekStart) as '0' | '1' | '6'}
        options={[
          { value: '1', label: 'Monday' },
          { value: '0', label: 'Sunday' },
          { value: '6', label: 'Saturday' },
        ]}
        onChange={(v) => void save({ ...s, airing: { ...air, weekStart: Number(v) as 0 | 1 | 6 } })}
      />
      <SelectField
        label="Follow"
        value={air.include}
        options={[
          { value: 'inProgress', label: 'In Progress shows only' },
          { value: 'inProgressAndPlanned', label: 'In Progress, Planned and waiting-for-more shows' },
        ]}
        onChange={(v) => void save({ ...s, airing: { ...air, include: v } })}
      />
      <fieldset className="check-group">
        <legend>Source order (used when sources disagree)</legend>
        <ol className="order-list">
          {air.sourceOrder.map((id, i) => (
            <li key={id} className="row">
              <span>{SOURCE_NAMES[id]}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Move ${SOURCE_NAMES[id]} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <IconArrowUp />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Move ${SOURCE_NAMES[id]} down`}
                disabled={i === air.sourceOrder.length - 1}
                onClick={() => move(i, 1)}
              >
                <IconArrowDown />
              </button>
            </li>
          ))}
        </ol>
        <p className="field-hint">
          Turn sources on or off in Settings → Providers. AniList is off by default because its terms restrict
          use in tracking apps.
        </p>
      </fieldset>

      <AspectsManager />
      <ExperienceOptionsManager />
    </section>
  );
}

/* ------------------------------------------------------------------ aspects */

function AspectsManager() {
  const toast = useToast();
  const [type, setType] = useState<MediaType>('movie');
  const q = useAsync(() => call(getApi().aspects.list({ type, includeArchived: true })), [type]);
  const [newName, setNewName] = useState('');
  const [confirm, setConfirm] = useState<{ aspect: AspectView; items: number } | null>(null);
  const inputId = useId();
  const all = q.data ?? [];
  const active = all.filter((a) => !a.archived);
  const archived = all.filter((a) => a.archived);
  const run = async (p: Promise<AspectView[]>, msg: string) => {
    try {
      q.setData(await p);
      toast.show({ kind: 'info', message: msg }, 2500);
      return true;
    } catch (e) {
      toast.error(errorOf(e));
      return false;
    }
  };
  const reorder = (i: number, d: number) => {
    const ids = active.map((a) => a.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    void run(call(getApi().aspects.reorder({ type, ids })), 'Order saved.');
  };
  const [renaming, setRenaming] = useState<AspectView | null>(null);
  const askDelete = async (a: AspectView) => {
    try {
      const u = await call(getApi().aspects.usage({ id: a.id }));
      if (u.values === 0) void run(call(getApi().aspects.remove({ id: a.id })), `Deleted “${a.name}”.`);
      else setConfirm({ aspect: a, items: u.items });
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <div className="aspects-manager">
      <h4>Sub-rating aspects</h4>
      <SelectField
        label="Media type"
        value={type}
        options={MEDIA_TYPES.map((t) => ({ value: t, label: typeLabel(t) }))}
        onChange={setType}
      />
      {!q.data ? (
        <Loading />
      ) : (
        <>
          <p className="field-hint">
            Up to {MAX_ACTIVE_ASPECTS} active aspects per type ({active.length} in use).
          </p>
          <ul className="manage-list">
            {active.map((a, i) => (
              <li key={a.id} className="row wrap">
                <span className="grow">
                  {a.name} <span className="muted">({a.count} rated)</span>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${a.name} up`}
                  disabled={i === 0}
                  onClick={() => reorder(i, -1)}
                >
                  <IconArrowUp />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${a.name} down`}
                  disabled={i === active.length - 1}
                  onClick={() => reorder(i, 1)}
                >
                  <IconArrowDown />
                </button>
                <button
                  aria-label={`Rename ${a.name}`}
                  type="button"
                  className="button button-small"
                  onClick={() => setRenaming(a)}
                >
                  Rename
                </button>
                <button
                  aria-label={`Hide ${a.name}`}
                  type="button"
                  className="button button-small"
                  onClick={() =>
                    void run(
                      call(getApi().aspects.archive({ id: a.id, archived: true })),
                      `“${a.name}” hidden.`,
                    )
                  }
                >
                  Hide
                </button>
                <button
                  aria-label={`Delete ${a.name}`}
                  type="button"
                  className="button button-small button-danger"
                  onClick={() => void askDelete(a)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              void run(call(getApi().aspects.save({ type, id: null, name: newName })), 'Aspect added.').then(
                (ok) => ok && setNewName(''),
              );
            }}
          >
            <label htmlFor={inputId} className="visually-hidden">
              New aspect name
            </label>
            <input
              id={inputId}
              className="input"
              value={newName}
              maxLength={40}
              placeholder="New aspect (e.g. Soundtrack)"
              onChange={(e) => setNewName(e.target.value)}
              disabled={active.length >= MAX_ACTIVE_ASPECTS}
            />
            <button
              type="submit"
              className="button"
              disabled={active.length >= MAX_ACTIVE_ASPECTS || !newName.trim()}
            >
              Add aspect
            </button>
          </form>
          {archived.length > 0 && (
            <details>
              <summary>Hidden aspects ({archived.length})</summary>
              <ul className="manage-list">
                {archived.map((a) => (
                  <li key={a.id} className="row wrap">
                    <span className="grow">
                      {a.name} <span className="muted">({a.count} rated)</span>
                    </span>
                    <button
                      aria-label={`Show ${a.name}`}
                      type="button"
                      className="button button-small"
                      disabled={active.length >= MAX_ACTIVE_ASPECTS}
                      onClick={() =>
                        void run(
                          call(getApi().aspects.archive({ id: a.id, archived: false })),
                          `“${a.name}” shown again.`,
                        )
                      }
                    >
                      Show
                    </button>
                    <button
                      aria-label={`Delete ${a.name}`}
                      type="button"
                      className="button button-small button-danger"
                      onClick={() => void askDelete(a)}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {renaming && (
        <PromptDialog
          title={`Rename “${renaming.name}”`}
          label="Aspect name"
          initial={renaming.name}
          maxLength={40}
          onClose={() => setRenaming(null)}
          onSave={async (name) => {
            try {
              q.setData(await call(getApi().aspects.save({ type, id: renaming.id, name })));
              setRenaming(null);
              toast.show({ kind: 'info', message: 'Renamed.' }, 2500);
              return null;
            } catch (e) {
              const err = errorOf(e);
              return Object.values(err.fieldErrors ?? {})[0] ?? err.message;
            }
          }}
        />
      )}
      {confirm && (
        <Dialog
          title={`Delete “${confirm.aspect.name}”?`}
          size="small"
          role="alertdialog"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button type="button" className="button" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              {!confirm.aspect.archived && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    const a = confirm.aspect;
                    setConfirm(null);
                    void run(
                      call(getApi().aspects.archive({ id: a.id, archived: true })),
                      `“${a.name}” hidden; ratings kept.`,
                    );
                  }}
                >
                  Keep it hidden instead
                </button>
              )}
              <button
                type="button"
                className="button button-danger"
                onClick={() => {
                  const a = confirm.aspect;
                  setConfirm(null);
                  void run(
                    call(getApi().aspects.remove({ id: a.id })),
                    `Deleted “${a.name}” and its ratings.`,
                  );
                }}
              >
                Delete ratings
              </button>
            </>
          }
        >
          <p>
            {confirm.items} item{confirm.items === 1 ? ' has' : 's have'} a “{confirm.aspect.name}” rating.
            Deleting removes those ratings. Hiding keeps them and takes the aspect off item pages.
          </p>
        </Dialog>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ experience options */

function ExperienceOptionsManager() {
  const toast = useToast();
  const [type, setType] = useState<MediaType>('game');
  const [kind, setKind] = useState<'platform' | 'format'>('platform');
  const q = useAsync(() => call(getApi().experience.options({ type, includeArchived: true })), [type]);
  const [newName, setNewName] = useState('');
  const inputId = useId();
  const all = (q.data ?? []).filter((o) => o.kind === kind);
  const active = all.filter((o) => !o.archived);
  const archived = all.filter((o) => o.archived);
  const run = async (p: Promise<ExperienceOptionView[]>, msg: string) => {
    try {
      q.setData(await p);
      toast.show({ kind: 'info', message: msg }, 2500);
      return true;
    } catch (e) {
      toast.error(errorOf(e));
      return false;
    }
  };
  const reorder = (i: number, d: number) => {
    const ids = active.map((a) => a.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    void run(call(getApi().experience.reorderOptions({ type, kind, ids })), 'Order saved.');
  };
  const kindLabel = kind === 'platform' ? 'platform' : 'format';
  const [renaming, setRenaming] = useState<ExperienceOptionView | null>(null);
  return (
    <div className="experience-manager">
      {renaming && (
        <PromptDialog
          title={`Rename “${renaming.name}”`}
          label="Name"
          initial={renaming.name}
          maxLength={60}
          onClose={() => setRenaming(null)}
          onSave={async (name) => {
            try {
              q.setData(await call(getApi().experience.saveOption({ type, kind, id: renaming.id, name })));
              setRenaming(null);
              toast.show({ kind: 'info', message: 'Renamed.' }, 2500);
              return null;
            } catch (e) {
              const err = errorOf(e);
              return Object.values(err.fieldErrors ?? {})[0] ?? err.message;
            }
          }}
        />
      )}
      <h4>“How I experienced it” options</h4>
      <div className="row wrap">
        <SelectField
          label="Media type"
          value={type}
          options={MEDIA_TYPES.map((t) => ({ value: t, label: typeLabel(t) }))}
          onChange={setType}
        />
        <SelectField
          label="List"
          value={kind}
          options={[
            { value: 'platform', label: 'Platforms / services' },
            { value: 'format', label: 'Formats' },
          ]}
          onChange={setKind}
        />
      </div>
      {!q.data ? (
        <Loading />
      ) : (
        <>
          <ul className="manage-list">
            {active.map((o, i) => (
              <li key={o.id} className="row wrap">
                <span className="grow">
                  {o.name} <span className="muted">({o.count} used)</span>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${o.name} up`}
                  disabled={i === 0}
                  onClick={() => reorder(i, -1)}
                >
                  <IconArrowUp />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${o.name} down`}
                  disabled={i === active.length - 1}
                  onClick={() => reorder(i, 1)}
                >
                  <IconArrowDown />
                </button>
                <button
                  aria-label={`Rename ${o.name}`}
                  type="button"
                  className="button button-small"
                  onClick={() => setRenaming(o)}
                >
                  Rename
                </button>
                <button
                  aria-label={`Hide ${o.name}`}
                  type="button"
                  className="button button-small"
                  onClick={() =>
                    void run(
                      call(getApi().experience.archiveOption({ id: o.id, archived: true })),
                      `“${o.name}” hidden.`,
                    )
                  }
                >
                  Hide
                </button>
              </li>
            ))}
          </ul>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              void run(
                call(getApi().experience.saveOption({ type, kind, id: null, name: newName })),
                `Added ${kindLabel}.`,
              ).then((ok) => ok && setNewName(''));
            }}
          >
            <label htmlFor={inputId} className="visually-hidden">
              New {kindLabel} name
            </label>
            <input
              id={inputId}
              className="input"
              value={newName}
              maxLength={60}
              placeholder={`New ${kindLabel}`}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="submit" className="button" disabled={!newName.trim()}>
              Add {kindLabel}
            </button>
          </form>
          {archived.length > 0 && (
            <details>
              <summary>Hidden ({archived.length})</summary>
              <ul className="manage-list">
                {archived.map((o) => (
                  <li key={o.id} className="row wrap">
                    <span className="grow">{o.name}</span>
                    <button
                      aria-label={`Show ${o.name}`}
                      type="button"
                      className="button button-small"
                      onClick={() =>
                        void run(
                          call(getApi().experience.archiveOption({ id: o.id, archived: false })),
                          `“${o.name}” shown again.`,
                        )
                      }
                    >
                      Show
                    </button>
                  </li>
                ))}
              </ul>
              <p className="field-hint">Hidden options stay on items that already use them.</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
