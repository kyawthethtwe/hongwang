import type { DepositDto } from '@hongwang/shared';
import { formatTHB } from '@/lib/format';

/** The deposit as a sum: held, unpaid rent, each item, and what goes back. */
export function DepositLines({ deposit: d, backLabel }: { deposit: DepositDto; backLabel: string }) {
  const settled = d.status === 'settled';
  const taken = settled ? (d.kept ?? 0) : d.itemsTotal;
  // An admin may have allowed less than the items add up to.
  const oneLine = settled && taken !== d.itemsTotal;
  const back = settled ? (d.refunded ?? 0) : d.left - taken;
  const row = 'flex justify-between gap-3';
  return (
    <dl className="m-0 flex flex-col gap-2">
      <div className={row}>
        <dt className="text-ink-2">Deposit paid</dt>
        <dd className="m-0 font-tabular">{formatTHB(d.held)}</dd>
      </div>
      {d.usedForRent > 0 && (
        <div className={row}>
          <dt className="text-ink-2">Unpaid rent</dt>
          <dd className="m-0 font-tabular">{formatTHB(-d.usedForRent)}</dd>
        </div>
      )}
      {oneLine
        ? taken > 0 && (
            <div className={row}>
              <dt className="text-ink-2">Damage, decided by our team</dt>
              <dd className="m-0 font-tabular">{formatTHB(-taken)}</dd>
            </div>
          )
        : d.items.map((i, n) => (
            <div key={n} className={row}>
              <dt className="min-w-0 text-ink-2">{i.label}</dt>
              <dd className="m-0 font-tabular">{formatTHB(-i.amount)}</dd>
            </div>
          ))}
      {(d.status !== 'held' || d.usedForRent > 0) && (
        <div className={`${row} border-t border-line pt-2.5 font-semibold`}>
          <dt>{backLabel}</dt>
          <dd className="m-0 font-tabular">{formatTHB(back)}</dd>
        </div>
      )}
    </dl>
  );
}

/** What the host sent: each item with its reason and photos. */
export function DepositItems({ items }: { items: DepositDto['items'] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {items.map((item, n) => (
        <li key={n} className="flex flex-col gap-2 rounded-[12px] border border-line bg-surface p-3.5">
          <div className="flex justify-between gap-3 font-semibold">
            <span className="min-w-0">{item.label}</span>
            <span className="font-tabular">{formatTHB(item.amount)}</span>
          </div>
          <p className="m-0 text-ink-2">{item.reason}</p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {item.photos.map((p, i) => (
              <li key={p.url}>
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-[10px] border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
                  <img src={p.url} alt={`${item.label}, photo ${i + 1}`} className="block h-20 w-28 object-cover" />
                </a>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
