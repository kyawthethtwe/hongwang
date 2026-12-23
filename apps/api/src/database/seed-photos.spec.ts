import { existsSync } from 'node:fs';
import path from 'node:path';
import { COVERS, photosForListing, SEED_PHOTOS } from './seed-photos';

describe('seed photos', () => {
  it('every manifest entry has its file', () => {
    for (const p of SEED_PHOTOS) expect(existsSync(path.join(__dirname, 'seed-photos', p.file))).toBe(true);
  });

  it('gives five different photos, cover first, with a view that suits the listing', () => {
    const condo = photosForListing({ key: 'studio', amenities: ['pool'] }, 0);
    expect(condo.map((p) => p.kind)).toEqual(['living', 'bedroom', 'kitchen', 'bathroom', 'view']);
    expect(condo[4]!.view).toBe('pool');
    expect(new Set(condo.map((p) => p.file)).size).toBe(5);

    const room = photosForListing({ key: 'teak', roomType: 'private_room', propertyType: 'house', amenities: [] }, 3);
    expect(room[0]!.kind).toBe('bedroom');
    expect(room[1]!.view).toBe('garden');
    expect(photosForListing({ key: 'riverside', amenities: ['pool'] }, 1)[4]!.view).toBe('river');
    expect(photosForListing({ key: 'asok', amenities: [] }, 1)[4]!.view).toBe('city');
  });

  it('gives every demo room its own cover', () => {
    const files = Object.values(COVERS);
    expect(new Set(files).size).toBe(files.length);
    for (const key of Object.keys(COVERS)) {
      const photos = photosForListing({ key, amenities: [] }, 2).map((p) => p.file);
      expect(photos[0]).toBe(COVERS[key]);
      expect(new Set(photos).size).toBe(5);
    }
  });

  it('neighbouring listings without a chosen cover get different ones', () => {
    const covers = [0, 1, 2, 3].map((i) => photosForListing({ key: `l${i}`, amenities: [] }, i)[0]!.file);
    expect(new Set(covers).size).toBe(4);
  });
});
