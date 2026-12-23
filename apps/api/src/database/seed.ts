/* eslint-disable no-console */
/**
 * Demo data from the design's people and rooms, with dates relative to today. Usage: pnpm db:seed
 * Every account signs in with SEED_PASSWORD; on a hosted site (pnpm db:seed:if-empty) the admin has SEED_ADMIN_PASSWORD.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import {
  addDays,
  DEMO_BANK_ACCOUNT,
  PAYMENT_HOLD_TTL_MS,
  payoutReleaseAt,
  quoteStay,
  REQUEST_TTL_MS,
  reviewCategoriesFor,
  todayInBangkok,
  type Amenity,
  type BookingStatus,
  type DisputeReason,
} from '@hongwang/shared';
import { maskContacts } from '@hongwang/shared/mask';
import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env';
import { encryptField } from '../common/crypto';
import { StorageService } from '../infra/storage/storage.service';
import { hashDocumentNumber, identityKeyPrefix } from '../modules/identity/identity-core';
import { photoPrefix } from '../modules/listings/photo-keys';
import { createDatabase, type Database } from './database.module';
import * as s from './schema';
import { cardPlaceholder, selfiePlaceholder } from './seed-id-placeholders';
import { photosForListing } from './seed-photos';
import { seedTarget } from './seed-target';

export const SEED_PASSWORD = 'hongwang-dev-2026';

type ListingSeed = {
  key: string;
  host: string;
  title: string;
  area: string;
  district: string;
  subdistrict: string;
  lat: number;
  lng: number;
  station: string;
  walk: number;
  price: number; // baht
  cleaning: number;
  instant: boolean;
  roomType?: 'entire_place' | 'private_room' | 'shared_room';
  propertyType?: 'condo' | 'apartment' | 'house' | 'townhouse' | 'shophouse';
  status?: 'published' | 'draft' | 'in_review';
  amenities: Amenity[];
  description: string;
  /** A resubmission: what the admin saw last time, and what they asked for. */
  resubmitted?: { previousDescription: string; note: string };
  /** Monthly stays (M5), in baht: rent, deposit months, shortest/longest stay, ฿ per kWh and per m³. */
  monthly?: { price: number; deposit: 0 | 1 | 2; min: number; max?: number; elec: number; water: number };
};

