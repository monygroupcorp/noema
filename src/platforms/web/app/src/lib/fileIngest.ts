/**
 * Turning a paste, a drop or a folder choice into the same `File[]` the existing file-dialog
 * input already produces — the one shape `AddImages` and the create-dataset modal already
 * upload through `runBatch`/`uploadAsset`. Nothing downstream of this file needs to know which
 * of the four gestures supplied the list.
 */

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|tiff?)$/i;

/**
 * A directory entry dragged onto the page, or a file Chrome failed to sniff, carries no MIME
 * type — that is the ONE case the extension fallback exists for. A file whose `type` IS set and
 * is not `image/*` (a PDF, a `.DS_Store`, a sibling `.txt` sitting in the same folder) is never
 * reclassified by its name.
 */
export function isImageFile(file: File): boolean {
  if (file.type) return file.type.startsWith('image/');
  return IMAGE_EXT_RE.test(file.name);
}

/** Every image in a FileList (or array) — a folder's non-images left out, not errored. */
export function imagesFrom(files: FileList | File[]): File[] {
  return Array.from(files).filter(isImageFile);
}

/** The content-types `storageRouter`'s `/uploads/sign` actually allows (ALLOWED_CONTENT_TYPES
 *  there) — kept here too because the picker needs to know it before it ever asks the server. */
const UPLOADABLE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const UPLOADABLE_IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

/**
 * An image file the server will actually accept — narrower than `isImageFile`, which only
 * tells a real photo apart from folder junk. A GIF or an AVIF passes `isImageFile` (it IS an
 * image) but fails this: storage signs only png/jpeg/webp, so an upload of one of these would
 * reach the server and 400 there instead of here, with nothing in the UI to say why.
 */
export function isUploadableImageFile(file: File): boolean {
  if (file.type) return UPLOADABLE_IMAGE_TYPES.has(file.type);
  return UPLOADABLE_IMAGE_EXT_RE.test(file.name);
}

const HEIC_TYPES = new Set(['image/heic', 'image/heif']);
const HEIC_EXT_RE = /\.(heic|heif)$/i;

/** A HEIC/HEIF photo — what an iPhone camera shoots by default. Storage never signs these
 *  (same reason a GIF or AVIF isn't in `UPLOADABLE_IMAGE_TYPES`), so `uploadAsset` converts one
 *  to a JPEG blob in the browser before it ever reaches the server; the picker just needs to
 *  stop treating it as a dead end the way it treats a GIF. */
export function isHeicFile(file: File): boolean {
  if (file.type) return HEIC_TYPES.has(file.type);
  return HEIC_EXT_RE.test(file.name);
}

/** Partitions an already-image-filtered list into what reaches storage — directly or, for a
 *  HEIC, via the browser-side conversion `uploadAsset` does — and what storage will never take. */
export function partitionUploadable(files: readonly File[]): { ok: File[]; rejected: File[] } {
  const ok: File[] = [];
  const rejected: File[] = [];
  for (const f of files) (isUploadableImageFile(f) || isHeicFile(f) ? ok : rejected).push(f);
  return { ok, rejected };
}

/** The `accept` attribute for every image picker: exactly what `partitionUploadable` lets
 *  through, so the OS file dialog never offers a file the next step would reject. */
export const UPLOADABLE_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/heic,image/heif';

/** The words a picker shows for what `partitionUploadable` rejected — each file named, with
 *  the reason — or null when nothing was rejected. */
export function rejectedFilesNote(rejected: readonly File[]): string | null {
  if (rejected.length === 0) return null;
  const n = rejected.length;
  return `${n} file${n === 1 ? '' : 's'} can’t upload here — only PNG, JPEG, WebP or HEIC: ${rejected.map((f) => f.name).join(', ')}`;
}

/** Storage also signs one video type (video/mp4) and one audio type (audio/mpeg) — storageRouter's
 *  ALLOWED_CONTENT_TYPES, each capped in bytes there (MAX_BYTES). Duplicated here for the same
 *  reason UPLOADABLE_IMAGE_TYPES is: the picker needs to know before it ever asks the server. */
