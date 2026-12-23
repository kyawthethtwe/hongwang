import { describe, expect, it } from 'vitest';
import {
  nextRentStep,
  rentEndsOn,
  rentForDays,
  rentHostPayout,
  rentNoticeOn,
  rentPayBy,
  rentPayoutReleaseAt,
  rentReminderOn,
  rentTermination,
  type RentMonthState,
} from './rent';

// Daniel's month 2 (design E3): Feb 15 – Mar 15, 2027, ฿18,000.
const month2: RentMonthState = {
  seq: 2,
  dueOn: '2027-02-15',
  periodEnd: '2027-03-15',
  status: 'due',
  noticeSent: false,
  autopay: true,
  chargeTried: false,
  chargeFailed: false,
  reminderSent: false,
};

describe('rent dates', () => {
  it('counts from the due day', () => {
    expect(rentNoticeOn('2027-02-15')).toBe('2027-02-08');
    expect(rentReminderOn('2027-02-15')).toBe('2027-02-20');
    expect(rentPayBy('2027-02-15', '2027-03-15')).toBe('2027-02-21');
    expect(rentEndsOn('2027-02-15', '2027-03-15')).toBe('2027-02-22');
  });
});

describe('nextRentStep', () => {
  it('sends the notice 7 days before, then waits for the due day', () => {
    expect(nextRentStep(month2, '2027-02-07')).toBeNull();
    expect(nextRentStep(month2, '2027-02-08')).toBe('notice');
    expect(nextRentStep({ ...month2, noticeSent: true }, '2027-02-10')).toBeNull();
  });

  it('charges a saved card on the due day, or demands at the end of it', () => {
    const noticed = { ...month2, noticeSent: true };
    expect(nextRentStep(noticed, '2027-02-15')).toBe('charge');
    expect(nextRentStep({ ...noticed, chargeTried: true, chargeFailed: true }, '2027-02-15')).toBe('demand');
    expect(nextRentStep({ ...noticed, autopay: false }, '2027-02-15')).toBeNull();
    expect(nextRentStep({ ...noticed, autopay: false }, '2027-02-16')).toBe('demand');
  });

  it('skips a missed notice once the month has started', () => {
    expect(nextRentStep({ ...month2, autopay: false }, '2027-02-15')).toBeNull();
  });

  it('takes a last month shorter than 7 days off the deposit on move-out day', () => {
    // The guest gave notice and leaves on Feb 18.
    const last = { ...month2, periodEnd: '2027-02-18', noticeSent: true, autopay: false };
    expect(rentEndsOn(last.dueOn, last.periodEnd)).toBe('2027-02-18');
    expect(rentPayBy(last.dueOn, last.periodEnd)).toBe('2027-02-17');
    expect(nextRentStep(last, '2027-02-16')).toBe('demand');
    expect(nextRentStep({ ...last, status: 'late' }, '2027-02-17')).toBeNull();
    expect(nextRentStep({ ...last, status: 'late' }, '2027-02-18')).toBe('terminate');
    expect(nextRentStep(last, '2027-02-18')).toBe('terminate');
  });

  it('reminds on day 5 and ends the stay on day 7', () => {
    const late = { ...month2, status: 'late' as const, noticeSent: true, chargeTried: true };
    expect(nextRentStep(late, '2027-02-19')).toBeNull();
    expect(nextRentStep(late, '2027-02-20')).toBe('reminder');
    expect(nextRentStep({ ...late, reminderSent: true }, '2027-02-21')).toBeNull();
    expect(nextRentStep({ ...late, reminderSent: true }, '2027-02-22')).toBe('terminate');
    expect(nextRentStep(late, '2027-02-23')).toBe('terminate');
  });

  it('does nothing for month 1 or a month that is settled', () => {
    expect(nextRentStep({ ...month2, seq: 1 }, '2027-02-16')).toBeNull();
    for (const status of ['paid', 'terminated', 'void'] as const) {
      expect(nextRentStep({ ...month2, status }, '2027-02-23')).toBeNull();
    }
  });
});

describe('rent for the days stayed', () => {
  it('prorates by the days in that month, to the baht', () => {
    expect(rentForDays(1_800_000, '2027-02-15', '2027-03-15', 7)).toBe(450_000);
    expect(rentForDays(1_800_000, '2027-03-15', '2027-04-15', 7)).toBe(406_500); // 18,000 × 7 ÷ 31 = 4,064.52
    expect(rentForDays(1_800_000, '2027-02-15', '2027-03-15', 40)).toBe(1_800_000);
  });

  it('takes the days from the deposit and pays the host less 5%', () => {
    const t = rentTermination({ start: '2027-02-15', end: '2027-03-15', amount: 1_800_000 }, '2027-02-22', 3_600_000);
    expect(t).toEqual({ endsOn: '2027-02-22', daysStayed: 7, rentOwed: 450_000, fromDeposit: 450_000, stillOwed: 0, hostPayout: 427_500 });
  });

  it('records what the deposit doesn’t cover', () => {
    const none = rentTermination({ start: '2027-02-15', end: '2027-03-15', amount: 1_800_000 }, '2027-02-22', 0);
    expect(none).toMatchObject({ fromDeposit: 0, stillOwed: 450_000, hostPayout: 0 });
    const some = rentTermination({ start: '2027-02-15', end: '2027-03-15', amount: 1_800_000 }, '2027-02-22', 200_000);
    expect(some).toMatchObject({ fromDeposit: 200_000, stillOwed: 250_000, hostPayout: 190_000 });
  });

  it('pays the host rent less 5%', () => {
    expect(rentHostPayout(1_800_000)).toBe(1_710_000);
  });
});

describe('rentPayoutReleaseAt', () => {
  it('releases on the due day, or when paid if later', () => {
    const due = new Date('2027-02-14T17:00:00Z'); // Feb 15, 00:00 Bangkok
    expect(rentPayoutReleaseAt('2027-02-15', new Date('2027-02-10T03:00:00Z'))).toEqual(due);
    const late = new Date('2027-02-18T05:00:00Z');
    expect(rentPayoutReleaseAt('2027-02-15', late)).toEqual(late);
  });
});
