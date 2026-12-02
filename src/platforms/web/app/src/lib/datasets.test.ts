import { describe, expect, it } from 'vitest';
import { nonImageGrowthNote } from './datasets';

// noema-add-images-ignores-dataset-modality — AddImages (components/AddImages.tsx) ingests
// images only, so Dataset.tsx offers it only to an image dataset and shows this note to every
// other one instead. Pure, so the wording is checked without a render.
describe('nonImageGrowthNote — what a non-image dataset is told instead of the image-only append', () => {
  it('names the dataset\'s own modality', () => {
    expect(nonImageGrowthNote('video')).toContain('video');
    expect(nonImageGrowthNote('audio')).toContain('audio');
    expect(nonImageGrowthNote('3d')).toContain('3D');
  });

  it('says growth is a generation append, not wired into this screen', () => {
    expect(nonImageGrowthNote('video')).toMatch(/generation append/);
  });
});