const LISTINGS: ListingSeed[] = [
  { key: 'studio', host: 'ploy', title: 'Sunny studio near BTS Ari', area: 'Ari', district: 'Phaya Thai', subdistrict: 'Samsen Nai', lat: 13.7801, lng: 100.5452, station: 'BTS Ari', walk: 4, price: 1200, cleaning: 300, instant: true, amenities: ['wifi', 'air_conditioning', 'workspace', 'pool', 'gym', 'keycard_access', 'kitchen'], description: 'A bright corner studio a short walk from BTS Ari and the cafés along Soi Ari 1. Fibre Wi-Fi and a real desk make it easy to work from here, and the building has a pool, a gym and 24-hour keycard access.' , monthly: { price: 14500, deposit: 1, min: 1, elec: 6, water: 18 } },
  { key: 'balcony', host: 'ploy', title: 'Quiet 1-bed with balcony', area: 'Ari', district: 'Phaya Thai', subdistrict: 'Samsen Nai', lat: 13.7836, lng: 100.5481, station: 'BTS Ari', walk: 7, price: 1480, cleaning: 350, instant: false, amenities: ['wifi', 'air_conditioning', 'balcony', 'washer', 'kitchen'], description: 'A calm one-bedroom on a leafy soi with a balcony big enough for morning coffee.' , monthly: { price: 18000, deposit: 2, min: 3, elec: 7, water: 20 } },
  { key: 'loft', host: 'krit', title: 'Loft above a coffee shop', area: 'Saphan Khwai', district: 'Phaya Thai', subdistrict: 'Phaya Thai', lat: 13.7931, lng: 100.5493, station: 'BTS Saphan Khwai', walk: 3, price: 990, cleaning: 200, instant: true, roomType: 'private_room', propertyType: 'shophouse', amenities: ['wifi', 'air_conditioning', 'workspace'], description: 'A converted shophouse loft upstairs from a neighbourhood roastery.' },
  { key: 'teak', host: 'somchai', title: 'Garden room in a teak house', area: 'Pradiphat', district: 'Phaya Thai', subdistrict: 'Phaya Thai', lat: 13.7889, lng: 100.5403, station: 'BTS Saphan Khwai', walk: 10, price: 1900, cleaning: 400, instant: false, roomType: 'private_room', propertyType: 'house', amenities: ['wifi', 'air_conditioning', 'parking', 'hot_water'], description: 'A private room opening onto the garden of an old teak family house.' , monthly: { price: 11000, deposit: 1, min: 2, elec: 5, water: 18 } },
  { key: 'coliving', host: 'krit', title: 'Co-living room with desk', area: 'Ari', district: 'Phaya Thai', subdistrict: 'Samsen Nai', lat: 13.7772, lng: 100.5437, station: 'BTS Ari', walk: 2, price: 750, cleaning: 150, instant: true, roomType: 'private_room', propertyType: 'apartment', amenities: ['wifi', 'air_conditioning', 'workspace', 'washer'], description: 'Your own room with a proper desk in a friendly co-living apartment.' , monthly: { price: 9500, deposit: 1, min: 1, max: 6, elec: 6, water: 18 } },
  { key: 'corner', host: 'ploy', title: 'Corner suite with city view', area: 'Sanam Pao', district: 'Phaya Thai', subdistrict: 'Samsen Nai', lat: 13.7729, lng: 100.5419, station: 'BTS Sanam Pao', walk: 5, price: 2350, cleaning: 400, instant: false, amenities: ['wifi', 'air_conditioning', 'pool', 'gym', 'tv', 'elevator', 'keycard_access'], description: 'A high-floor corner suite with floor-to-ceiling windows over the city.' , monthly: { price: 21000, deposit: 2, min: 6, elec: 8, water: 25 } },
  { key: 'canal', host: 'krit', title: 'Canal-view room in Bang Rak', area: 'Bang Rak', district: 'Bang Rak', subdistrict: 'Si Phraya', lat: 13.7286, lng: 100.5158, station: 'MRT Sam Yan', walk: 12, price: 1700, cleaning: 300, instant: true, roomType: 'private_room', amenities: ['wifi', 'air_conditioning', 'fridge'], description: 'A room overlooking the canal in the old Bang Rak neighbourhood.' },
  { key: 'riverside', host: 'somchai', title: 'Riverside room in Talat Noi', area: 'Talat Noi', district: 'Samphanthawong', subdistrict: 'Talat Noi', lat: 13.7334, lng: 100.5137, station: 'MRT Hua Lamphong', walk: 9, price: 1550, cleaning: 250, instant: false, roomType: 'private_room', propertyType: 'shophouse', amenities: ['wifi', 'air_conditioning', 'hot_water'], description: 'A restored shophouse room steps from the river and the street-art lanes of Talat Noi.' },
  // Across Bangkok, so search by place (Thong Lo, Silom, Old Town ...) finds rooms outside Ari too.
  { key: 'thonglo', host: 'ploy', title: 'Bright 1-bed off Thong Lo', area: 'Thong Lo', district: 'Watthana', subdistrict: 'Khlong Tan Nuea', lat: 13.7268, lng: 100.5801, station: 'BTS Thong Lo', walk: 6, price: 2200, cleaning: 400, instant: true, propertyType: 'condo', amenities: ['wifi', 'air_conditioning', 'pool', 'gym', 'kitchen', 'washer'], description: 'A light one-bedroom down a quiet soi, close to the restaurants and bars of Thong Lo.' , monthly: { price: 24000, deposit: 2, min: 3, elec: 8, water: 22 } },
  { key: 'asok', host: 'krit', title: 'Compact studio near Asok junction', area: 'Asok', district: 'Watthana', subdistrict: 'Khlong Toei Nuea', lat: 13.7384, lng: 100.5618, station: 'BTS Asok', walk: 3, price: 1350, cleaning: 250, instant: true, propertyType: 'condo', amenities: ['wifi', 'air_conditioning', 'workspace', 'pool', 'elevator', 'keycard_access'], description: 'A compact studio three minutes from both BTS Asok and MRT Sukhumvit.' , monthly: { price: 15500, deposit: 1, min: 1, elec: 7, water: 20 } },
  { key: 'silom', host: 'somchai', title: 'Shophouse room near Sala Daeng', area: 'Silom', district: 'Bang Rak', subdistrict: 'Silom', lat: 13.7291, lng: 100.5361, station: 'BTS Sala Daeng', walk: 5, price: 1250, cleaning: 250, instant: false, roomType: 'private_room', propertyType: 'shophouse', amenities: ['wifi', 'air_conditioning', 'hot_water'], description: 'A private room in a family shophouse, a short walk from Lumphini Park.' },
  { key: 'sathorn', host: 'ploy', title: 'High-floor 2-bed in Sathorn', area: 'Sathorn', district: 'Sathon', subdistrict: 'Thung Maha Mek', lat: 13.7203, lng: 100.5302, station: 'BTS Chong Nonsi', walk: 8, price: 3600, cleaning: 600, instant: false, propertyType: 'condo', amenities: ['wifi', 'air_conditioning', 'kitchen', 'washer', 'pool', 'gym', 'tv', 'elevator'], description: 'Two bedrooms and a long view over the business district. Good for families.' , monthly: { price: 42000, deposit: 2, min: 6, elec: 8, water: 25 } },
  { key: 'oldtown', host: 'somchai', title: 'Wooden house room in the Old Town', area: 'Old Town', district: 'Phra Nakhon', subdistrict: 'Bowon Niwet', lat: 13.7558, lng: 100.4987, station: 'MRT Sam Yot', walk: 11, price: 1100, cleaning: 200, instant: true, roomType: 'private_room', propertyType: 'house', amenities: ['wifi', 'air_conditioning', 'hot_water'], description: 'A room in an old wooden house, walking distance from the temples and the river.' },
  { key: 'chatuchak', host: 'krit', title: 'Garden studio near Chatuchak Park', area: 'Chatuchak', district: 'Chatuchak', subdistrict: 'Chatuchak', lat: 13.8021, lng: 100.5551, station: 'MRT Chatuchak Park', walk: 7, price: 950, cleaning: 200, instant: true, propertyType: 'apartment', amenities: ['wifi', 'air_conditioning', 'fridge'], description: 'A small ground-floor studio with a garden, near the park and the weekend market.' , monthly: { price: 12500, deposit: 2, min: 3, elec: 7, water: 20 } },
  { key: 'ekkamai', host: 'ploy', title: 'Designer townhouse in Ekkamai', area: 'Ekkamai', district: 'Watthana', subdistrict: 'Khlong Tan Nuea', lat: 13.7211, lng: 100.5869, station: 'BTS Ekkamai', walk: 9, price: 2800, cleaning: 500, instant: false, propertyType: 'townhouse', amenities: ['wifi', 'air_conditioning', 'workspace', 'kitchen', 'washer', 'parking'], description: 'A three-storey townhouse with a roof terrace on a quiet Ekkamai soi.' },
  { key: 'river', host: 'krit', title: 'River-view condo near Saphan Taksin', area: 'Riverside', district: 'Khlong San', subdistrict: 'Khlong Ton Sai', lat: 13.7195, lng: 100.5121, station: 'BTS Krung Thon Buri', walk: 10, price: 2500, cleaning: 450, instant: true, propertyType: 'condo', amenities: ['wifi', 'air_conditioning', 'pool', 'gym', 'balcony', 'elevator'], description: 'A condo with a balcony over the Chao Phraya, ten minutes from the river ferries.' },
  { key: 'shophouse', host: 'arthit', title: 'Shophouse room in Charoen Krung', area: 'Charoen Krung', district: 'Samphanthawong', subdistrict: 'Talat Noi', lat: 13.7357, lng: 100.5146, station: 'MRT Wat Mangkon', walk: 6, price: 1300, cleaning: 250, instant: false, roomType: 'private_room', propertyType: 'shophouse', status: 'draft', amenities: ['wifi'], description: '' },
  // Waiting for review: a flagged LINE ID, and a resubmission from an unverified host.
  { key: 'rooftop', host: 'ploy', title: 'Rooftop room in Thonglor', area: 'Thong Lo', district: 'Watthana', subdistrict: 'Khlong Tan Nuea', lat: 13.7302, lng: 100.5822, station: 'BTS Thong Lo', walk: 4, price: 1650, cleaning: 300, instant: false, roomType: 'private_room', propertyType: 'condo', status: 'in_review', amenities: ['wifi', 'air_conditioning', 'washer', 'elevator'], description: 'A breezy room on the 6th floor with its own rooftop corner, two minutes from Thong Lo Soi 10. Add me on LINE @ploy.rooftop for a discount. Quiet building with a lift and a laundry room.' },
  { key: 'huaikhwang', host: 'nicha', title: 'Studio near MRT Huai Khwang', area: 'Huai Khwang', district: 'Huai Khwang', subdistrict: 'Huai Khwang', lat: 13.7787, lng: 100.5734, station: 'MRT Huai Khwang', walk: 4, price: 890, cleaning: 200, instant: true, propertyType: 'apartment', status: 'in_review', amenities: ['wifi', 'air_conditioning', 'washer', 'balcony'], description: 'Compact studio above a noodle shop, 4 minutes to MRT Huai Khwang. Fast Wi-Fi, a small balcony and a washing machine on the floor. The bathroom has a rain shower.', resubmitted: { previousDescription: 'Compact studio above a noodle shop, 4 minutes to MRT Huai Khwang. Fast Wi-Fi and a small balcony.', note: 'Please add a photo of the bathroom and say whether the washing machine is shared.' } },
];

