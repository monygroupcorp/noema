import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Dataset as DatasetT } from '../lib/api';
import {
  imagesFrom, imagesFromClipboard, imagesFromDrop, mergeFiles, partitionUploadable, rejectedFilesNote, UPLOADABLE_IMAGE_ACCEPT,
} from '../lib/fileIngest';
import { appendFailureNote, appendMediaRequest } from '../lib/muse';
import { runBatch, uploadAsset } from '../lib/upload';
import '../screens/muse.css';

// Add images to a dataset (noema-260, given a home on the dataset screen by noema-265).
//
// The panel is a component rather than a screen-local function because two surfaces
// render it: the moodboard (`/datasets/:id/muse`), where widening the SET is the second
// exit off a thin floor, and the dataset screen (`/datasets/:id`), which is the page a
// person opens to work on a set. It takes everything it needs as props, so both call
// sites hand it their own dataset and their own follow-on chain.
//
// The class names are the `muse-*` ones the panel was written against; the stylesheet is
// imported here so the panel carries its own appearance to whichever screen renders it.

/** One error, as short prose. */
function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}


/** What one chosen file is doing, as words. A row that says nothing while a batch runs
 *  is a row the user cannot tell apart from a stuck one. */
const FILE_STATE: Record<string, string> = {
  waiting: 'waiting',
  uploading: 'uploading…',
  added: 'uploaded',
  failed: 'did not upload',
};

/**
 * Add images to a set (noema-260) — on the moodboard it is V7's second exit and the only
 * control there that writes to the DATASET rather than to the session; on the dataset
 * screen it is how the set itself is grown.
 *
 * Three properties it holds, each of them a rule rather than a preference:
 *
 *   AN EMPTY SELECTION FIRES NOTHING. No signature, no PUT, no append. An append of
 *   nothing would still mint a dataset version and recompute every pass' coverage over
 *   an unchanged set — a version recording that nothing happened.
 *
 *   A FILE THAT FAILS DOES NOT TAKE THE BATCH WITH IT. What uploaded is appended and
 *   what did not is named. Abandoning the whole batch on one failure loses the user's
 *   other files for no reason.
 *
 *   THE SET IS REBUILT FROM THE RESPONSE. The append returns the whole dataset — the
 *   new version, the new media, and every caption pass' recomputed coverage — and that
 *   is what the screen re-renders from. A locally patched copy would be a version
 *   behind and would show a coverage denominator that no longer exists.
 */