const UPLOADABLE_VIDEO_TYPES = new Set(['video/mp4']);
const UPLOADABLE_VIDEO_EXT_RE = /\.mp4$/i;
export const VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const UPLOADABLE_VIDEO_ACCEPT = 'video/mp4';

export function isUploadableVideoFile(file: File): boolean {
  if (file.type) return UPLOADABLE_VIDEO_TYPES.has(file.type);
  return UPLOADABLE_VIDEO_EXT_RE.test(file.name);
}

const UPLOADABLE_AUDIO_TYPES = new Set(['audio/mpeg']);
const UPLOADABLE_AUDIO_EXT_RE = /\.mp3$/i;
export const AUDIO_MAX_BYTES = 50 * 1024 * 1024;
export const UPLOADABLE_AUDIO_ACCEPT = 'audio/mpeg';

export function isUploadableAudioFile(file: File): boolean {
  if (file.type) return UPLOADABLE_AUDIO_TYPES.has(file.type);
  return UPLOADABLE_AUDIO_EXT_RE.test(file.name);
}

/**
 * Partitions a file list for the video/audio picker: wrong type and over-cap are both
 * rejections, but a 400MB MP4 is not "not an MP4" — each file keeps its own reason, named by
 * `mediaRejectionNote` below.
 */
export function partitionUploadableMedia(
  files: readonly File[],
  isType: (file: File) => boolean,
  maxBytes: number,
): { ok: File[]; rejected: Array<{ file: File; reason: string }> } {
  const ok: File[] = [];
  const rejected: Array<{ file: File; reason: string }> = [];
  for (const f of files) {
    if (!isType(f)) { rejected.push({ file: f, reason: 'wrong type' }); continue; }
    if (f.size > maxBytes) { rejected.push({ file: f, reason: `over the ${Math.round(maxBytes / (1024 * 1024))}MB cap` }); continue; }
    ok.push(f);
  }
  return { ok, rejected };
}

/** The words the video/audio picker shows for what `partitionUploadableMedia` rejected — each
 *  file named, with ITS OWN reason — or null when nothing was rejected. */
export function mediaRejectionNote(rejected: ReadonlyArray<{ file: File; reason: string }>): string | null {
  if (rejected.length === 0) return null;
  const n = rejected.length;
  return `${n} file${n === 1 ? '' : 's'} can’t upload here: ${rejected.map((r) => `${r.file.name} (${r.reason})`).join(', ')}`;
}

/**
 * Image files pasted onto the page. A paste carries `kind: 'file'` items beside (or instead of)
 * any text — a screenshot tool or a copy from another app puts the image there, not on the
 * page's normal text clipboard. Non-file items are left alone so an ordinary text paste into a
 * nearby field is untouched.
 */
export function imagesFromClipboard(e: ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const files: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') continue;
    const f = item.getAsFile();
    if (f && isImageFile(f)) files.push(f);
  }
  return files;
}

/**
 * Image files dropped onto the page. A dropped FOLDER arrives as one zero-size, typeless entry
 * in `dataTransfer.files` and is filtered out here same as any other non-image — walking a
 * folder's contents is the explicit folder picker's job (`webkitdirectory`), not drop's.
 */
export function imagesFromDrop(e: DragEvent): File[] {
  return imagesFrom(e.dataTransfer?.files ?? []);
}

/**
 * Appends `incoming` onto `held`, dropping anything already present by name+size+lastModified.
 * Three independent gestures (dialog, drop, paste, folder) can each hand back the same file —
 * dragging the same image twice, or pasting what was already picked in the dialog — and a
 * pending list that doubles it is a batch that uploads, and then dedupes, it twice for nothing.
 */
export function mergeFiles(held: readonly File[], incoming: readonly File[]): File[] {
  const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
  const seen = new Set(held.map(key));
  const merged = held.slice();
  for (const f of incoming) {
    const k = key(f);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(f);
  }
  return merged;
}
