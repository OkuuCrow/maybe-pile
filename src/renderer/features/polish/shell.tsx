/**
 * 2.3 app-shell hosts:
 *  - DropReasonHost (§3.6): non-blocking, skippable "why did you drop it?" after a single drop;
 *    bulk drops never prompt (a toast offers "Set reason for all…").
 *  - LimitNoticeHost (§3.5): soft in-progress limit notice after anything starts an item —
 *    "Start anyway" / "Put another on hold…". It never blocks or reverts anything.
 *  - WhatsNewHost / WhatsNewPage (§3.11): bundled changelog after an update (no network).
 * Status changes arrive as STATUS_EVENT from app/api.ts, so every path (item page, bulk,
 * one-tap progress, triage, Pick for Me) is covered in one place.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import changelog from '../../../../CHANGELOG.md?raw';
import { parseChangelog, whatsNewToShow } from '../../../domain/polish';
import type { MediaType } from '../../../shared/enums';
import type { DropReasonView } from '../../../shared/ipc-contract-23';
import type { ItemSummary } from '../../../shared/types';
import { STATUS_EVENT, call, errorOf, getApi, type StatusChangeDetail } from '../../app/api';
import { useApp } from '../../app/context';
import { typeLabelPlural } from '../../app/strings';
import { useToast } from '../../app/toast';
import { Dialog } from '../../components/Dialog';

const CHANGELOG = parseChangelog(changelog);

function useStatusEvents(fn: (d: StatusChangeDetail) => void): void {
  useEffect(() => {
    const h = (e: Event) => fn((e as CustomEvent<StatusChangeDetail>).detail);
    window.addEventListener(STATUS_EVENT, h);
    return () => window.removeEventListener(STATUS_EVENT, h);
  }, [fn]);
}

/* ------------------------------------------------------------------ §3.6 drop reasons */

