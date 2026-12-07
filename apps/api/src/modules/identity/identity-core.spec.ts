import { accountSummary, hashDocumentNumber, identityChecks, nameMatches, toStatusDto, type KycSubmissionRow } from './identity-core';

describe('identity checks', () => {
  it('hashes document numbers per secret and type', () => {
    const a = hashDocumentNumber('secret-1', 'passport', 'AA1234567');
    expect(a).toBe(hashDocumentNumber('secret-1', 'passport', 'AA1234567'));
    expect(a).not.toBe(hashDocumentNumber('secret-2', 'passport', 'AA1234567'));
    expect(a).not.toBe(hashDocumentNumber('secret-1', 'national_id', 'AA1234567'));
    expect(a).not.toContain('1234567');
  });

  it('matches the account name inside the name on the document', () => {
    expect(nameMatches('MR. ARTHIT THONGDEE', 'Arthit', 'Thongdee')).toBe(true);
    expect(nameMatches('Arthit Somchai Thongdee', 'Arthit', 'Thongdee')).toBe(true);
    expect(nameMatches('José Núñez', 'Jose', 'Nunez')).toBe(true);
    expect(nameMatches('Arthit Thong', 'Arthit', 'Thongdee')).toBe(false);
    expect(nameMatches('Arthit', 'Arthit', '')).toBe(true);
  });

  it('lists the checks from design D1', () => {
    const checks = (over: Partial<Parameters<typeof identityChecks>[0]> = {}) =>
      identityChecks({
        documentType: 'national_id',
        legalName: 'Arthit Thongdee',
        expiresOn: '2031-03-01',
        account: { firstName: 'Arthit', lastName: 'Thongdee' },
        today: '2026-12-06',
        sameDocument: [],
        ...over,
      });
    expect(checks()).toEqual([
      { tone: 'ok', label: 'Name on ID matches the account' },
      { tone: 'ok', label: 'Not expired (valid until Mar 2031)' },
      { tone: 'ok', label: 'Not used on another account' },
      { tone: 'warn', label: 'Compare the selfie with the ID photo yourself' },
    ]);
    const bad = checks({ documentType: 'passport', legalName: 'Somchai R', expiresOn: '2026-12-06', sameDocument: [{ name: 'Ben K.', suspended: false }, { name: 'Jay P.', suspended: true }] });
    expect(bad.map((c) => c.tone)).toEqual(['warn', 'bad', 'bad', 'warn']);
    expect(bad[2]!.label).toBe('Same passport number was used on a suspended account (Jay P.)');
    expect(checks({ sameDocument: [{ name: 'Ben K.', suspended: false }] })[2]).toEqual({ tone: 'warn', label: 'Same ID number is on another account (Ben K.)' });
  });

  it('summarises the account', () => {
    const now = new Date('2026-12-06T05:00:00Z');
    expect(accountSummary(new Date('2026-12-09T03:00:00Z'), ['draft'], true, now)).toBe('Joined Dec 9 · 1 draft listing · Phone verified');
    expect(accountSummary(new Date('2025-11-20T03:00:00Z'), ['in_review', 'published', 'published'], false, now)).toBe(
      'Joined Nov 20, 2025 · 2 live listings · 1 listing waiting for review · Phone not verified',
    );
    expect(accountSummary(new Date('2026-01-02T03:00:00Z'), [], true, now)).toBe('Joined Jan 2 · No listings yet · Phone verified');
  });

  it('tells the host where they stand, hiding fraud notes and blocking retries after fraud', () => {
    const row = (over: Partial<KycSubmissionRow>) =>
      ({ id: 's1', documentType: 'passport', status: 'pending', createdAt: new Date(), reviewedAt: null, rejectReason: null, reviewerMessage: null, ...over }) as KycSubmissionRow;
    expect(toStatusDto('none', undefined)).toEqual({ kycStatus: 'none', latest: null, canSubmit: true });
    expect(toStatusDto('pending', row({})).canSubmit).toBe(false);
    const retake = toStatusDto('rejected', row({ status: 'rejected', rejectReason: 'blurry', reviewerMessage: 'Too dark' }));
    expect(retake).toMatchObject({ canSubmit: true, latest: { rejectReason: 'A photo was blurry or cropped.', message: 'Too dark' } });
    expect(toStatusDto('rejected', row({ status: 'rejected', rejectReason: 'fraud', reviewerMessage: 'Same face as Jay P.' }))).toMatchObject({ canSubmit: false, latest: { message: null } });
    expect(toStatusDto('verified', row({ status: 'approved' })).canSubmit).toBe(false);
  });
});
