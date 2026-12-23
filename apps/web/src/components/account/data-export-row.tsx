'use client';

import type { DataExportDto } from '@hongwang/shared';
import { toast } from 'sonner';
import { formatMoment } from '@/components/booking/booking-format';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/client';
import { formatFileSize } from '@/lib/format';
import { useDataExport, useDownloadDataExport, useRequestDataExport } from '@/lib/queries/data-export';
import { SettingRow } from './section';

const WHAT = 'Your profile, bookings, payments, messages and reviews as a ZIP of spreadsheets. We’ll email you when it’s ready.';

function statusLine(e: DataExportDto | null | undefined): string {
  if (e?.status === 'preparing') return 'We’re making your file. You can leave this page: we’ll email you when it’s ready.';
  if (e?.status === 'ready' && e.expiresAt) return `Ready to download (${formatFileSize(e.size ?? 0)}). We delete the file on ${formatMoment(e.expiresAt)}.`;
  if (e?.status === 'failed') return 'Something went wrong while making your file. Please try again.';
  return WHAT;
}

/** "Download your data" (design B6): ask, wait for the email, download within 7 days. One request a day. */
export function DataExportRow() {
  const { data, isPending } = useDataExport();
  const request = useRequestDataExport();
  const download = useDownloadDataExport();
  const ready = data?.status === 'ready';
  const canRequest = !isPending && !data?.nextRequestAt;

  return (
    <SettingRow
      title="Download your data"
      sub={<span role="status">{statusLine(data)}</span>}
      action={
        <div className="flex flex-wrap gap-2">
          {ready && (
            <Button
              className="font-medium"
              loading={download.isPending}
              onClick={() => download.mutate(undefined, { onError: (err) => toast.error(errorMessage(err, 'We couldn’t download the file. Try again.')) })}
            >
              Download
            </Button>
          )}
          {data?.status === 'preparing' ? (
            <Button variant="outline" className="font-medium" loading disabled>
              Preparing
            </Button>
          ) : (
            (canRequest || !ready) && (
              <Button
                variant="outline"
                className="font-medium"
                disabled={!canRequest}
                loading={request.isPending}
                onClick={() => request.mutate(undefined, { onError: (err) => toast.error(errorMessage(err)) })}
              >
                {data?.status === 'failed' ? 'Try again' : ready ? 'Request a new one' : 'Request download'}
              </Button>
            )
          )}
        </div>
      }
    />
  );
}
