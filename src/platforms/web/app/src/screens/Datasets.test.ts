import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EMPTY_DATASET_LINE, datasetStatsLine } from '../lib/datasets';

const SOURCE = readFileSync(fileURLToPath(new URL('./Datasets.tsx', import.meta.url)), 'utf8');
const DETAIL = readFileSync(fileURLToPath(new URL('./Dataset.tsx', import.meta.url)), 'utf8');

const set = (over: { modality?: string; captionsets?: unknown[]; versions?: { v: string }[] } = {}) =>
  ({ modality: 'image', captionsets: [], versions: [], ...over });

describe('datasetStatsLine — the facts line under a dataset name', () => {
  it('prints no zero: a set with nothing in it reads as new (DESIGN.md D-58)', () => {
    expect(datasetStatsLine(set(), 0)).toBe(EMPTY_DATASET_LINE);
    expect(datasetStatsLine(set(), 0)).not.toMatch(/\b0\b/);
  });
  it('joins only the counts that are non-zero, then the version', () => {
    expect(datasetStatsLine(set({ versions: [{ v: 'v1' }, { v: 'v2' }] }), 9)).toBe('9 images · v2');
    expect(datasetStatsLine(set({ captionsets: [1, 2] }), 1)).toBe('1 image · 2 captionsets');
    expect(datasetStatsLine(set({ modality: 'video', captionsets: [1] }), 1)).toBe('1 clip · 1 captionset');
  });
  it('carries a trailing fact that is not a count, with or without counts before it', () => {
    expect(datasetStatsLine(set(), 0, 'updated 2d ago')).toBe(`${EMPTY_DATASET_LINE} · updated 2d ago`);
    expect(datasetStatsLine(set({ versions: [{ v: 'v3' }] }), 12, 'updated now')).toBe('12 images · v3 · updated now');
  });
});

describe('the datasets library for a signed-out visitor (REFERENCES.md REF-20)', () => {
  it('opens the public catalogue it promises, and both screens read the shared facts line', () => {
    expect(SOURCE).toContain('useState(!signedIn)');
    expect(SOURCE).toContain('datasetStatsLine(d, media.length)');
    expect(DETAIL).toContain('datasetStatsLine(d, live.length');
  });
  it('introduces the catalogue in one sentence, with no detached question above it (DESIGN.md P-1a)', () => {
    expect(SOURCE).not.toContain('No set of your own yet?');
    expect(SOURCE).toContain('>Published sets anyone can muse on — no set of your own needed.<');
  });
});

describe('the create-dataset modal offers video and audio pickers that match what storage signs (non-image-datasets-cannot-be-uploaded)', () => {
  it('the video and audio pickers\' accept attribute is exactly what fileIngest says storage signs', () => {
    expect(SOURCE).toContain("accept={mediaKind === 'video' ? UPLOADABLE_VIDEO_ACCEPT : UPLOADABLE_AUDIO_ACCEPT}");
  });

  it('a rejected video/audio file is named with its reason via mediaRejectionNote', () => {
    expect(SOURCE).toContain('addMediaFiles');
    expect(SOURCE).toContain('mediaRejectionNote');
  });

  it('3d still says up front that it is generation-only — no dead-end picker offered', () => {
    expect(SOURCE).toContain("modality === '3d'");
    expect(SOURCE).toContain('THREE_D_UPLOAD_NOTE');
    expect(SOURCE).toContain('generation-only');
  });

  it('submitCreate refuses a held upload only for 3d — video and audio now reach the server', () => {
    expect(SOURCE).toContain("if (modality === '3d') throw new Error(THREE_D_UPLOAD_NOTE);");
  });
});
