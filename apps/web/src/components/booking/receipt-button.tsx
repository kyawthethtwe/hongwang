'use client';

import { toast } from 'sonner';
import { Button, type ButtonProps } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/client';
import { useDownloadReceipt } from '@/lib/queries/receipts';

/** Owner: Bookings & Payments module. Downloads one payment's receipt as a PDF. */
export function ReceiptButton({ bookingId, seq, ...props }: { bookingId: string; seq: number } & Omit<ButtonProps, 'onClick' | 'loading' | 'asChild'>) {
  const download = useDownloadReceipt(bookingId);
  return (
    <Button
      variant="outline"
      {...props}
      loading={download.isPending}
      onClick={() => download.mutate(seq, { onError: (e) => toast.error(errorMessage(e, 'We couldn’t download the receipt. Try again.')) })}
    />
  );
}
