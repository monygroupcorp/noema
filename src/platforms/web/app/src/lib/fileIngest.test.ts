import { describe, expect, it } from 'vitest';
import {
  imagesFrom, imagesFromClipboard, imagesFromDrop, isImageFile, mergeFiles, partitionUploadable, rejectedFilesNote,
  UPLOADABLE_IMAGE_ACCEPT,
  isUploadableVideoFile, isUploadableAudioFile, partitionUploadableMedia, mediaRejectionNote,
  UPLOADABLE_VIDEO_ACCEPT, UPLOADABLE_AUDIO_ACCEPT, VIDEO_MAX_BYTES, AUDIO_MAX_BYTES,
} from './fileIngest';

const file = (name: string, type: string, lastModified = 1) =>
  new File(['x'], name, { type, lastModified });

// A File whose reported `.size` is forced rather than allocated — a 200MB+1 buffer would make
// the oversize test itself slow and memory-heavy for no reason.
const sizedFile = (name: string, type: string, size: number) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('isImageFile — one filter for drop, paste and a folder walk (dataset-ingest-is-starved)', () => {
  it('passes a typed image file', () => {
    expect(isImageFile(file('a.png', 'image/png'))).toBe(true);
  });

  it('rejects a typed non-image file', () => {
    expect(isImageFile(file('notes.txt', 'text/plain'))).toBe(false);
  });

  it('falls back to the extension when the browser sniffed no type at all', () => {
    expect(isImageFile(file('scan.jpg', ''))).toBe(true);
    expect(isImageFile(file('readme.md', ''))).toBe(false);
  });

  it('never reclassifies a file by name when a non-image type IS set', () => {
    // A `.png` that is actually served as an octet-stream stays whatever it is typed as — the
    // extension fallback exists only for the untyped case (a dropped directory entry, a sniff
    // miss), never to override a type the platform already reported.
    expect(isImageFile(file('fake.png', 'application/octet-stream'))).toBe(false);
  });
});

describe('imagesFrom — a folder\'s non-images are left out, not errored', () => {
  it('keeps only the images, in order, from a mixed list', () => {
    const list = [file('a.png', 'image/png'), file('notes.txt', 'text/plain'), file('b.jpg', 'image/jpeg')];
    expect(imagesFrom(list).map((f) => f.name)).toEqual(['a.png', 'b.jpg']);
  });

  it('is empty for a folder with no images, not a thrown error', () => {
    expect(imagesFrom([file('readme.md', ''), file('notes.txt', 'text/plain')])).toEqual([]);
  });
});

describe('imagesFromClipboard — a pasted screenshot, not a pasted word', () => {
  it('pulls the file item out and leaves a plain text paste alone', () => {
    const img = file('shot.png', 'image/png');
    const e = {
      clipboardData: {
        items: [
          { kind: 'string', getAsFile: () => null },
          { kind: 'file', getAsFile: () => img },
        ],
      },
    } as unknown as ClipboardEvent;
    expect(imagesFromClipboard(e).map((f) => f.name)).toEqual(['shot.png']);
  });

  it('is empty when the clipboard carries no file item at all', () => {
    const e = { clipboardData: { items: [{ kind: 'string', getAsFile: () => null }] } } as unknown as ClipboardEvent;
    expect(imagesFromClipboard(e)).toEqual([]);
  });

  it('is empty, not a throw, when the event carries no clipboardData', () => {
    expect(imagesFromClipboard({} as ClipboardEvent)).toEqual([]);
  });
});

describe('imagesFromDrop — a dropped folder is skipped quietly, not walked', () => {
  it('keeps the dropped images', () => {
    const e = { dataTransfer: { files: [file('a.png', 'image/png'), file('b.jpg', 'image/jpeg')] } } as unknown as DragEvent;
    expect(imagesFromDrop(e).map((f) => f.name)).toEqual(['a.png', 'b.jpg']);
  });

  it('drops a directory entry\'s zero-size, typeless File like any other non-image', () => {
    const dir = file('photos', '', 1);
    const e = { dataTransfer: { files: [dir, file('a.png', 'image/png')] } } as unknown as DragEvent;
    expect(imagesFromDrop(e).map((f) => f.name)).toEqual(['a.png']);
  });
});

describe('mergeFiles — the same image offered twice does not land twice', () => {
  it('appends new files after the ones already held', () => {
    const held = [file('a.png', 'image/png')];
    const next = mergeFiles(held, [file('b.png', 'image/png')]);
    expect(next.map((f) => f.name)).toEqual(['a.png', 'b.png']);
  });

  it('drops an incoming file identical to one already held', () => {
    const a = file('a.png', 'image/png', 100);
    const heldAgain = new File(['x'], 'a.png', { type: 'image/png', lastModified: 100 });
    expect(mergeFiles([a], [heldAgain]).map((f) => f.name)).toEqual(['a.png']);
  });

  it('keeps two files that share a name but not a size or mtime', () => {
    const a = new File(['x'], 'a.png', { type: 'image/png', lastModified: 100 });
    const b = new File(['xy'], 'a.png', { type: 'image/png', lastModified: 200 });
    expect(mergeFiles([a], [b])).toHaveLength(2);
  });

  it('does nothing, successfully, for an empty incoming list', () => {
    const held = [file('a.png', 'image/png')];
    expect(mergeFiles(held, [])).toEqual(held);
  });
});