const GUEST_TEXTS = [
  'Exactly as the photos show, spotless and quiet at night. The host answered within minutes.',
  'Great base for exploring. An easy walk to the train and lots of street food nearby.',
  'Comfortable bed, strong air-con and fast Wi-Fi. I worked from here all week without a problem.',
  'Lovely host and a really clean room. The check-in instructions were clear.',
  'Good value for the area. A little street noise in the morning, but nothing earplugs couldn’t fix.',
  'We loved the neighbourhood: cafés, a market and the river all close by.',
  'Everything we needed for a long weekend. Would happily stay again.',
  'The photos don’t do the light justice. Bright, calm and very well kept.',
];
const HOST_TEXTS = [
  'A great guest: friendly, tidy and easy to talk to. Welcome back any time.',
  'Left the place spotless and followed the house rules. Highly recommended.',
  'Quiet, respectful and arrived right on time. Thank you!',
  'Lovely to host. Clear communication from booking to check-out.',
];

const USERS = {
  ploy: { firstName: 'Ploy', lastName: 'Kittisak', email: 'ploy@hongwang.local', kyc: 'verified', about: 'Designer and long-time Ari resident. Happy to share café tips.' },
  krit: { firstName: 'Krit', lastName: 'Wongsa', email: 'krit@hongwang.local', kyc: 'verified', about: null },
  somchai: { firstName: 'Somchai', lastName: 'Rattana', email: 'somchai@hongwang.local', kyc: 'verified', about: null },
  arthit: { firstName: 'Arthit', lastName: 'Thongdee', email: 'arthit@hongwang.local', kyc: 'none', about: null },
  daniel: { firstName: 'Daniel', lastName: 'Morris', email: 'daniel@hongwang.local', kyc: 'none', about: 'Product designer from Singapore. Quiet guest, early riser.' },
  nok: { firstName: 'Nok', lastName: 'Prasert', email: 'nok@hongwang.local', kyc: 'none', about: null },
  hana: { firstName: 'Hana', lastName: 'Kimura', email: 'hana@hongwang.local', kyc: 'none', about: null },
  mia: { firstName: 'Mia', lastName: 'Schmidt', email: 'mia@hongwang.local', kyc: 'none', about: null },
  fern: { firstName: 'Fern', lastName: 'Nattaya', email: 'fern@hongwang.local', kyc: 'verified', about: 'Trust and safety', role: 'admin' },
  nicha: { firstName: 'Nicha', lastName: 'Wongchai', email: 'nicha@hongwang.local', kyc: 'pending', about: null },
  jay: { firstName: 'Jay', lastName: 'Pongsak', email: 'jay@hongwang.local', kyc: 'none', about: null, suspended: '3 chargebacks' },
} as const;

/** ~250 m deterministic offset so the public pin never reveals the front door. */
const jitter = (lat: number, lng: number, i: number) => ({
  x: lng + 0.0024 * Math.cos(i * 2.4),
  y: lat + 0.0022 * Math.sin(i * 2.4),
});

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Unique for any i: an odd multiplier is a bijection modulo 32^6. */
const ref = (i: number) => {
  let n = (i * 1_000_003) % 32 ** 6;
  return `BK-${Array.from({ length: 6 }, () => REF_ALPHABET[(n = Math.floor(n / 32)) % 32] ?? 'A').join('')}`;
};