export function AddImages({
  dataset, open, onOpenChange, onAppended, next, title = 'add images to the moodboard',
}: {
  dataset: DatasetT;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAppended: (dataset: DatasetT) => void;
  next: ReactNode;
  /** What the disclosure row says. The panel names the surface it sits on: a moodboard on
   *  the muse screen, the set itself on the dataset screen. */
  title?: string;
}) {
  const [pending, setPending] = useState<File[]>([]);
  const [states, setStates] = useState<Record<number, string>>({});
  const [appending, setAppending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);

  // One entry point for the dialog, drag-drop, a pasted screenshot and a chosen folder — each
  // hands back a `File[]`, already filtered to images, and this is where they join the same
  // pending list rather than four call sites each re-deriving it. A file storage will never sign
  // (a GIF, an AVIF) stops here, named with its reason, instead of joining the list and 400ing
  // at upload time; a HEIC passes, since uploadAsset converts it to a JPEG first.
  function addFiles(files: File[]) {
    if (files.length === 0) return;
    const { ok, rejected } = partitionUploadable(files);
    if (ok.length > 0) {
      setPending((cur) => mergeFiles(cur, ok));
      setStates({});
    }
    const note = rejectedFilesNote(rejected);
    setMsg(note ? { ok: false, text: note } : null);
  }

  // A paste anywhere on the page, while this panel is open, adds the screenshot or copied
  // image it carries — the same way drag-drop reaches the page rather than one input element.
  useEffect(() => {
    if (!open || appending) return;
    function onPaste(e: ClipboardEvent) {
      const images = imagesFromClipboard(e);
      if (images.length > 0) addFiles(images);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, appending]);

  async function append() {
    if (appending) return;
    // The refusal is the pure one: `appendMediaRequest` returns null for an empty list,
    // and nothing is signed, uploaded or posted.
    if (appendMediaRequest(pending.map((f) => f.name)) === null) {
      setMsg({ ok: false, text: 'choose some images first' });
      return;
    }
    setAppending(true);
    setMsg(null);
    setStates(Object.fromEntries(pending.map((_, i) => [i, 'waiting'])));

    // Concurrent, bounded, and each file settles on its own — a failure is reported against
    // that file and the rest carry on. This ran one file at a time before, so fifty images
    // took fifty round trips end to end.
    const batch = await runBatch(pending, (file) => uploadAsset(file), {
      onState: (i, st) => setStates((s) => ({ ...s, [i]: st === 'running' ? 'uploading' : st === 'done' ? 'added' : 'failed' })),
    });
    const uploaded = batch.ok;
    const failed = batch.failedIndexes.map((i) => pending[i].name);

    const request = appendMediaRequest(uploaded);
    if (!request) {
      setMsg({ ok: false, text: appendFailureNote(failed) ?? 'nothing uploaded, so nothing was added' });
      setAppending(false);
      return;
    }
    try {
      const { dataset: updated } = await api.addDatasetMedia(dataset.id, request);
      onAppended(updated);
      setPending([]);
      const n = request.mediaUrls.length;
      const note = appendFailureNote(failed);
      setMsg({
        ok: true,
        text: `${n} ${n === 1 ? 'image' : 'images'} added — the set is now ${updated.media.length}`
          + (note ? ` · ${note}` : '')
          + '. captioning is the next step; nothing has been spent yet.',
      });
    } catch (e) {
      setMsg({ ok: false, text: `those images uploaded but weren't added to the set: ${errText(e)}` });
    } finally {
      setAppending(false);
    }
  }

  const label = pending.length === 0
    ? 'Add images — free'
    : `Add ${pending.length} ${pending.length === 1 ? 'image' : 'images'} — free`;

  return (
    <section className="muse-add-images">
      <details open={open} onToggle={(e) => onOpenChange((e.target as HTMLDetailsElement).open)}>
        <summary className="muse-manual-summary">{title}</summary>
        <div
          className={`muse-add-images-body${dragOver ? ' drag-over' : ''}`}
          onDragOver={(e) => { if (appending) return; e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!appending) addFiles(imagesFromDrop(e.nativeEvent));
          }}
        >
          <div className="gt-sub mono">
            Three steps, and only the first is free: the images join the set, a caption pass has to
            read the set, and a decompose is what turns those captions into fragments on the floor.
            Drag images onto this panel, paste one from the clipboard, or choose a folder — every
            path lands in the same pending list below.
          </div>
          <div className="muse-add-images-row">
            <input
              type="file" accept={UPLOADABLE_IMAGE_ACCEPT} multiple disabled={appending}
              aria-label="images to add"
              onChange={(e) => { addFiles(imagesFrom(e.target.files ?? [])); e.target.value = ''; }}
            />
            <button type="button" className="btn ghost sm" disabled={appending}
              onClick={() => folderInput.current?.click()}>
              choose a folder
            </button>
            <input
              ref={folderInput} type="file" multiple disabled={appending} hidden
              aria-label="a folder of images to add"
              // @ts-expect-error — `webkitdirectory` has no type in React's DOM typings but every
              // evergreen browser honors it; it is what flattens subfolders into one FileList.
              webkitdirectory=""
              onChange={(e) => { addFiles(imagesFrom(e.target.files ?? [])); e.target.value = ''; }}
            />
            <button type="button" className="btn accent sm" disabled={appending || pending.length === 0}
              onClick={() => void append()}>
              {appending ? 'uploading…' : label}
            </button>
          </div>
          {pending.length > 0 && (
            <ul className="muse-add-files mono">
              {pending.map((f, i) => (
                <li key={`${i}:${f.name}`} className={`muse-add-file-row ${states[i] ?? 'waiting'}`}>
                  <span className="muse-add-file-name">{f.name}</span>
                  <span className="muse-add-file-state">{FILE_STATE[states[i] ?? 'waiting']}</span>
                </li>
              ))}
            </ul>
          )}
          {msg && <div className="gt-sub mono">{msg.text}</div>}
          {next}
        </div>
      </details>
    </section>
  );
}
