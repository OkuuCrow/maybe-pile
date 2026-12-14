/**
 * 2.4 §7 — Tag manager (Full mode). Lists every tag with its item count and last use;
 * rename (renaming onto an existing tag offers a merge), merge several tags with a preview,
 * delete with the affected count, and clean up unused tags. Every change can be undone
 * from the toast for the rest of the session.
 */
import { useEffect, useState } from 'react';
import type { MergePreview } from '../../../domain/tag-manager';
import type { TagOpResult, TagView } from '../../../shared/views-24';
import { call, errorOf, getApi } from '../../app/api';
import { useApp } from '../../app/context';
import { fmtDateTime } from '../../app/strings';
import { useToast } from '../../app/toast';
import { ConfirmDialog, Dialog, PromptDialog } from '../../components/Dialog';
import { EmptyState, ErrorBox, Loading } from '../../components/Bits';
import { SelectField, TextField } from '../../components/Fields';

type Sort = 'name' | 'count' | 'recent';

/** The library reads a one-shot filter hint from sessionStorage when it mounts. */
function openLibraryWithTag(name: string): void {
  try {
    sessionStorage.setItem('mp-library-hint', JSON.stringify({ tags: [name] }));
  } catch {
    /* storage unavailable: the library just opens unfiltered */
  }
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function TagManagerPage() {
  const app = useApp();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [tags, setTags] = useState<TagView[] | null>(null);
  const [error, setError] = useState<ReturnType<typeof errorOf> | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [renaming, setRenaming] = useState<TagView | null>(null);
  const [mergeOffer, setMergeOffer] = useState<{ from: TagView; intoId: number; intoName: string } | null>(
    null,
  );
  const [merging, setMerging] = useState<number[] | null>(null);
  const [deleting, setDeleting] = useState<TagView | null>(null);
  const [cleanup, setCleanup] = useState<TagView[] | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(t);
  }, [query]);

  const load = () =>
    void call(getApi().tags.list({ sort, query: debounced }))
      .then((t) => {
        setTags(t);
        setError(null);
        setSelected((sel) => new Set([...sel].filter((id) => t.some((x) => x.id === id))));
      })
      .catch((e: unknown) => setError(errorOf(e)));
  useEffect(load, [sort, debounced, app.dataVersion]);

  const done = (r: TagOpResult, message: string) => {
    load();
    app.bumpData();
    toast.success(message, {
      label: 'Undo',
      run: () =>
        void call(getApi().tags.undo({ token: r.undoToken }))
          .then((u) => {
            load();
            app.bumpData();
            toast.show({
              kind: 'info',
              message: u.restored ? 'Undone.' : 'That change can no longer be undone.',
            });
          })
          .catch((e: unknown) => toast.error(errorOf(e))),
    });
  };

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const openCleanup = async () => {
    try {
      setCleanup(await call(getApi().tags.unused()));
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  if (error) return <ErrorBox error={error} onRetry={load} />;

  return (
    <div className="page tag-manager">
      <h1>Tag manager</h1>
      <div className="toolbar row wrap">
        <TextField label="Search tags" value={query} onChange={setQuery} />
        <SelectField
          label="Sort by"
          value={sort}
          options={[
            { value: 'name', label: 'Name' },
            { value: 'count', label: 'Most used' },
            { value: 'recent', label: 'Recently used' },
          ]}
          onChange={setSort}
        />
        <button
          type="button"
          className="button"
          disabled={selected.size < 2}
          onClick={() => setMerging([...selected])}
        >
          Merge selected{selected.size >= 2 ? ` (${selected.size})` : ''}…
        </button>
        <button type="button" className="button" onClick={() => void openCleanup()}>
          Clean up unused tags…
        </button>
      </div>
      {!tags ? (
        <Loading />
      ) : tags.length === 0 ? (
        <EmptyState
          art={debounced ? 'search' : 'library'}
          title={debounced ? 'No matching tags' : 'No tags yet'}
        >
          {debounced ? 'Try a different search.' : 'Add tags to items and they appear here.'}
        </EmptyState>
      ) : (
        <table className="table tag-table">
          <caption className="visually-hidden">
            {plural(tags.length, 'tag')}. Select two or more to merge them.
          </caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Select</span>
              </th>
              <th scope="col">Tag</th>
              <th scope="col">Items</th>
              <th scope="col">Last used</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tags.map((t) => (
              <tr key={t.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.has(t.id)}
                    onChange={() => toggle(t.id)}
                    aria-label={`Select ${t.name}`}
                  />
                </td>
                <th scope="row">
                  <a href="#/library" onClick={() => openLibraryWithTag(t.name)}>
                    {t.name}
                  </a>
                </th>
                <td>{t.count}</td>
                <td>{t.lastUsedAt ? fmtDateTime(t.lastUsedAt) : <span className="muted">Never</span>}</td>
                <td>
                  <span className="row wrap">
                    <button
                      aria-label={`Rename ${t.name}`}
                      type="button"
                      className="button button-small"
                      onClick={() => setRenaming(t)}
                    >
                      Rename
                    </button>
                    <button
                      aria-label={`Delete ${t.name}`}
                      type="button"
                      className="button button-small button-danger"
                      onClick={() => setDeleting(t)}
                    >
                      Delete
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {renaming && (
        <PromptDialog
          title={`Rename “${renaming.name}”`}
          label="New name"
          initial={renaming.name}
          maxLength={64}
          hint="Renaming changes the tag on every item that has it."
          onClose={() => setRenaming(null)}
          onSave={async (name) => {
            try {
              const plan = await call(getApi().tags.planRename({ id: renaming.id, name }));
              if (plan.kind === 'invalid') return plan.message;
              if (plan.kind === 'unchanged') {
                setRenaming(null);
                return null;
              }
              if (plan.kind === 'merge') {
                setMergeOffer({ from: renaming, intoId: plan.intoId, intoName: plan.intoName });
                setRenaming(null);
                return null;
              }
              const r = await call(getApi().tags.rename({ id: renaming.id, name }));
              setRenaming(null);
              done(r, `Renamed “${renaming.name}” to “${plan.name}” on ${plural(r.itemsChanged, 'item')}.`);
              return null;
            } catch (e) {
              const err = errorOf(e);
              return Object.values(err.fieldErrors ?? {})[0] ?? err.message;
            }
          }}
        />
      )}
      {mergeOffer && (
        <ConfirmDialog
          title="Merge into the existing tag?"
          message={
            <p>
              A tag called “{mergeOffer.intoName}” already exists. Merge “{mergeOffer.from.name}” into it?
              Items with either tag end up with “{mergeOffer.intoName}”.
            </p>
          }
          confirmLabel="Merge"
          onCancel={() => setMergeOffer(null)}
          onConfirm={() => {
            const m = mergeOffer;
            setMergeOffer(null);
            void call(
              getApi().tags.merge({ ids: [m.from.id, m.intoId], survivorId: m.intoId, newName: null }),
            )
              .then((r) => done(r, `Merged “${m.from.name}” into “${m.intoName}”.`))
              .catch((e: unknown) => toast.error(errorOf(e)));
          }}
        />
      )}
      {merging && tags && (
        <MergeDialog
          tags={tags.filter((t) => merging.includes(t.id))}
          onClose={() => setMerging(null)}
          onDone={(r, msg) => {
            setMerging(null);
            setSelected(new Set());
            done(r, msg);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          destructive
          message={
            <p>
              {deleting.count === 0
                ? 'No items use this tag.'
                : `The tag is removed from ${plural(deleting.count, 'item')}. The items themselves are kept.`}{' '}
              You can undo this from the message that follows.
            </p>
          }
          confirmLabel="Delete tag"
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const t = deleting;
            setDeleting(null);
            void call(getApi().tags.remove({ id: t.id }))
              .then((r) => done(r, `Deleted “${t.name}”.`))
              .catch((e: unknown) => toast.error(errorOf(e)));
          }}
        />
      )}
      {cleanup && (
        <ConfirmDialog
          title="Clean up unused tags"
          message={
            cleanup.length === 0 ? (
              <p>There are no unused tags.</p>
            ) : (
              <>
                <p>These {plural(cleanup.length, 'tag')} are not on any item and will be removed:</p>
                <ul className="plain-list tag-cleanup-list">
                  {cleanup.slice(0, 50).map((t) => (
                    <li key={t.id}>{t.name}</li>
                  ))}
                  {cleanup.length > 50 && <li>…and {cleanup.length - 50} more</li>}
                </ul>
              </>
            )
          }
          confirmLabel={cleanup.length === 0 ? 'OK' : 'Remove unused tags'}
          onCancel={() => setCleanup(null)}
          onConfirm={() => {
            const n = cleanup.length;
            setCleanup(null);
            if (n === 0) return;
            void call(getApi().tags.cleanupUnused())
              .then((r) => done(r, `Removed ${plural(r.removed, 'unused tag')}.`))
              .catch((e: unknown) => toast.error(errorOf(e)));
          }}
        />
      )}
    </div>
  );
}

function MergeDialog({
  tags,
  onClose,
  onDone,
}: {
  tags: TagView[];
  onClose: () => void;
  onDone: (r: TagOpResult, message: string) => void;
}) {
  const toast = useToast();
  const first = [...tags].sort((a, b) => b.count - a.count)[0];
  const [survivorId, setSurvivorId] = useState<number>(first?.id ?? 0);
  const [newName, setNewName] = useState('');
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = tags.map((t) => t.id);
  useEffect(() => {
    setPreview(null);
    void call(getApi().tags.mergePreview({ ids, survivorId }))
      .then(setPreview)
      .catch((e: unknown) => toast.error(errorOf(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [survivorId, ids.join(',')]);
  const survivor = tags.find((t) => t.id === survivorId);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await call(getApi().tags.merge({ ids, survivorId, newName: newName.trim() || null }));
      onDone(r, `Merged ${plural(tags.length, 'tag')} into “${newName.trim() || survivor?.name || ''}”.`);
    } catch (e) {
      toast.error(errorOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`Merge ${plural(tags.length, 'tag')}`}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => void submit()}
            disabled={busy || !preview}
          >
            {busy ? 'Merging…' : 'Merge'}
          </button>
        </>
      }
    >
      <fieldset className="check-group">
        <legend>Keep this tag</legend>
        {tags.map((t) => (
          <label key={t.id} className="check-inline">
            <input
              type="radio"
              name="survivor"
              checked={survivorId === t.id}
              onChange={() => setSurvivorId(t.id)}
            />{' '}
            {t.name} ({plural(t.count, 'item')})
          </label>
        ))}
      </fieldset>
      <TextField label="New name (optional)" value={newName} onChange={setNewName} maxLength={64} />
      <p role="status">
        {preview
          ? `${plural(preview.itemsAffected, 'item')} will have “${newName.trim() || survivor?.name || ''}”. ${
              preview.itemsWithSeveral > 0
                ? `${plural(preview.itemsWithSeveral, 'item')} had more than one of these tags.`
                : ''
            }`
          : 'Working out the preview…'}
      </p>
    </Dialog>
  );
}
