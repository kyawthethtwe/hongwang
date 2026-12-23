import { formatTHB, type DepositDto } from '@hongwang/shared';
import { formatDay } from '@/lib/format';

type Tone = 'neutral' | 'brand' | 'warn' | 'info';

/** The status pill on the deposit, as each side sees it. */
export function depositBadge(d: Pick<DepositDto, 'status'>, viewer: 'guest' | 'host'): { tone: Tone; label: string } {
  switch (d.status) {
    case 'held':
      return { tone: 'neutral', label: 'Held by Hongwang' };
    case 'open':
      return viewer === 'host' ? { tone: 'warn', label: 'Check the room' } : { tone: 'info', label: 'Room check' };
    case 'proposed':
      return viewer === 'guest' ? { tone: 'warn', label: 'Your answer needed' } : { tone: 'info', label: 'Sent' };
    case 'disputed':
      return { tone: 'warn', label: 'Our team is looking' };
    case 'settled':
      return { tone: 'brand', label: 'Settled' };
  }
}

/** One paragraph on where the deposit stands and what happens next. `other` is the other side's first name. */
export function depositNote(d: DepositDto, viewer: 'guest' | 'host', other: string): string {
  const guest = viewer === 'guest';
  switch (d.status) {
    case 'held':
      return guest
        ? `After you move out, ${other} has 3 days to check the room. You see any amounts first, and the rest is back with you within 7 days.`
        : `After ${other} moves out, you have 3 days to send anything damaged or missing. If you send nothing, the whole deposit goes back.`;
    case 'open':
      return guest
        ? `${other} has until ${formatDay(d.sendBy!)} to check the room. If nothing is wrong, the whole deposit comes back to you.`
        : `Check the room by ${formatDay(d.sendBy!)}. If you send nothing, the whole deposit goes back to ${other}.`;
    case 'proposed':
      return guest
        ? `Agree or ask our team to look by ${formatDay(d.respondBy!)}. If you don’t answer, we settle it as shown.`
        : `${other} has until ${formatDay(d.respondBy!)} to agree or ask our team to look. No answer counts as agreed.`;
    case 'disputed':
      return `${guest ? 'You' : other} asked our team to look${d.dispute ? ` (${d.dispute.ref})` : ''}. We check the photos and what you both wrote, then email you both.`;
    case 'settled':
      return settledNote(d, guest, other);
  }
}

function settledNote(d: DepositDto, guest: boolean, other: string): string {
  const kept = d.kept ?? 0;
  const back = d.refunded ?? 0;
  const backText = back
    ? guest
      ? `${formatTHB(back)} is on its way back the way you paid, and should arrive within 5–10 business days.`
      : `${formatTHB(back)} went back to ${other}.`
    : 'There was nothing left to give back.';
  if (!kept) return backText;
  return guest ? `${other} keeps ${formatTHB(kept)}. ${backText}` : `You get ${formatTHB(kept)}, with no host fee. ${backText}`;
}
