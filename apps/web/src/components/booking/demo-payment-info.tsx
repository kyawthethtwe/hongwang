'use client';

import type { CheckoutPaymentMethod } from '@hongwang/shared';
import { Copy, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/** Stripe test cards (docs.stripe.com/testing). Hongwang is a portfolio demo, so Stripe stays in test mode. */
const DEMO_CARD = '4242 4242 4242 4242';
const OTHER_CARDS = [
  { label: '3-D Secure check', name: '3-D Secure card', number: '4000 0025 0000 3155' },
  { label: 'Declined payment', name: 'decline card', number: '4000 0000 0000 0002' },
];

/** True for a Stripe test key, or no Stripe at all (simulated payments). */
export function isTestMode(publishableKey: string | null) {
  return publishableKey === null || publishableKey.startsWith('pk_test_');
}

function CopyButton({ value, name }: { value: string; name: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value.replaceAll(' ', ''));
      toast.success(`Copied the ${name}`);
    } catch {
      toast.error('Couldn’t copy. Type the number instead.');
    }
  }
  return (
    <Button variant="ghost" size="icon" aria-label={`Copy the ${name}`} onClick={() => void copy()}>
      <Copy aria-hidden className="size-[18px]" />
    </Button>
  );
}

/** Label and number on one line; on a phone the number wraps whole onto its own line. */
function CardRow({ label, number, name }: { label: string; number: string; name: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <dt>{label}</dt>
      <dd className="m-0 flex items-center gap-1 font-tabular font-semibold whitespace-nowrap">
        {number}
        <CopyButton value={number} name={name} />
      </dd>
    </div>
  );
}

/** Which test card or test QR steps to use at checkout. Shown only in test mode. */
export function DemoPaymentInfo({ method, simulated }: { method: CheckoutPaymentMethod; simulated: boolean }) {
  return (
    <section
      aria-labelledby="demo-payment-title"
      className="flex flex-col gap-2 rounded-card border border-info-line bg-info-bg px-5 py-4 text-info-ink"
    >
      <h3 id="demo-payment-title" className="m-0 flex items-center gap-2 text-[15px] font-semibold">
        <FlaskConical aria-hidden className="size-5 shrink-0" />
        Demo payment: no real money moves
      </h3>
      {method === 'card' ? (
        <>
          <dl className="m-0 text-[15px]">
            <CardRow label="Card number" number={DEMO_CARD} name="card number" />
          </dl>
          <p className="m-0 text-[15px]">Any future expiry date (e.g. 12/34) and any 3-digit CVC.</p>
          {/* The simulated form always succeeds, so the other cards only mean something with Stripe. */}
          {!simulated && (
            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-medium">Try another outcome</summary>
              <dl className="m-0">
                {OTHER_CARDS.map((c) => (
                  <CardRow key={c.number} label={c.label} number={c.number} name={c.name} />
                ))}
              </dl>
            </details>
          )}
        </>
      ) : (
        <p className="m-0 text-[15px]">
          {simulated
            ? 'Press Pay to simulate scanning the QR code.'
            : 'Press Pay, then in Stripe’s QR window choose “Simulate scan” and “Authorize test payment”.'}
        </p>
      )}
    </section>
  );
}
