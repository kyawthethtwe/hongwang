import type { DepositItemDto } from '@hongwang/shared';
import type { DepositItem } from '../../database/schema/move-out';
import type { StorageService } from '../../infra/storage/storage.service';

/** Private storage prefix of the photos a host adds to damage items. */
export const itemPhotoPrefix = (bookingId: string, hostId: string) => `deposits/${bookingId}/${hostId}/`;

/** Damage items with short-lived links to their photos. */
export const toDepositItems = (storage: StorageService, items: DepositItem[]): Promise<DepositItemDto[]> =>
  Promise.all(
    items.map(async ({ photoKeys, ...item }) => ({ ...item, photos: await Promise.all(photoKeys.map(async (key) => ({ url: await storage.privateReadUrl(key) }))) })),
  );
