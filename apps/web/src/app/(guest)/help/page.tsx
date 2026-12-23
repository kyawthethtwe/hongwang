import {
  CANCELLATION_POLICY_INFO,
  DEPOSIT_GUEST_DAYS,
  DEPOSIT_HOST_DAYS,
  EXTENSION_ANSWER_TTL_MS,
  EXTENSION_ASK_DAYS,
  GUEST_SERVICE_FEE_RATE,
  HOST_CANCELLATION_FEE_RATE,
  HOST_FEE_RATE,
  MAX_STAY_MONTHS,
  MONTHLY_NOTICE_DAYS,
  MONTHLY_PAY_TTL_MS,
  PAYMENT_HOLD_TTL_MS,
  PAYOUT_RELEASE_DELAY_MS,
  RENT_GRACE_DAYS,
  RENT_NOTICE_DAYS,
  REQUEST_TTL_MS,
} from '@hongwang/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/seo/breadcrumbs';
import { percent } from '@/lib/format';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = pageMetadata({
  title: 'Help with booking, deposits and monthly rent',
  description: 'Short answers on renting a room in Bangkok with Hongwang: what you pay, how deposits work, when rent is due and how to cancel.',
  path: '/help',
});

const hours = (ms: number) => `${ms / 3_600_000} hours`;

interface Topic {
  id: string;
  title: string;
  answers: { q: string; a: React.ReactNode }[];
}

