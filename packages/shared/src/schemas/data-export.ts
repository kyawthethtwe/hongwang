/**
 * "Download your data" contract (design B6). Owner: Auth & Accounts module. Always the caller's own data.
 *
 *   GET  /users/me/data-export        -   -> DataExportDto | null   (the latest request)
 *   POST /users/me/data-export        -   -> DataExportDto          (409 within 24 hours of the last one)
 *   GET  /users/me/data-export/file   -   -> DataExportLinkDto      (404 unless it's ready)
 *
 * A worker makes a ZIP of CSV files and emails when it's ready. The file is deleted after 7 days.
 */
export const DATA_EXPORT_STATUSES = ['preparing', 'ready', 'failed', 'expired'] as const;
export type DataExportStatus = (typeof DATA_EXPORT_STATUSES)[number];

export const DATA_EXPORT_KEEP_DAYS = 7;
export const DATA_EXPORT_EVERY_MS = 24 * 60 * 60 * 1000;

export interface DataExportDto {
  status: DataExportStatus;
  requestedAt: string;
  /** When the file is deleted; null until it's ready. */
  expiresAt: string | null;
  /** Bytes; null until it's ready. */
  size: number | null;
  /** When a new one can be requested; null when that's now. */
  nextRequestAt: string | null;
}

export interface DataExportLinkDto {
  /** Downloads the ZIP; works for 5 minutes. */
  url: string;
}
