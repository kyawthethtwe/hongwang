/** The seed's sample photos in seed-photos/ (from Unsplash, see CREDITS.md). */
export type SeedPhotoKind = 'bedroom' | 'living' | 'kitchen' | 'bathroom' | 'view';
export type SeedPhotoView = 'city' | 'river' | 'pool' | 'garden';

export interface SeedPhoto {
  file: string;
  kind: SeedPhotoKind;
  view?: SeedPhotoView;
  caption: string;
  width: number;
  height: number;
  source: string;
}

export const SEED_PHOTOS: SeedPhoto[] = [
  { file: 'bedroom-1.jpg', kind: 'bedroom', caption: 'Bedroom', width: 1600, height: 1067, source: 'https://unsplash.com/photos/two-green-and-white-pillows-on-empty-bed-w1RE0lBbREo' },
  { file: 'bedroom-2.jpg', kind: 'bedroom', caption: 'Bedroom', width: 1600, height: 1067, source: 'https://unsplash.com/photos/bed-with-comforter-set-beside-table-lamps-on-nightstands-Sh22mtTd2GA' },
  { file: 'bedroom-3.jpg', kind: 'bedroom', caption: 'Bedroom with a desk', width: 1600, height: 900, source: 'https://unsplash.com/photos/a-bedroom-with-a-bed-desk-and-chair-Nwedoq8v9G8' },
  { file: 'bedroom-4.jpg', kind: 'bedroom', caption: 'Bedroom', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-bed-sitting-in-a-bedroom-next-to-a-window-7wEy-0AHgeQ' },
  { file: 'bedroom-5.jpg', kind: 'bedroom', caption: 'Bedroom opening onto the garden', width: 1600, height: 1065, source: 'https://unsplash.com/photos/white-bed-linen-with-pillows-G-4ZEoftr-0' },
  { file: 'bedroom-6.jpg', kind: 'bedroom', caption: 'Bedroom with twin beds', width: 1600, height: 1054, source: 'https://unsplash.com/photos/white-wooden-framed-bed-with-orange-and-white-pillows-nrsrA442aFI' },
  { file: 'living-1.jpg', kind: 'living', caption: 'Living area and desk', width: 1600, height: 1067, source: 'https://unsplash.com/photos/home-office-living-room-workspace-xtDpXi_a-YQ' },
  { file: 'living-2.jpg', kind: 'living', caption: 'Desk by the window', width: 1600, height: 900, source: 'https://unsplash.com/photos/a-room-with-a-desk-chair-bookshelf-and-a-window-1gNFCiZ1ZJk' },
  { file: 'living-3.jpg', kind: 'living', caption: 'Living room and balcony', width: 1600, height: 1067, source: 'https://unsplash.com/photos/white-and-brown-living-room-set-QGxBeUDkeWk' },
  { file: 'living-4.jpg', kind: 'living', caption: 'Living room', width: 1600, height: 900, source: 'https://unsplash.com/photos/brown-wooden-round-table-near-white-sofa-SrioT6tdWII' },
  { file: 'living-5.jpg', kind: 'living', caption: 'Sunny living room', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-living-room-with-a-large-window-AgK_XAqSbfk' },
  { file: 'living-6.jpg', kind: 'living', caption: 'Living room', width: 1600, height: 1158, source: 'https://unsplash.com/photos/a-living-room-with-a-couch-and-a-table-7Kk8ONcAXqk' },
  { file: 'kitchen-1.jpg', kind: 'kitchen', caption: 'Kitchen and dining table', width: 1600, height: 1280, source: 'https://unsplash.com/photos/a-kitchen-with-a-table-and-chairs-next-to-a-window-E7yGIdzNE3k' },
  { file: 'kitchen-2.jpg', kind: 'kitchen', caption: 'Kitchen', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-kitchen-with-a-wooden-counter-top-and-white-cabinets-1iTJJr5-Nek' },
  { file: 'kitchen-3.jpg', kind: 'kitchen', caption: 'Kitchen', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-kitchen-with-a-stove-top-oven-next-to-a-window-SJKW56vPqhU' },
  { file: 'kitchen-4.jpg', kind: 'kitchen', caption: 'Kitchen', width: 1600, height: 1069, source: 'https://unsplash.com/photos/white-wooden-kitchen-cabinet-with-stainless-steel-sink-bYsaOFe27T8' },
  { file: 'kitchen-5.jpg', kind: 'kitchen', caption: 'Kitchen with a breakfast bar', width: 1600, height: 1200, source: 'https://unsplash.com/photos/a-modern-kitchen-with-a-small-breakfast-bar-mSw-nC3pQ7k' },
  { file: 'kitchen-6.jpg', kind: 'kitchen', caption: 'Kitchenette', width: 1600, height: 1067, source: 'https://unsplash.com/photos/white-top-mount-refrigerator-beside-white-microwave-oven-zLSOhQZ4oi8' },
  { file: 'bathroom-1.jpg', kind: 'bathroom', caption: 'Bathroom with a rain shower', width: 1600, height: 1067, source: 'https://unsplash.com/photos/modern-bathroom-with-shower-and-vanity-g51F6-WYzyU' },
  { file: 'bathroom-2.jpg', kind: 'bathroom', caption: 'Bathroom', width: 1600, height: 1068, source: 'https://unsplash.com/photos/white-ceramic-sink-with-mirror-1AF5hP6F4tI' },
  { file: 'bathroom-3.jpg', kind: 'bathroom', caption: 'Bathroom', width: 1600, height: 1053, source: 'https://unsplash.com/photos/a-bathroom-with-a-glass-shower-yH1k2Qp86Tk' },
  { file: 'bathroom-4.jpg', kind: 'bathroom', caption: 'Bathroom', width: 1600, height: 1200, source: 'https://unsplash.com/photos/a-bathroom-with-a-shower-toilet-sink-and-mirror--5m_rM6fs_Q' },
  { file: 'bathroom-5.jpg', kind: 'bathroom', caption: 'Bathroom', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-bathroom-with-a-toilet-sink-shower-and-mirror-8WG4EXvdM4M' },
  { file: 'bathroom-6.jpg', kind: 'bathroom', caption: 'Bathroom', width: 1600, height: 1067, source: 'https://unsplash.com/photos/a-bathroom-with-a-sink-and-a-mirror-LXgo3g0nEYU' },
  { file: 'view-1.jpg', kind: 'view', view: 'city', caption: 'View from the window', width: 1600, height: 1203, source: 'https://unsplash.com/photos/a-view-of-a-city-from-a-high-rise-building-krpVi1GenIA' },
  { file: 'view-2.jpg', kind: 'view', view: 'river', caption: 'River view', width: 1600, height: 1067, source: 'https://unsplash.com/photos/bangkok-cityscape-next-to-a-large-river-912GP9wbSfc' },
  { file: 'view-3.jpg', kind: 'view', view: 'pool', caption: 'Building pool', width: 1600, height: 1067, source: 'https://unsplash.com/photos/green-trees-near-swimming-pool-during-daytime-nI4aC1kaTRc' },
  { file: 'view-4.jpg', kind: 'view', view: 'pool', caption: 'Pool and garden', width: 1600, height: 1200, source: 'https://unsplash.com/photos/a-swimming-pool-surrounded-by-palm-trees-in-front-of-a-multi-story-building-QnJNgeV5Bpg' },
  { file: 'view-5.jpg', kind: 'view', view: 'city', caption: 'View over the park', width: 1600, height: 1061, source: 'https://unsplash.com/photos/high-rise-buildings-near-green-trees-during-daytime-wGB96b2nb0c' },
  { file: 'view-6.jpg', kind: 'view', view: 'garden', caption: 'Garden', width: 1600, height: 1068, source: 'https://unsplash.com/photos/wooden-house-with-flowers-and-bamboo-plants-3e9Lj39MzeQ' },
];

export interface PhotoListing {
  key: string;
  roomType?: 'entire_place' | 'private_room' | 'shared_room';
  propertyType?: string;
  amenities: readonly string[];
}

const byKind = (kind: SeedPhotoKind, view?: SeedPhotoView) =>
  SEED_PHOTOS.filter((p) => p.kind === kind && (!view || p.view === view));

/** Garden for houses, river by the water, pool if it has one, else city. */
function viewFor(l: PhotoListing): SeedPhotoView {
  if (l.propertyType === 'house') return 'garden';
  if (/river|canal/.test(l.key)) return 'river';
  return l.amenities.includes('pool') ? 'pool' : 'city';
}

/** Each demo room's own cover, picked to match its title. */
export const COVERS: Record<string, string> = {
  studio: 'living-3.jpg',
  balcony: 'bedroom-4.jpg',
  loft: 'living-1.jpg',
  teak: 'bedroom-5.jpg',
  coliving: 'bedroom-3.jpg',
  corner: 'living-6.jpg',
  canal: 'bedroom-1.jpg',
  riverside: 'bedroom-2.jpg',
  thonglo: 'living-5.jpg',
  asok: 'living-2.jpg',
  silom: 'bedroom-6.jpg',
  sathorn: 'living-4.jpg',
  oldtown: 'view-6.jpg',
  chatuchak: 'view-5.jpg',
  ekkamai: 'kitchen-5.jpg',
  river: 'view-2.jpg',
  rooftop: 'view-1.jpg',
  huaikhwang: 'kitchen-2.jpg',
};

/** Five photos, one of each kind: the cover first, the others rotating by `index`. */
export function photosForListing(l: PhotoListing, index: number): SeedPhoto[] {
  const isPrivate = l.roomType === 'private_room';
  const cover = SEED_PHOTOS.find((p) => p.file === COVERS[l.key]);
  const pick = (photos: SeedPhoto[], offset = 0) => photos[(index + offset) % photos.length]!;
  const photos: Record<SeedPhotoKind, SeedPhoto> = {
    bedroom: pick(byKind('bedroom')),
    living: pick(byKind('living'), 2),
    kitchen: pick(byKind('kitchen'), 4),
    bathroom: pick(byKind('bathroom'), 1),
    view: pick(byKind('view', viewFor(l))),
    ...(cover && { [cover.kind]: cover }),
  };
  const order: SeedPhotoKind[] = isPrivate
    ? ['bedroom', 'view', 'bathroom', 'living', 'kitchen']
    : ['living', 'bedroom', 'kitchen', 'bathroom', 'view'];
  const first = cover?.kind ?? order[0]!;
  return [first, ...order.filter((k) => k !== first)].map((k) => photos[k]);
}
