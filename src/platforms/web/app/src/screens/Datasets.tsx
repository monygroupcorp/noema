import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AppShell } from '../shell/AppShell';
import { Ic } from '../lib/icons';
import { READINESS, MODALITY_TOKEN, custodyGlyph, CUSTODY_LABEL, datasetStatsLine, type Readiness } from '../lib/datasets';
import {
  imagesFrom, imagesFromClipboard, imagesFromDrop, mergeFiles, partitionUploadable, rejectedFilesNote, UPLOADABLE_IMAGE_ACCEPT,
  isUploadableVideoFile, isUploadableAudioFile, partitionUploadableMedia, mediaRejectionNote,
  UPLOADABLE_VIDEO_ACCEPT, UPLOADABLE_AUDIO_ACCEPT, VIDEO_MAX_BYTES, AUDIO_MAX_BYTES,
} from '../lib/fileIngest';
import { runBatch, uploadAsset } from '../lib/upload';
import { api, getSession, type Dataset, type DatasetModality, type Vestigium } from '../lib/api';
import { doorPath } from '../lib/entry';
import { useProject, useProjectScope } from '../state/project';
import { ScopeBanner } from '../lib/ScopeBanner';
import { HoldingToggle } from '../lib/HoldingToggle';
import { liveRecords } from '../lib/muse';

const MODALITIES: DatasetModality[] = ['image', 'video', 'audio', '3d'];

/** Storage signs no 3d content-type at all (storageRouter's ALLOWED_CONTENT_TYPES) — a 3d file
 *  picked here could only ever 400. Said up front instead of offering a dead-end picker. */
const THREE_D_UPLOAD_NOTE = '3D datasets are generation-only for now. Use “From a generation” to build one.';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Datasets library (train-datasets-library-spec.md, render noema-train-datasets-library.png) —
// the entry to the training stack: a recognizable shelf of raw material with each set's own
// facts + a readiness line that names the next action. No downstream counts (datasets are
// inputs, not scoreboards). Imagery is earned here (personal assets, unlike the Registry).

/** Coarse "time ago" for `Dataset.mutatum` — mirrors the mock's `updated` field's grain. */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const min = Math.floor((Date.now() - then) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return `${Math.floor(day / 7)}w ago`;
}

// The backend doesn't persist a `readiness` enum (Q1's rich shape is custody/modality/
// captionsets/versions only) — derive the same three states from live data instead.
function readinessOf(d: Dataset): Readiness {
  // Over the working set: a set whose every image has been archived is thin again.
  if (liveRecords(d.media).length === 0) return 'thin';
  if (d.captionsets.length === 0) return 'needs-captioning';
  return 'ready';
}

const TILE_FALLBACK = ['#2b3a5e', '#324063', '#2f5d56', '#33406b'];