/** The first sentence answers the question by itself, so it can be quoted. Numbers come from the rules the app runs on. */
const TOPICS: Topic[] = [
  {
    id: 'about',
    title: 'About Hongwang',
    answers: [
      {
        q: 'What is Hongwang?',
        a: (
          <p>
            Hongwang is a website for renting rooms in Bangkok, by the night or by the month. The name is Thai: <span lang="th">ห้องว่าง</span> means
            “a room is free”, and you see it on signs outside buildings all over the city.
          </p>
        ),
      },
      {
        q: 'Are the rooms real?',
        a: (
          <p>
            No, this is a demo. The rooms, hosts and reviews are made up, and payments run in test mode, so you can try everything and no real money
            changes hands.
          </p>
        ),
      },
    ],
  },
  {
    id: 'booking',
    title: 'Booking and paying',
    answers: [
      {
        q: 'How do I book a room?',
        a: (
          <p>
            Choose your dates on the room’s page and reserve. The dates are held for {PAYMENT_HOLD_TTL_MS / 60_000} minutes while you pay. Some hosts
            approve each request first: they have {hours(REQUEST_TTL_MS)} to answer, and you aren’t charged unless they accept.
          </p>
        ),
      },
      {
        q: 'What does a stay cost?',
        a: (
          <p>
            You pay for the nights, the host’s cleaning fee and a service fee of {percent(GUEST_SERVICE_FEE_RATE)}. Monthly stays have no service fee.
            You see the whole price before you pay.
          </p>
        ),
      },
      { q: 'How can I pay?', a: <p>Pay by credit or debit card, or with a PromptPay QR code from any Thai banking app.</p> },
      {
        q: 'When do I get the exact address?',
        a: <p>As soon as your booking is confirmed. Until then the map shows an approximate area, to protect the host.</p>,
      },
    ],
  },
  {
    id: 'cancelling',
    title: 'Cancelling',
    answers: [
      {
        q: 'Do I get my money back if I cancel a nightly stay?',
        a: (
          <>
            <p>It depends on the room’s policy, which you see before you book:</p>
            <ul>
              {Object.values(CANCELLATION_POLICY_INFO).map((p) => (
                <li key={p.label}>
                  <strong>{p.label}:</strong> {p.summary}
                </li>
              ))}
            </ul>
            <p>With a 50% refund you also get the cleaning fee back, but not the service fee.</p>
          </>
        ),
      },
      {
        q: 'Can I cancel a monthly stay before I move in?',
        a: (
          <p>
            Yes. You get everything back until {MONTHLY_NOTICE_DAYS} days before you move in. After that you get only the deposit back, and the host
            keeps the first month’s rent.
          </p>
        ),
      },
      {
        q: 'What if the host cancels?',
        a: (
          <p>
            You get everything back, including the service fee. The host pays a fee of {percent(HOST_CANCELLATION_FEE_RATE)} of what they would have
            earned.
          </p>
        ),
      },
    ],
  },
  {
    id: 'monthly',
    title: 'Monthly stays and deposits',
    answers: [
      {
        q: 'What do I pay to move in?',
        a: (
          <p>
            The first month’s rent and the deposit. Once the host accepts, you have {hours(MONTHLY_PAY_TTL_MS)} to pay. You can stay up to{' '}
            {MAX_STAY_MONTHS} months; each host sets the shortest and longest stay.
          </p>
        ),
      },
      {
        q: 'How much is the deposit, and who holds it?',
        a: <p>The deposit is one or two months’ rent, or nothing, as the host chooses. Hongwang holds it, not the host.</p>,
      },
      {
        q: 'When do I get my deposit back?',
        a: (
          <p>
            Within 7 days of moving out. The host has {DEPOSIT_HOST_DAYS} days to ask for part of it and must
            say what for, with photos. You then have {DEPOSIT_GUEST_DAYS} days to agree or ask our team to decide.
          </p>
        ),
      },
      {
        q: 'When is the rent due?',
        a: (
          <p>
            On the day each month of your stay starts, counted from the day you moved in. We remind you {RENT_NOTICE_DAYS} days before. You can save a
            card to pay automatically, or pay each month yourself.
          </p>
        ),
      },
      {
        q: 'What happens if I don’t pay the rent?',
        a: (
          <p>
            The stay ends if the rent is still unpaid {RENT_GRACE_DAYS} days after it was due. The days you stayed are taken from your deposit. If you
            pay before then, you keep the room.
          </p>
        ),
      },
      {
        q: 'Can I leave early or stay longer?',
        a: (
          <p>
            Yes to both. To leave early, give {MONTHLY_NOTICE_DAYS} days’ notice. You can’t leave before the month you’ve already paid for ends, but
            in your last month you pay only for the days you stay. To stay longer, ask at least {EXTENSION_ASK_DAYS} days before you move out, and
            the host answers within {hours(EXTENSION_ANSWER_TTL_MS)}.
          </p>
        ),
      },
      {
        q: 'Is electricity and water included?',
        a: <p>No. You pay the host directly for both, at the rates shown on the room’s page.</p>,
      },
    ],
  },
  {
    id: 'hosting',
    title: 'Hosting',
    answers: [
      {
        q: 'What does it cost to list a room?',
        a: (
          <p>
            Listing is free. When someone stays, we keep {percent(HOST_FEE_RATE)} of the nights or the rent. We keep nothing from the deposit or the
            cleaning fee. <Link href="/host">Start hosting</Link>
          </p>
        ),
      },
      {
        q: 'When do hosts get paid?',
        a: (
          <p>
            {hours(PAYOUT_RELEASE_DELAY_MS)} after the guest checks in. For later months, on the day the rent is due, or when the guest pays if that is
            later.
          </p>
        ),
      },
    ],
  },
  {
    id: 'problems',
    title: 'If something goes wrong',
    answers: [
      {
        q: 'The room isn’t as described. What do I do?',
        a: (
          <p>
            Message the host first, then report the problem from your trip within {hours(PAYOUT_RELEASE_DELAY_MS)} of check-in. We hold the host’s
            payment while our team looks at it, and can refund some or all of your stay.
          </p>
        ),
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-3 pb-16 sm:px-10 sm:pt-5 sm:pb-20">
      <Breadcrumbs trail={[{ name: 'Help', path: '/help' }]} />
      <h1 className="m-0 mt-3 font-display text-[clamp(30px,4vw,52px)] leading-[1.12] font-medium sm:mt-5">How renting here works</h1>
      <p className="m-0 mt-3 max-w-[38em] text-ink-2 sm:mt-4 sm:text-lg">
        Short answers on booking, deposits, monthly rent and cancelling. The full rules are in the <Link href="/terms">terms</Link>.
      </p>
      <div className="mt-8 grid gap-x-16 gap-y-8 sm:mt-12 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start">
          <ul className="m-0 flex list-none flex-wrap gap-x-6 p-0 lg:flex-col">
            {TOPICS.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="inline-flex min-h-11 items-center font-medium no-underline hover:underline">
                  {t.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex max-w-[68ch] flex-col gap-12">
          {TOPICS.map((t) => (
            <section key={t.id} id={t.id} aria-labelledby={`${t.id}-title`} className="scroll-mt-6">
              <h2 id={`${t.id}-title`} className="m-0 border-b-2 border-brand pb-3 font-display text-2xl font-medium">
                {t.title}
              </h2>
              {t.answers.map(({ q, a }) => (
                <div key={q} className="pt-6 [&_li]:pl-1 [&_p]:m-0 [&_p]:mt-1.5 [&_ul]:m-0 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:marker:text-brand">
                  <h3 className="m-0 text-lg leading-snug font-semibold">{q}</h3>
                  {a}
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