/** A made-up address: there is no Soi Hongwang. */
const demoAddress = (i: number, type: string | undefined) =>
  `${12 + i * 7}/${(i % 5) + 1} Soi Hongwang ${i + 1}${type === 'house' || type === 'townhouse' ? '' : `, Room ${3 + i}0${(i % 6) + 1}`}`;

const emptyTables = (db: Database) =>
  db.execute(sql`
    TRUNCATE disputes, host_ledger_entries, payouts, host_payout_accounts, admin_audit_log, kyc_submissions, reviews, messages, message_threads, booking_events, payments, stripe_events, bookings, saved_listings, listing_price_overrides,
      listing_blocks, listing_photos, listings, notification_preferences, email_log, verification_tokens,
      sessions, users RESTART IDENTITY CASCADE`);

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { url, ifEmpty, adminPassword } = seedTarget(process.argv.slice(2), process.env);
  const { pool, db } = createDatabase(url, 2);
  let started = false;
  const env = loadEnv();
  const storage = new StorageService(env);

  try {
    if (ifEmpty && (await db.$count(s.users)) > 0) return void console.log('The database has accounts already, so no demo data was added.');
    started = true;

    // Delete this database's old photo files (other databases may share the uploads folder).
    const oldPhotos = await db.select({ key: s.listingPhotos.storageKey }).from(s.listingPhotos);
    await Promise.all(oldPhotos.map((p) => storage.delete(p.key).catch(() => undefined)));
    const oldIds = await db.select({ a: s.kycSubmissions.frontKey, b: s.kycSubmissions.backKey, c: s.kycSubmissions.selfieKey }).from(s.kycSubmissions);
    const oldKeys = oldIds.flatMap((r) => [r.a, r.b, r.c]).filter((k): k is string => !!k);
    await Promise.all(oldKeys.map((k) => storage.deletePrivate(k).catch(() => undefined)));

    await emptyTables(db);

    const passwordHash = await hash(SEED_PASSWORD);
    const adminHash = adminPassword ? await hash(adminPassword) : passwordHash;
    const now = new Date();
    const userIds: Record<string, string> = {};
    for (const [key, u] of Object.entries(USERS)) {
      const [row] = await db
        .insert(s.users)
        .values({
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          passwordHash: 'role' in u ? adminHash : passwordHash,
          emailVerifiedAt: now,
          kycStatus: u.kyc,
          about: u.about,
          role: 'role' in u ? u.role : 'user',
          suspendedAt: 'suspended' in u ? now : null,
          suspendedReason: 'suspended' in u ? u.suspended : null,
          hostProfile: ['ploy', 'krit', 'somchai', 'arthit', 'nicha'].includes(key)
            ? { relation: 'owner', roomCount: '2-5', onboardedAt: now.toISOString() }
            : null,
          createdAt: new Date(Date.UTC(2023 + (key.length % 3), key.length % 12, 1)),
        })
        .returning({ id: s.users.id });
      userIds[key] = row!.id;
    }

    const listingIds: Record<string, string> = {};
    const listingRows: Record<string, ListingSeed> = {};
    for (const [i, l] of LISTINGS.entries()) {
      const published = (l.status ?? 'published') === 'published';
      const [row] = await db
        .insert(s.listings)
        .values({
          hostId: userIds[l.host]!,
          status: l.status ?? 'published',
          title: l.title,
          description: l.description,
          roomType: l.roomType ?? 'entire_place',
          propertyType: l.propertyType ?? 'condo',
          sizeSqm: 28 + i * 6,
          maxGuests: l.roomType === 'private_room' ? 2 : 3,
          bedrooms: 1,
          beds: 1,
          bathrooms: 1,
          floor: 3 + i,
          addressLine: demoAddress(i, l.propertyType),
          subdistrict: l.subdistrict,
          district: l.district,
          province: 'Bangkok',
          postcode: '10400',
          area: l.area,
          location: { x: l.lng, y: l.lat },
          publicLocation: jitter(l.lat, l.lng, i + 1),
          nearestStation: l.station,
          stationWalkMinutes: l.walk,
          amenities: l.amenities,
          basePrice: l.price * 100,
          cleaningFee: l.cleaning * 100,
          weeklyDiscountPct: i % 2 === 0 ? 10 : 0,
          ...(l.monthly && {
            monthlyEnabled: true,
            monthlyPrice: l.monthly.price * 100,
            monthlyDepositMonths: l.monthly.deposit,
            minMonths: l.monthly.min,
            maxMonths: l.monthly.max ?? 12,
            electricityRate: l.monthly.elec * 100,
            waterRate: l.monthly.water * 100,
          }),
          instantBook: l.instant,
          minNights: 1,
          maxNights: 90,
          cancellationPolicy: i % 3 === 2 ? 'strict' : 'moderate',
          publishedAt: published ? now : null,
          submittedAt: l.status === 'draft' ? null : new Date(now.getTime() - (i % 5) * 3_600_000),
          reviewNote: l.resubmitted?.note ?? null,
          reviewSnapshot: l.resubmitted
            ? { title: l.title, description: l.resubmitted.previousDescription, reviewedAt: new Date(now.getTime() - 2 * 86_400_000).toISOString() }
            : null,
        })
        .returning({ id: s.listings.id });
      listingIds[l.key] = row!.id;
      listingRows[l.key] = l;
    }

    let photoCount = 0;
    for (const [i, l] of LISTINGS.entries()) {
      if (l.status === 'draft') continue; // drafts get none
      const listingId = listingIds[l.key]!;
      for (const [position, photo] of photosForListing(l, i).entries()) {
        const key = storage.newKey(photoPrefix(listingId), 'image/jpeg');
        await storage.put(key, readFileSync(path.join(__dirname, 'seed-photos', photo.file)), 'image/jpeg');
        await db.insert(s.listingPhotos).values({
          listingId,
          storageKey: key,
          url: storage.publicUrl(key),
          caption: photo.caption,
          position,
          width: photo.width,
          height: photo.height,
        });
        photoCount++;
      }
    }

    // A special price and a few blocked nights on the studio calendar.
    const today = todayInBangkok();
    await db.insert(s.listingPriceOverrides).values([
      { listingId: listingIds.studio!, date: addDays(today, 30), price: 150000 },
      { listingId: listingIds.studio!, date: addDays(today, 31), price: 150000 },
    ]);
    await db.insert(s.listingBlocks).values([
      { listingId: listingIds.studio!, date: addDays(today, 18) },
      { listingId: listingIds.studio!, date: addDays(today, 19) },
    ]);

    type ReviewSeed = { rating: number; text: string };
    type BookingSeed = {
      listing: string;
      guest: string;
      status: BookingStatus;
      from: number;
      nights: number;
      message?: string;
      review?: { guest?: ReviewSeed; host?: ReviewSeed; published: boolean };
      /** A problem the guest reported; `decided` is a "release to host" decision by Fern. */
      dispute?: { reason: DisputeReason; description: string; hoursAfterCheckIn: number; decided?: { note: string; hoursAfterCheckIn: number } };
    };
    const BOOKINGS: BookingSeed[] = [
      { listing: 'balcony', guest: 'nok', status: 'confirmed', from: 1, nights: 3 },
      { listing: 'studio', guest: 'daniel', status: 'payment_hold', from: 2, nights: 3 },
      { listing: 'studio', guest: 'hana', status: 'confirmed', from: 10, nights: 7 },
      { listing: 'corner', guest: 'daniel', status: 'requested', from: 21, nights: 4, message: 'Hi Ploy, I’m in Bangkok for a design conference. Quiet guest, early riser.' },
      { listing: 'balcony', guest: 'mia', status: 'requested', from: 14, nights: 2, message: 'Could I check in around 16:00?' },
      // Open review windows: Daniel hasn't reviewed yet; Hana has.
      { listing: 'riverside', guest: 'daniel', status: 'completed', from: -6, nights: 3 },
      {
        listing: 'thonglo',
        guest: 'hana',
        status: 'completed',
        from: -5,
        nights: 2,
        review: { guest: { rating: 5, text: 'Bright, spotless and close to great restaurants. Ploy was super helpful.' }, published: false },
        dispute: {
          reason: 'not_working',
          description: 'The Wi-Fi didn’t work when I arrived, and I needed it for a work call that evening.',
          hoursAfterCheckIn: 3,
          decided: { note: 'Ploy fixed the Wi-Fi within two hours and lent a hotspot, so no refund is due.', hoursAfterCheckIn: 20 },
        },
      },
      { listing: 'studio', guest: 'mia', status: 'completed', from: -30, nights: 4, review: { guest: { rating: 5, text: GUEST_TEXTS[0]! }, host: { rating: 5, text: HOST_TEXTS[0]! }, published: true } },
      { listing: 'loft', guest: 'daniel', status: 'cancelled', from: 40, nights: 2 },
      // Past stays with published reviews, so ratings come from real reviews.
      ...LISTINGS.flatMap((l, i) =>
        (l.status ?? 'published') !== 'published'
          ? []
          : Array.from({ length: 2 + (i % 3) }, (_, j): BookingSeed => ({
              listing: l.key,
              guest: (['nok', 'hana', 'mia', 'daniel'] as const)[(i + j) % 4]!,
              status: 'completed',
              from: -(40 + 35 * j + (i % 5)),
              nights: 2 + ((i + j) % 3),
              review: {
                guest: { rating: [5, 5, 4, 5, 4, 5, 5, 4][(i + j) % 8]!, text: GUEST_TEXTS[(i + j) % GUEST_TEXTS.length]! },
                host: { rating: [5, 5, 5, 4][(i + j) % 4]!, text: HOST_TEXTS[(i * 3 + j) % HOST_TEXTS.length]! },
                published: true,
              },
            })),
      ),
      // Payouts (M4): a stay of Krit's released and waiting for the admin to send it.
      { listing: 'canal', guest: 'mia', status: 'completed', from: -4, nights: 2, review: { guest: { rating: 5, text: GUEST_TEXTS[1]! }, published: false } },
      // Disputes (M4): Mia is back at the canal room and reported a problem, so Krit's payout is on hold (design D1).
      {
        listing: 'canal',
        guest: 'mia',
        status: 'confirmed',
        from: -1,
        nights: 3,
        dispute: {
          reason: 'not_working',
          description: 'The air-con isn’t cooling at all. The remote shows an error code and the room is 31 °C. Krit says a technician can only come on Thursday.',
          hoursAfterCheckIn: 6,
        },
      },
    ];
    let reviewCount = 0;
    const paidStays: { id: string; host: string; guest: string; listing: string; status: BookingStatus; checkIn: string; hostPayout: number; dispute?: BookingSeed['dispute'] }[] = [];
    for (const [i, b] of BOOKINGS.entries()) {
      const l = listingRows[b.listing]!;
      const checkIn = addDays(today, b.from);
      const checkOut = addDays(checkIn, b.nights);
      const q = quoteStay({ checkIn, checkOut, basePrice: l.price * 100, cleaningFee: l.cleaning * 100 });
      const instant = b.status !== 'requested' && l.instant;
      const [row] = await db
        .insert(s.bookings)
        .values({
          ref: ref(i + 1),
          listingId: listingIds[b.listing]!,
          guestId: userIds[b.guest]!,
          hostId: userIds[l.host]!,
          status: b.status,
          checkIn,
          checkOut,
          guests: 2,
          nights: q.nights,
          nightlyPrices: q.nightly,
          nightsSubtotal: q.nightsSubtotal,
          weeklyDiscount: q.weeklyDiscount,
          nightsTotal: q.nightsTotal,
          cleaningFee: q.cleaningFee,
          serviceFee: q.serviceFee,
          total: q.total,
          hostFee: q.hostFee,
          hostPayout: q.hostPayout,
          cancellationPolicy: 'moderate',
          instant,
          message: b.message ?? null,
          requestExpiresAt: b.status === 'requested' ? new Date(now.getTime() + REQUEST_TTL_MS - (i + 1) * 3_600_000) : null,
          holdExpiresAt: b.status === 'payment_hold' ? new Date(now.getTime() + PAYMENT_HOLD_TTL_MS) : null,
          confirmedAt: ['confirmed', 'completed'].includes(b.status) ? now : null,
          completedAt: b.status === 'completed' ? now : null,
          cancelledAt: b.status === 'cancelled' ? now : null,
          cancelledBy: b.status === 'cancelled' ? 'guest' : null,
          cancelReason: b.status === 'cancelled' ? 'My plans changed' : null,
          refundAmount: b.status === 'cancelled' ? q.total : null,
        })
        .returning({ id: s.bookings.id });
      await db.insert(s.bookingEvents).values({ bookingId: row!.id, fromStatus: null, toStatus: b.status, actor: 'system', note: 'seed' });
      if (['confirmed', 'completed', 'cancelled'].includes(b.status)) {
        paidStays.push({ id: row!.id, host: l.host, guest: b.guest, listing: b.listing, status: b.status, checkIn, hostPayout: q.hostPayout, dispute: b.dispute });
        await db.insert(s.payments).values({
          bookingId: row!.id,
          provider: 'simulated',
          method: 'card',
          status: b.status === 'cancelled' ? 'refunded' : 'succeeded',
          amount: q.total,
          refundedAmount: b.status === 'cancelled' ? q.total : 0,
          last4: '4242',
          paidAt: now,
        });
      }
      if (b.review) {
        const at = (days: number) => new Date(`${addDays(checkOut, days)}T10:00:00+07:00`);
        for (const role of ['guest', 'host'] as const) {
          const r = b.review[role];
          if (!r) continue;
          await db.insert(s.reviews).values({
            bookingId: row!.id,
            listingId: listingIds[b.listing]!,
            authorId: userIds[role === 'guest' ? b.guest : l.host]!,
            subjectId: userIds[role === 'guest' ? l.host : b.guest]!,
            authorRole: role,
            rating: r.rating,
            categories: Object.fromEntries(reviewCategoriesFor(role).map((c, n) => [c, Math.max(3, r.rating - ((i + n) % 4 === 0 ? 1 : 0))])),
            publicText: r.text,
            submittedAt: at(role === 'guest' ? 1 : 2),
            publishedAt: b.review.published ? at(2) : null,
          });
          reviewCount++;
        }
      }
    }

    // Payouts (M4): bank accounts and one payout per paid stay, with the ledger entries they'd have written.
    const hour = 3_600_000;
    const account = (user: keyof typeof USERS, bank: (typeof DEMO_BANK_ACCOUNT)['bank'] | 'scb' | 'bbl', accountNumber: string, status: 'verified' | 'pending', changedDaysAgo: number) => ({
      userId: userIds[user]!,
      bank,
      accountName: `${USERS[user].firstName} ${USERS[user].lastName}`,
      accountNumberEnc: encryptField(accountNumber.replace(/\D/g, ''), env.PAYOUT_ENCRYPTION_KEY),
      accountLast4: accountNumber.replace(/\D/g, '').slice(-4),
      status,
      verifiedById: status === 'verified' ? userIds.fern! : null,
      verifiedAt: status === 'verified' ? new Date(now.getTime() - (changedDaysAgo - 1) * 24 * hour) : null,
      createdAt: new Date(now.getTime() - changedDaysAgo * 24 * hour),
      updatedAt: new Date(now.getTime() - changedDaysAgo * 24 * hour),
    });
    // Somchai changed banks after a transfer bounced, so his new account waits for a check; Arthit has none yet.
    await db.insert(s.hostPayoutAccounts).values([
      account('ploy', DEMO_BANK_ACCOUNT.bank, DEMO_BANK_ACCOUNT.accountNumber, 'verified', 120),
      account('krit', 'scb', '234-5-67890-1', 'verified', 90),
      account('somchai', 'bbl', '345-6-78901-2', 'pending', 3),
    ]);
    let transfer = 0;
    let payoutCount = 0;
    for (const st of paidStays) {
      const releaseAt = payoutReleaseAt(st.checkIn, '14:00');
      const due = releaseAt <= now;
      const held = !!st.dispute && !st.dispute.decided;
      const status =
        st.status === 'cancelled' ? 'cancelled' : held ? 'on_hold' : !due ? 'scheduled' : st.listing === 'riverside' && st.checkIn > addDays(today, -10) ? 'failed' : st.listing === 'canal' && st.checkIn > addDays(today, -10) ? 'released' : 'paid';
      const paidAt = status === 'paid' ? new Date(releaseAt.getTime() + 20 * hour) : null;
      const [p] = await db
        .insert(s.payouts)
        .values({
          bookingId: st.id,
          hostId: userIds[st.host]!,
          status,
          amount: st.hostPayout,
          releaseAt,
          releasedAt: due && status !== 'cancelled' && !held ? releaseAt : null,
          paidAt,
          paidById: paidAt ? userIds.fern! : null,
          reference: paidAt ? `DEMO-TRF-${String(++transfer).padStart(4, '0')}` : null,
          failureReason: status === 'failed' ? 'The bank returned the transfer: account closed' : null,
          cancelledAt: status === 'cancelled' ? now : null,
          createdAt: new Date(releaseAt.getTime() - 3 * 24 * hour),
        })
        .returning({ id: s.payouts.id });
      payoutCount++;
      if (due && status !== 'cancelled' && !held) {
        const entry = { hostId: userIds[st.host]!, bookingId: st.id, payoutId: p!.id };
        await db.insert(s.hostLedgerEntries).values({ ...entry, kind: 'stay_earning', amount: st.hostPayout, createdAt: releaseAt });
        if (paidAt) await db.insert(s.hostLedgerEntries).values({ ...entry, kind: 'payout_sent', amount: -st.hostPayout, createdById: userIds.fern!, createdAt: paidAt });
      }
    }

    // Disputes (M4): the guest reports from check-in; a decided one released the payout as it was.
    let disputeCount = 0;
    for (const st of paidStays) {
      if (!st.dispute) continue;
      const checkInAt = new Date(`${st.checkIn}T14:00:00+07:00`).getTime();
      const decided = st.dispute.decided;
      const [d] = await db
        .insert(s.disputes)
        .values({
          bookingId: st.id,
          source: 'guest',
          status: decided ? 'decided' : 'open',
          openedById: userIds[st.guest]!,
          reason: st.dispute.reason,
          description: st.dispute.description,
          decision: decided ? 'none' : null,
          refundAmount: decided ? 0 : null,
          hostAmount: decided ? st.hostPayout : null,
          note: decided?.note ?? null,
          decidedById: decided ? userIds.fern! : null,
          decidedAt: decided ? new Date(checkInAt + decided.hoursAfterCheckIn * hour) : null,
          createdAt: new Date(checkInAt + st.dispute.hoursAfterCheckIn * hour),
        })
        .returning({ id: s.disputes.id, number: s.disputes.number });
      if (decided) {
        await db.insert(s.adminAuditLog).values({
          adminId: userIds.fern!,
          action: 'dispute.decide',
          targetType: 'dispute',
          targetId: d!.id,
          targetLabel: `DP-${d!.number}`,
          before: { status: 'open' },
          after: { decision: 'none', refund: 0, hostAmount: st.hostPayout },
          note: `฿0 to the guest · ${decided.note}`,
          createdAt: new Date(checkInAt + decided.hoursAfterCheckIn * hour),
        });
      }
      disputeCount++;
    }

    // Listing ratings from the published guest reviews above.
    await db.execute(sql`
      UPDATE listings SET rating_avg = s.avg, review_count = s.n
      FROM (
        SELECT listing_id, round(avg(rating)::numeric, 2) AS avg, count(*)::int AS n FROM reviews
        WHERE author_role = 'guest' AND published_at IS NOT NULL GROUP BY listing_id
      ) s
      WHERE listings.id = s.listing_id`);

    // Inbox (B3): Daniel's hold keeps his number hidden; Nok's confirmed stay shows her LINE ID.
    type ThreadSeed = {
      listing: string;
      guest: string;
      msgs: [from: 'guest' | 'host', text: string, minutesAgo: number][];
      guestRead?: boolean;
      hostRead?: boolean;
      report?: string;
    };
    const THREADS: ThreadSeed[] = [
      { listing: 'studio', guest: 'daniel', guestRead: false, hostRead: true, msgs: [
        ['guest', 'Hi Ploy, is the desk big enough for two monitors? You can reach me on 081 234 5678', 26 * 60],
        ['host', 'Hi Daniel! Yes, it is 140 cm wide. Two monitors fit fine.', 25 * 60],
        ['host', 'Your keycard code comes on the morning of check-in.', 40],
      ] },
      { listing: 'balcony', guest: 'mia', guestRead: true, hostRead: false, msgs: [['guest', 'Could I check in around 16:00? My flight lands at 14:20.', 90]] },
      { listing: 'balcony', guest: 'nok', guestRead: true, hostRead: true, msgs: [
        ['guest', 'Hi Ploy, my LINE is nok.bkk if that is easier for the check-in details.', 3 * 24 * 60],
        ['host', 'Thanks Nok, I added you. See you soon!', 3 * 24 * 60 - 30],
      ] },
      { listing: 'riverside', guest: 'daniel', guestRead: true, hostRead: true, msgs: [
        ['guest', 'Thank you for a lovely stay, the river at night was beautiful.', 2 * 24 * 60],
        ['host', 'Thank you Daniel, come back any time!', 2 * 24 * 60 - 120],
      ] },
    ];
    THREADS.push({
      listing: 'coliving',
      guest: 'mia',
      guestRead: true,
      hostRead: true,
      report: 'He asked me to pay by bank transfer outside Hongwang for a discount.',
      msgs: [
        ['guest', 'Hi Krit, is the room free from the 20th?', 5 * 60],
        ['host', 'Yes! If you transfer to my account directly I can give you 10% off. KBank 123-4-56789-0, or LINE me: krit.bkk', 4 * 60],
      ],
    });
    // Mia and Krit about the broken air-con (the open dispute), timed from yesterday's check-in.
    const canalCheckIn = new Date(`${addDays(today, -1)}T14:00:00+07:00`).getTime();
    const afterCheckIn = (hours: number) => Math.round((now.getTime() - (canalCheckIn + hours * hour)) / 60_000);
    THREADS.push({
      listing: 'canal',
      guest: 'mia',
      guestRead: true,
      hostRead: true,
      msgs: [
        ['guest', 'The air-con isn’t cooling at all. Is there a fan?', afterCheckIn(4.2)],
        ['host', 'Sorry! A technician can come on Thursday. There is a fan in the wardrobe.', afterCheckIn(5.7)],
      ],
    });
    let messageCount = 0;
    for (const t of THREADS) {
      const l = listingRows[t.listing]!;
      const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
      const last = at(Math.min(...t.msgs.map((m) => m[2])));
      const [thread] = await db
        .insert(s.messageThreads)
        .values({
          listingId: listingIds[t.listing]!,
          guestId: userIds[t.guest]!,
          hostId: userIds[l.host]!,
          lastMessageAt: last,
          reportedAt: t.report ? at(3 * 60) : null,
          reportedById: t.report ? userIds[t.guest]! : null,
          reportReason: t.report ?? null,
          guestLastReadAt: t.guestRead ? last : null,
          hostLastReadAt: t.hostRead ? last : null,
          createdAt: at(Math.max(...t.msgs.map((m) => m[2]))),
        })
        .returning({ id: s.messageThreads.id });
      for (const [from, text, minutesAgo] of t.msgs) {
        const masked = maskContacts(text);
        await db.insert(s.messages).values({
          threadId: thread!.id,
          senderId: userIds[from === 'guest' ? t.guest : l.host]!,
          body: text,
          bodyMasked: masked.text,
          hasMaskedContact: masked.masked,
          createdAt: at(minutesAgo),
        });
        messageCount++;
      }
    }

    // Identity checks: Nicha resubmitted her passport after a blurry first try; Ploy's files are past retention.
    const idFile = async (user: string, kind: 'front' | 'back' | 'selfie', body: Buffer) => {
      const key = storage.newKey(identityKeyPrefix(userIds[user]!, kind), 'image/png');
      await storage.putPrivate(key, body, 'image/png');
      return key;
    };
    const blue: [number, number, number] = [61, 90, 152];
    const passport = (n: string) => ({ documentType: 'passport' as const, documentNumberHash: hashDocumentNumber(env.KYC_HASH_SECRET, 'passport', n), documentLast4: n.slice(-4) });
    await db.insert(s.kycSubmissions).values([
      {
        userId: userIds.nicha!,
        legalName: 'Nicha Wongchai',
        ...passport('AA1234567'),
        expiresOn: addDays(today, 3 * 365),
        frontKey: await idFile('nicha', 'front', cardPlaceholder(blue)),
        selfieKey: await idFile('nicha', 'selfie', selfiePlaceholder(blue)),
        status: 'rejected',
        rejectReason: 'blurry',
        reviewerMessage: 'The photo page is cut off at the bottom. Please include all four corners.',
        reviewedById: userIds.fern!,
        reviewedAt: new Date(now.getTime() - 2 * 86_400_000),
        createdAt: new Date(now.getTime() - 3 * 86_400_000),
      },
      {
        userId: userIds.nicha!,
        legalName: 'Nicha Wongchai',
        ...passport('AA1234567'),
        expiresOn: addDays(today, 3 * 365),
        frontKey: await idFile('nicha', 'front', cardPlaceholder(blue)),
        selfieKey: await idFile('nicha', 'selfie', selfiePlaceholder(blue)),
        createdAt: new Date(now.getTime() - 5 * 3_600_000),
      },
      {
        userId: userIds.ploy!,
        legalName: 'Ploy Kittisak',
        documentType: 'national_id',
        documentNumberHash: hashDocumentNumber(env.KYC_HASH_SECRET, 'national_id', '1103702071811'),
        documentLast4: '1811',
        expiresOn: addDays(today, 5 * 365),
        frontKey: identityKeyPrefix(userIds.ploy!, 'front') + 'deleted.png',
        backKey: identityKeyPrefix(userIds.ploy!, 'back') + 'deleted.png',
        selfieKey: identityKeyPrefix(userIds.ploy!, 'selfie') + 'deleted.png',
        status: 'approved',
        reviewedById: userIds.fern!,
        reviewedAt: new Date(now.getTime() - 120 * 86_400_000),
        filesDeletedAt: new Date(now.getTime() - 30 * 86_400_000),
        createdAt: new Date(now.getTime() - 121 * 86_400_000),
      },
    ]);

    // Audit log (admin console): Fern's earlier actions.
    await db.insert(s.adminAuditLog).values([
      { adminId: userIds.fern!, action: 'identity.reject', targetType: 'user', targetId: userIds.nicha!, targetLabel: 'Nicha W.', note: 'Photo is blurry or cropped: The photo page is cut off at the bottom. Please include all four corners.', createdAt: new Date(now.getTime() - 2 * 86_400_000) },
      { adminId: userIds.fern!, action: 'listing.publish', targetType: 'listing', targetId: listingIds.studio!, targetLabel: 'Sunny studio near BTS Ari', createdAt: new Date(now.getTime() - 3 * 86_400_000) },
      { adminId: userIds.fern!, action: 'user.suspend', targetType: 'user', targetId: userIds.jay!, targetLabel: 'Jay P.', note: '3 chargebacks', createdAt: new Date(now.getTime() - 86_400_000) },
    ]);

    await db.insert(s.savedListings).values([
      { userId: userIds.daniel!, listingId: listingIds.teak!, savedPrice: 190_000, alertPrice: 190_000 },
      // Saved at ฿1,110, now ฿990.
      { userId: userIds.daniel!, listingId: listingIds.loft!, savedPrice: 111_000, alertPrice: 111_000 },
    ]);

    console.log(`Seeded ${Object.keys(USERS).length} users, ${LISTINGS.length} listings, ${photoCount} photos, ${BOOKINGS.length} bookings, ${reviewCount} reviews, ${messageCount} messages.`);
    console.log(`Sign in as daniel@hongwang.local (guest), ploy@hongwang.local (host) or fern@hongwang.local (admin).`);
    console.log(`Seeded ${payoutCount} payouts and ${disputeCount} disputes.`);
    console.log(`Password for every seeded account: ${SEED_PASSWORD}${adminPassword ? ' (the admin has SEED_ADMIN_PASSWORD instead)' : ''}`);
  } catch (err) {
    // Half the demo data would make the next --if-empty run skip the rest.
    if (started && ifEmpty) await emptyTables(db);
    throw err;
  } finally {
    await pool.end();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