describe('UPLOADABLE_IMAGE_ACCEPT — the dialog offers exactly what the gate lets through (upload-accept-lies-about-what-it-takes)', () => {
  it('every type the accept attribute names passes partitionUploadable', () => {
    const offered = UPLOADABLE_IMAGE_ACCEPT.split(',').map((t) => file(`x.${t.split('/')[1]}`, t));
    expect(partitionUploadable(offered).rejected).toEqual([]);
  });

  it('names no wildcard, and no image type storage would 400 on', () => {
    expect(UPLOADABLE_IMAGE_ACCEPT).not.toContain('*');
    for (const t of ['image/gif', 'image/avif', 'image/bmp', 'image/svg+xml']) {
      expect(UPLOADABLE_IMAGE_ACCEPT.split(',')).not.toContain(t);
    }
  });
});

describe('rejectedFilesNote — a rejected file names itself and the reason', () => {
  it('says nothing when nothing was rejected', () => {
    expect(rejectedFilesNote([])).toBeNull();
  });

  it('names each rejected file and what would have been accepted', () => {
    const note = rejectedFilesNote([file('loop.gif', 'image/gif'), file('hdr.avif', 'image/avif')]);
    expect(note).toContain('2 files');
    expect(note).toContain('loop.gif');
    expect(note).toContain('hdr.avif');
    expect(note).toContain('PNG, JPEG, WebP or HEIC');
  });
});

describe('isUploadableVideoFile / isUploadableAudioFile — exactly what storageRouter signs (non-image-datasets-cannot-be-uploaded)', () => {
  it('accepts video/mp4 and audio/mpeg by MIME type', () => {
    expect(isUploadableVideoFile(file('clip.mp4', 'video/mp4'))).toBe(true);
    expect(isUploadableAudioFile(file('track.mp3', 'audio/mpeg'))).toBe(true);
  });

  it('rejects another video or audio type storage never signs', () => {
    expect(isUploadableVideoFile(file('clip.webm', 'video/webm'))).toBe(false);
    expect(isUploadableAudioFile(file('track.wav', 'audio/wav'))).toBe(false);
  });

  it('falls back to the extension when the browser sniffed no type', () => {
    expect(isUploadableVideoFile(file('clip.mp4', ''))).toBe(true);
    expect(isUploadableAudioFile(file('track.mp3', ''))).toBe(true);
  });

  it('the accept strings name no wildcard and exactly the one signed type each', () => {
    expect(UPLOADABLE_VIDEO_ACCEPT).toBe('video/mp4');
    expect(UPLOADABLE_AUDIO_ACCEPT).toBe('audio/mpeg');
  });
});

describe('partitionUploadableMedia / mediaRejectionNote — wrong type and over-cap are each their own reason', () => {
  it('keeps a correctly-typed file under the cap', () => {
    const f = sizedFile('clip.mp4', 'video/mp4', 1024);
    const { ok, rejected } = partitionUploadableMedia([f], isUploadableVideoFile, VIDEO_MAX_BYTES);
    expect(ok).toEqual([f]);
    expect(rejected).toEqual([]);
  });

  it('rejects the wrong type with "wrong type", not a size complaint', () => {
    const f = file('song.wav', 'audio/wav');
    const { ok, rejected } = partitionUploadableMedia([f], isUploadableAudioFile, AUDIO_MAX_BYTES);
    expect(ok).toEqual([]);
    expect(rejected).toEqual([{ file: f, reason: 'wrong type' }]);
  });

  it('rejects a correctly-typed file over the cap, named with the cap, not "wrong type"', () => {
    const f = sizedFile('huge.mp4', 'video/mp4', VIDEO_MAX_BYTES + 1);
    const { ok, rejected } = partitionUploadableMedia([f], isUploadableVideoFile, VIDEO_MAX_BYTES);
    expect(ok).toEqual([]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toContain('MB cap');
  });

  it('mediaRejectionNote names each rejected file with its own reason', () => {
    const wrongType = file('song.wav', 'audio/wav');
    const tooBig = sizedFile('huge.mp3', 'audio/mpeg', AUDIO_MAX_BYTES + 1);
    const { rejected } = partitionUploadableMedia([wrongType, tooBig], isUploadableAudioFile, AUDIO_MAX_BYTES);
    const note = mediaRejectionNote(rejected);
    expect(note).toContain('2 files');
    expect(note).toContain('song.wav (wrong type)');
    expect(note).toContain('huge.mp3');
    expect(note).toContain('MB cap');
  });

  it('says nothing when nothing was rejected', () => {
    expect(mediaRejectionNote([])).toBeNull();
  });
});