export function DropReasonForm({
  ids,
  title,
  onDone,
  initial,
}: {
  ids: string[];
  title: string;
  onDone: (saved: boolean) => void;
  initial?: { reasonIds: string[]; note: string | null };
}) {
  const toast = useToast();
  const app = useApp();
  const gid = useId();
  const [reasons, setReasons] = useState<DropReasonView[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set(initial?.reasonIds ?? []));
  const [note, setNote] = useState(initial?.note ?? '');
  useEffect(() => {
    void call(getApi().drops.reasons({ includeArchived: false }))
      .then(setReasons)
      .catch(() => setReasons([]));
  }, []);
  const save = async () => {
    try {
      await call(getApi().drops.setForItems({ ids, reasonIds: [...chosen], note: note.trim() || null }));
      toast.success(ids.length > 1 ? `Reason saved for ${ids.length} items.` : 'Reason saved.');
      app.bumpData();
      onDone(true);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <section className="card drop-prompt" aria-labelledby={`${gid}-h`}>
      <h2 id={`${gid}-h`} className="drop-prompt-title">
        Why did you drop {title}? <span className="muted">(optional)</span>
      </h2>
      <div className="chip-row" role="group" aria-label="Reasons">
        {(reasons ?? []).map((r) => (
          <button
            key={r.id}
            type="button"
            className="chip-toggle chip"
            aria-pressed={chosen.has(r.id)}
            onClick={() =>
              setChosen((s) => {
                const n = new Set(s);
                if (n.has(r.id)) n.delete(r.id);
                else n.add(r.id);
                return n;
              })
            }
          >
            {chosen.has(r.id) ? '✓ ' : ''}
            {r.label}
          </button>
        ))}
      </div>
      <div className="field">
        <label htmlFor={`${gid}-note`}>Note (one line)</label>
        <input
          id={`${gid}-note`}
          className="input"
          maxLength={140}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="button-row">
        <button type="button" className="button button-primary" onClick={() => void save()}>
          Save reason
        </button>
        <button type="button" className="button" onClick={() => onDone(false)}>
          Skip
        </button>
      </div>
    </section>
  );
}

export function DropReasonHost() {
  const app = useApp();
  const toast = useToast();
  const [pending, setPending] = useState<{ ids: string[]; title: string } | null>(null);
  const enabled = app.level === 'full' && (app.settings?.polish.dropReasonPrompt ?? true);
  const onStatus = useMemo(
    () => (d: StatusChangeDetail) => {
      if (!enabled || d.status !== 'dropped') return;
      if (d.bulk) {
        toast.show(
          {
            kind: 'info',
            message: `${d.ids.length} items dropped.`,
            action: {
              label: 'Set reason for all…',
              run: () => setPending({ ids: d.ids, title: `these ${d.ids.length} items` }),
            },
          },
          10_000,
        );
        return;
      }
      const id = d.ids[0];
      if (!id) return;
      void call(getApi().items.get({ id }))
        .then((it) => setPending({ ids: [id], title: it.meta.title }))
        .catch(() => undefined);
    },
    [enabled, toast],
  );
  useStatusEvents(onStatus);
  if (!pending) return null;
  return <DropReasonForm ids={pending.ids} title={pending.title} onDone={() => setPending(null)} />;
}

/* ------------------------------------------------------------------ §3.5 limits */

export function PutOnHoldDialog({
  type,
  excludeId,
  onClose,
}: {
  type: MediaType;
  excludeId: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const app = useApp();
  const [items, setItems] = useState<ItemSummary[] | null>(null);
  useEffect(() => {
    void call(getApi().limits.inProgress({ type, excludeId }))
      .then(setItems)
      .catch(() => setItems([]));
  }, [type, excludeId]);
  const hold = async (it: ItemSummary) => {
    try {
      await call(
        getApi().items.setStatus({
          id: it.id,
          status: 'on_hold',
          startNewPass: false,
          clearDateCompleted: false,
          fillRemaining: false,
        }),
      );
      toast.success(`${it.title} is on hold.`);
      app.bumpData();
      onClose();
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <Dialog
      title={`Put another ${typeLabelPlural(type).toLowerCase().replace(/s$/, '')} on hold`}
      onClose={onClose}
      size="small"
    >
      {items === null && <p role="status">Loading…</p>}
      {items?.length === 0 && <p className="muted">Nothing else is in progress.</p>}
      <ul className="plain-list">
        {items?.map((it) => (
          <li key={it.id} className="row">
            <span className="grow">{it.title}</span>
            <button type="button" className="button button-small" onClick={() => void hold(it)}>
              Put on hold
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function LimitNoticeHost() {
  const app = useApp();
  const [notice, setNotice] = useState<{
    type: MediaType;
    count: number;
    limit: number;
    itemId: string;
  } | null>(null);
  const [holding, setHolding] = useState(false);
  const enabled = app.level === 'full';
  const onStatus = useMemo(
    () => (d: StatusChangeDetail) => {
      if (!enabled || d.status !== 'in_progress') return;
      void (async () => {
        const status = await call(getApi().limits.status()).catch(() => []);
        if (status.length === 0) return;
        for (const id of d.ids.slice(0, 50)) {
          const it = await call(getApi().items.get({ id })).catch(() => null);
          const lim = it && status.find((s) => s.type === it.type);
          if (it && lim && lim.inProgress > lim.limit) {
            setNotice({ type: it.type, count: lim.inProgress, limit: lim.limit, itemId: id });
            return;
          }
        }
      })();
    },
    [enabled],
  );
  useStatusEvents(onStatus);
  if (!notice) return null;
  const noun = typeLabelPlural(notice.type).toLowerCase();
  return (
    <div className="notice notice-warning limit-notice" role="status">
      <div className="notice-content">
        <p>
          <strong>
            {notice.count} {noun} in progress
          </strong>{' '}
          — your soft limit is {notice.limit}. Nothing was blocked.
        </p>
        <div className="button-row">
          <button type="button" className="button button-small" onClick={() => setNotice(null)}>
            Start anyway
          </button>
          <button type="button" className="button button-small" onClick={() => setHolding(true)}>
            Put another on hold…
          </button>
        </div>
      </div>
      {holding && (
        <PutOnHoldDialog
          type={notice.type}
          excludeId={notice.itemId}
          onClose={() => {
            setHolding(false);
            setNotice(null);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ §3.11 What's new */

export function WhatsNewHost() {
  const app = useApp();
  const version = app.info?.version ?? null;
  const wn = app.settings?.polish.whatsNew;
  const [closed, setClosed] = useState(false);
  const [dontShow, setDontShow] = useState(false);
  const cbId = useId();
  const sections = useMemo(
    () => (version && wn ? whatsNewToShow(CHANGELOG, version, wn.lastSeenVersion, wn.dontShow) : []),
    [version, wn],
  );
  useEffect(() => {
    // A fresh install records the version silently (nothing is "new" yet).
    const s = app.settings;
    if (s && version && /^\d+\.\d+\.\d+$/.test(version) && s.polish.whatsNew.lastSeenVersion === null)
      void app
        .updateSettings({
          polish: { ...s.polish, whatsNew: { ...s.polish.whatsNew, lastSeenVersion: version } },
        })
        .catch(() => undefined);
  }, [app, version]);
  if (closed || sections.length === 0 || !version || !app.settings) return null;
  const close = () => {
    setClosed(true);
    const s = app.settings;
    if (s)
      void app
        .updateSettings({
          polish: {
            ...s.polish,
            whatsNew: { lastSeenVersion: version, dontShow: dontShow || s.polish.whatsNew.dontShow },
          },
        })
        .catch(() => undefined);
  };
  return (
    <section className="card whats-new" aria-labelledby="whats-new-h">
      <h2 id="whats-new-h">What’s new in {version}</h2>
      <ChangelogSections sections={sections.slice(0, 3)} />
      <div className="button-row">
        <label className="check-inline" htmlFor={cbId}>
          <input
            id={cbId}
            type="checkbox"
            checked={dontShow}
            onChange={(e) => setDontShow(e.target.checked)}
          />
          Don’t show again after updates
        </label>
        <button type="button" className="button button-primary" onClick={close}>
          Got it
        </button>
      </div>
    </section>
  );
}

/** Renders changelog Markdown as plain structured text (no HTML injection, ever). */
function ChangelogSections({ sections }: { sections: { version: string; title: string; body: string }[] }) {
  return (
    <>
      {sections.map((s) => (
        <details key={s.version} className="changelog-section" open={sections.length === 1}>
          <summary>
            {s.version} {s.title && <span className="muted">— {s.title}</span>}
          </summary>
          {s.body.split(/\n{2,}/).map((para, i) => {
            const lines = para.split('\n');
            if (lines[0]?.startsWith('### ')) return <h3 key={i}>{lines[0].slice(4)}</h3>;
            if (lines.every((l) => /^\s*- /.test(l) || /^\s{2,}\S/.test(l)))
              return (
                <ul key={i}>
                  {lines
                    .join('\n')
                    .split(/\n(?=\s*- )/)
                    .map((l, j) => (
                      <li key={j}>{l.replace(/^\s*- /, '').replace(/\*\*|`/g, '')}</li>
                    ))}
                </ul>
              );
            return <p key={i}>{para.replace(/\*\*|`/g, '')}</p>;
          })}
        </details>
      ))}
    </>
  );
}

export function WhatsNewPage() {
  return (
    <div className="page">
      <h1>What’s new</h1>
      <p className="muted">From the changelog bundled with this version (nothing is downloaded).</p>
      <ChangelogSections sections={CHANGELOG.slice(0, 12)} />
    </div>
  );
}