export function Datasets() {
  const [params] = useSearchParams();
  const { project: active } = useProject();
  const scope = useProjectScope(params.get('project'));
  // File actions target the scoped project (on a ?project= surface) else the active one.
  const target = (scope ?? active).id;
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);

  const refetch = () => api.listDatasetsFull().then(({ datasets: d }) => setDatasets(d)).catch(() => setDatasets([]));

  // This list is the caller's OWN datasets, so there is nothing to ask for without an account.
  // Asking anyway sent the anonymous commitment header at an owner-scoped route, which answers
  // auth.missing every time; the failure was swallowed into an empty list, so a signed-out
  // visitor was told they have no datasets rather than that they are not signed in.
  const signedIn = getSession() !== null;

  useEffect(() => {
    if (!signedIn) { setDatasets([]); return; }
    let live = true;
    api.listDatasetsFull()
      .then(({ datasets: d }) => { if (live) setDatasets(d); })
      .catch(() => { if (live) setDatasets([]); });
    return () => { live = false; };
  }, [signedIn]);

  // The public catalog (GET /v1/data/datasets/public) — mirroring Shelf.tsx's "your shelf" +
  // "browse the catalog" split: this list above is YOUR OWN datasets, this one is everything
  // the platform publishes for anyone to start Muse-ing on. A signed-in visitor opens it when
  // asked; a signed-out one has no shelf of their own, and the sign-in note above says the
  // catalog is open to anyone, so it is open from the first paint (REFERENCES.md REF-20).
  const [catOpen, setCatOpen] = useState(!signedIn);
  const [catalog, setCatalog] = useState<Dataset[] | null>(null);
  const [catErr, setCatErr] = useState<string | null>(null);

  useEffect(() => {
    if (!catOpen || catalog !== null) return;
    let live = true;
    api.listPublicDatasets()
      .then(({ datasets: d }) => { if (live) setCatalog(d); })
      .catch((e) => { if (live) setCatErr(msg(e)); });
    return () => { live = false; };
  }, [catOpen, catalog]);

  // An archived set is simply not here. The list route already excludes it server-side; this
  // filter is what holds when a record on this screen is archived after it was fetched, so the
  // shelf never keeps a card for a set that has left it (noema-267).
  const all = liveRecords(datasets ?? []);
  // When scoped to a project, show only its filed datasets (Provincia.datasetIds).
  const list = scope ? all.filter((d) => scope.datasetIds.includes(d.id)) : all;

  // ── New-dataset creation (both v1 ingestion paths — Q2/apiContract.ts
  // CreateDatasetRequestSchema: source 'upload' | 'generation', exactly one shape). ──
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<'upload' | 'generation'>('upload');
  const [name, setName] = useState('');
  const [modality, setModality] = useState<DatasetModality>('image');
  const [files, setFiles] = useState<File[]>([]);
  const [vestigia, setVestigia] = useState<Vestigium[] | null>(null);
  const [pickedActa, setPickedActa] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);

  // Paste, drop and a folder choice are image-only here — an image is the modality this goal
  // (dataset-ingest-is-starved) starves. Video and audio get the plain file dialog below
  // (non-image-datasets-cannot-be-uploaded); 3d has no uploadable type and keeps the
  // generation-only note.
  function addFiles(incoming: File[]) {
    if (incoming.length === 0) return;
    setFiles((cur) => mergeFiles(cur, incoming));
  }

  // Storage signs only png/jpeg/webp (storageRouter's ALLOWED_CONTENT_TYPES); a GIF or an AVIF
  // is an image (isImageFile lets it through) but would reach the server and 400 there instead
  // of here. Caught here instead, named and with a reason, rather than silently vanishing or
  // waiting for the upload to fail. A HEIC passes this gate too — uploadAsset converts it to a
  // JPEG before it ever reaches storage.
  function addImageFiles(incoming: File[]) {
    const { ok, rejected } = partitionUploadable(imagesFrom(incoming));
    addFiles(ok);
    const note = rejectedFilesNote(rejected);
    if (note) setErr(note);
  }

  // Storage also signs one video type (video/mp4) and one audio type (audio/mpeg), each with a
  // byte cap it enforces at sign time (storageRouter's MAX_BYTES). A file of the wrong type or
  // over that cap is caught here instead, named with its own reason.
  function addMediaFiles(kind: 'video' | 'audio', incoming: File[]) {
    const { isType, maxBytes } = kind === 'video'
      ? { isType: isUploadableVideoFile, maxBytes: VIDEO_MAX_BYTES }
      : { isType: isUploadableAudioFile, maxBytes: AUDIO_MAX_BYTES };
    const { ok, rejected } = partitionUploadableMedia(incoming, isType, maxBytes);
    addFiles(ok);
    const note = mediaRejectionNote(rejected);
    if (note) setErr(note);
  }

  useEffect(() => {
    if (!open || source !== 'upload' || modality !== 'image' || busy) return;
    function onPaste(e: ClipboardEvent) {
      const images = imagesFromClipboard(e);
      if (images.length > 0) addImageFiles(images);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source, modality, busy]);

  const openModal = () => {
    setOpen(true); setSource('upload'); setName(''); setModality('image');
    setFiles([]); setPickedActa(new Set()); setErr(null);
    if (vestigia === null) api.listVestigia(100).then((r) => setVestigia(r.vestigia)).catch(() => setVestigia([]));
  };
  const closeModal = () => { if (!busy) setOpen(false); };

  const toggleActum = (actumId: string) => setPickedActa((cur) => {
    const next = new Set(cur);
    if (next.has(actumId)) next.delete(actumId); else next.add(actumId);
    return next;
  });

  async function submitCreate() {
    if (!name.trim()) { setErr('name the dataset first'); return; }
    setBusy(true); setErr(null);
    try {
      if (source === 'upload') {
        // Storage signs no 3d content-type; the picker below is not shown for that modality, so
        // a file held from an earlier choice must not go up labelled as 3d.
        if (modality === '3d') throw new Error(THREE_D_UPLOAD_NOTE);
        if (files.length === 0) throw new Error('drop at least one file');
        // Bounded and settled per file. `Promise.all` threw the whole batch away on one
        // rejection, so forty-nine good uploads were discarded to report the fiftieth.
        const batch = await runBatch(files, (file) => uploadAsset(file));
        if (batch.ok.length === 0) {
          const named = batch.failedIndexes.map((i, j) => `${files[i].name} (${batch.failureReasons[j]})`);
          throw new Error(`nothing uploaded: ${named.join(', ')}`);
        }
        await api.createDataset({ source: 'upload', name: name.trim(), modality, mediaUrls: batch.ok });
        if (batch.failedIndexes.length > 0) {
          const named = batch.failedIndexes.map((i, j) => `${files[i].name} (${batch.failureReasons[j]})`);
          setErr(`${batch.failedIndexes.length} of ${files.length} did not upload and are not in the set: ${named.join(', ')}`);
        }
      } else {
        const actumIds = Array.from(pickedActa);
        if (actumIds.length === 0) throw new Error('pick at least one generation');
        await api.createDataset({ source: 'generation', name: name.trim(), modality, actumIds });
      }
      await refetch();
      setOpen(false);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  }

  // Generation-seed picker: the caller's own traces that resolved to a completed Actum
  // (Vestigium.actumId), scoped to the chosen modality's genus.
  const eligibleActa = (vestigia ?? []).filter((v) => v.actumId && v.genus === modality);
  // Narrowed outside the JSX below: `modality` doesn't narrow through the picker's onChange
  // closure, and this branch only ever renders when it is actually 'video' or 'audio'.
  const mediaKind: 'video' | 'audio' = modality === 'video' ? 'video' : 'audio';

  return (
    <AppShell title="Datasets">
      <div className="page"><div className="pw wide">
        <div className="pagehead">
          <div>
            <h1>Datasets</h1>
            <div className="sub">Your raw material — the core every model is trained from. Reusable, versioned, captioned many ways.</div>
          </div>
          <div className="right"><button className="btn" onClick={openModal}><Ic name="plus" /> New dataset</button></div>
        </div>

        {scope && <ScopeBanner project={scope} noun="datasets" />}

        <div className="dsgrid">
          {!signedIn && (
            <div className="empty">
              <div className="t">Your datasets live under an account</div>
              <div className="s">
                <Link to={doorPath('/datasets')}>Sign in</Link> to see the sets you have built. The
                published catalogue below is open to anyone.
              </div>
            </div>
          )}
          {list.map((d) => {
            const readiness = readinessOf(d);
            const r = READINESS[readiness];
            const media = liveRecords(d.media);
            const hasMedia = media.length > 0;
            const tiles = hasMedia ? media.slice(0, 4).map((m) => m.url) : TILE_FALLBACK;
            return (
              <Link key={d.id} className="dscard" to={`/datasets/${d.id}`}>
                <div className="ds-mosaic">
                  {tiles.map((t, i) => (
                    <span key={i} style={hasMedia ? { backgroundImage: `url(${t})`, backgroundSize: 'cover' } : { background: t }} />
                  ))}
                </div>
                <div className="ds-body">
                  <div className="ds-title">
                    <b>{d.name}</b>
                    <span className="ds-badge" style={{ color: MODALITY_TOKEN[d.modality] }}><span className="dot" style={{ background: MODALITY_TOKEN[d.modality] }} /> {d.modality}</span>
                    <span className={`hemi2 ${custodyGlyph(d.custody)} ds-cust`} title={CUSTODY_LABEL[d.custody]} />
                  </div>
                  <div className="ds-stats mono">{datasetStatsLine(d, media.length)}</div>
                  <div className="ds-meta mono">updated {relativeTime(d.mutatum)} · <span className={`hemi2 ${custodyGlyph(d.custody)}`} /> {CUSTODY_LABEL[d.custody]}</div>
                  <div className="ds-ready">
                    <span className="ds-state"><span className={`rdot ${r.dot}`} /> {r.label}</span>
                    <span className="ds-action">{r.action}</span>
                  </div>
                  <div className="ds-file"><HoldingToggle kind="dataset" assetId={d.id} projectId={target} /></div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* ── The public catalog ───────────────────────────────────────────────
            Datasets NOEMA (or another member) has published — no set-up needed to try one.
            Each card goes straight into a Muse session, not the detail page: the fastest path
            onto the fun part, with nothing here that isn't yours to click. */}
        <div className="pagehead" style={{ marginTop: 'var(--s6)' }}>
          <div>
            <h2>Browse the catalogue</h2>
            {/* One sentence that says what the catalogue is and why a visitor with no set of
                their own would open it (DESIGN.md P-1a) — not a question floating above it. */}
            <div className="sub">Published sets anyone can muse on — no set of your own needed.</div>
          </div>
          <button className="btn ghost" onClick={() => setCatOpen((v) => !v)} aria-expanded={catOpen}>
            <Ic name={catOpen ? 'eye-off' : 'search'} /> {catOpen ? 'Hide catalogue' : 'Browse catalogue'}
          </button>
        </div>

        {catOpen && (
          <>
            {catErr && <div className="warn">Couldn’t load the catalogue — {catErr}</div>}
            {!catalog && !catErr && <div className="empty"><div className="t">Loading the catalogue…</div></div>}
            {/* An empty catalogue offers the one action that fills it (DESIGN.md D-60). A set is
                published from its own page, so the action is to make one. A visitor with no
                account to hold it already has the one sign-in door on this screen, the account
                box above (P-1d); here the empty state only says what will appear. */}
            {catalog && catalog.length === 0 && (
              <div className="empty">
                <div className="t">Nothing published yet</div>
                {signedIn
                  ? <button className="btn ghost" onClick={openModal}><Ic name="plus" /> Make a dataset to publish</button>
                  : <div className="s">Sets members publish from their own page appear here.</div>}
              </div>
            )}

            {catalog && catalog.length > 0 && (
              <div className="dsgrid">
                {catalog.map((d) => {
                  const media = liveRecords(d.media);
                  const hasMedia = media.length > 0;
                  const tiles = hasMedia ? media.slice(0, 4).map((m) => m.url) : TILE_FALLBACK;
                  return (
                    <Link key={d.id} className="dscard" to={`/datasets/${d.id}/muse`}>
                      <div className="ds-mosaic">
                        {tiles.map((t, i) => (
                          <span key={i} style={hasMedia ? { backgroundImage: `url(${t})`, backgroundSize: 'cover' } : { background: t }} />
                        ))}
                      </div>
                      <div className="ds-body">
                        <div className="ds-title">
                          <b>{d.name}</b>
                          <span className="ds-badge" style={{ color: MODALITY_TOKEN[d.modality] }}><span className="dot" style={{ background: MODALITY_TOKEN[d.modality] }} /> {d.modality}</span>
                        </div>
                        <div className="ds-stats mono">{datasetStatsLine({ ...d, captionsets: [], versions: [] }, media.length)}</div>
                        <div className="ds-ready">
                          <span className="ds-action">muse on this →</span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}

        {open && (
          <div className="modal-scrim" onClick={closeModal}>
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: 'var(--panel)', border: '1px solid var(--hair)', borderRadius: 14,
                padding: 20, width: 'min(520px, 100%)', maxHeight: '86vh', overflowY: 'auto',
              }}
            >

              <input
                className="train-data" style={{ resize: 'none', marginBottom: 10 }}
                placeholder="dataset name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy}
              />

              <div className="seg custody-seg" style={{ marginBottom: 10 }}>
                {MODALITIES.map((m) => (
                  <button key={m} className={modality === m ? 'on' : ''} disabled={busy} onClick={() => setModality(m)}>{m}</button>
                ))}
              </div>

              <div className="seg custody-seg" style={{ marginBottom: 14 }}>
                <button className={source === 'upload' ? 'on' : ''} disabled={busy} onClick={() => setSource('upload')}>Drop media</button>
                <button className={source === 'generation' ? 'on' : ''} disabled={busy} onClick={() => setSource('generation')}>From a generation</button>
              </div>

              {source === 'upload' && modality === '3d' ? (
                <div className="sub mono">{THREE_D_UPLOAD_NOTE}</div>
              ) : source === 'upload' && modality === 'image' ? (
                <div
                  className={dragOver ? 'drag-over' : undefined}
                  style={{ borderRadius: 8, outline: dragOver ? '2px dashed var(--accent)' : undefined, outlineOffset: 4 }}
                  onDragOver={(e) => { if (busy) return; e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (!busy) addImageFiles(imagesFromDrop(e.nativeEvent));
                  }}
                >
                  <input
                    type="file" multiple accept={UPLOADABLE_IMAGE_ACCEPT} disabled={busy}
                    onChange={(e) => { addImageFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
                  />
                  <button type="button" className="btn ghost sm" disabled={busy} style={{ marginLeft: 8 }}
                    onClick={() => folderInput.current?.click()}>
                    choose a folder
                  </button>
                  <input
                    ref={folderInput} type="file" multiple disabled={busy} hidden
                    aria-label="a folder of images to add"
                    // @ts-expect-error — `webkitdirectory` has no type in React's DOM typings but every
                    // evergreen browser honors it; it flattens subfolders into one FileList.
                    webkitdirectory=""
                    onChange={(e) => { addImageFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
                  />
                  <div className="sub mono" style={{ marginTop: 8, opacity: 0.7 }}>or drag images here, or paste one</div>
                  {files.length > 0 && <div className="sub mono" style={{ marginTop: 8 }}>{files.length} file{files.length === 1 ? '' : 's'} selected</div>}
                </div>
              ) : source === 'upload' ? (
                <div>
                  <input
                    type="file" multiple accept={mediaKind === 'video' ? UPLOADABLE_VIDEO_ACCEPT : UPLOADABLE_AUDIO_ACCEPT} disabled={busy}
                    onChange={(e) => { addMediaFiles(mediaKind, Array.from(e.target.files ?? [])); e.target.value = ''; }}
                  />
                  {files.length > 0 && <div className="sub mono" style={{ marginTop: 8 }}>{files.length} file{files.length === 1 ? '' : 's'} selected</div>}
                </div>
              ) : (
                <div>
                  {vestigia === null ? (
                    <div className="sub mono">Loading your generations…</div>
                  ) : eligibleActa.length === 0 ? (
                    <div className="sub mono">no completed {modality} generations to seed from yet.</div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                      {eligibleActa.map((v) => (
                        <button
                          key={v.id} disabled={busy}
                          onClick={() => toggleActum(v.actumId as string)}
                          title={v.promptum}
                          style={{
                            aspectRatio: '1', borderRadius: 8, border: pickedActa.has(v.actumId as string) ? '2px solid var(--accent)' : '1px solid var(--hair)',
                            background: v.imagoUrl ? `url(${v.imagoUrl}) center/cover` : 'var(--bg)', padding: 0, cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  )}
                  {pickedActa.size > 0 && <div className="sub mono" style={{ marginTop: 8 }}>{pickedActa.size} selected</div>}
                </div>
              )}

              {err && <div className="sub" style={{ color: 'var(--danger, #d66f6f)', marginTop: 10 }}>{err}</div>}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                <button className="btn ghost" disabled={busy} onClick={closeModal}>Cancel</button>
                <button className="btn accent" disabled={busy} onClick={submitCreate}>{busy ? 'creating…' : 'create'}</button>
              </div>
            </div>
          </div>
        )}
      </div></div>
    </AppShell>
  );
}
