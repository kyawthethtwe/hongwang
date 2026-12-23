import { describe, expect, it } from 'vitest';
import { isValidIdCardNumber, normalizeDocumentNumber, submitIdentityInputSchema } from './schemas/identity';

const base = { legalName: 'Arthit Thongdee', expiresOn: '2031-05-01', frontKey: 'kyc/u/front/a.png', selfieKey: 'kyc/u/selfie/c.png' };
const issues = (v: object) => submitIdentityInputSchema.safeParse(v).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('identity checks contract', () => {
  it('validates the ID card check digit', () => {
    expect(isValidIdCardNumber('1103702071811')).toBe(true);
    expect(isValidIdCardNumber('1103702071812')).toBe(false);
    expect(isValidIdCardNumber('110370207181')).toBe(false);
    expect(normalizeDocumentNumber(' 1-1037-02071-81-1 ')).toBe('1103702071811');
  });

  it('needs the back of an ID card, and a valid number for each document', () => {
    expect(issues({ ...base, documentType: 'national_id', documentNumber: '1-1037-02071-81-1', backKey: 'kyc/u/back/b.png' })).toEqual([]);
    expect(issues({ ...base, documentType: 'national_id', documentNumber: '1103702071811' })).toEqual(['backKey']);
    expect(issues({ ...base, documentType: 'national_id', documentNumber: '1234', backKey: 'b' })).toEqual(['documentNumber']);
    expect(issues({ ...base, documentType: 'passport', documentNumber: 'aa 1234567', backKey: '' })).toEqual([]);
    expect(issues({ ...base, documentType: 'passport', documentNumber: 'A1' })).toEqual(['documentNumber']);
    expect(issues({ ...base, documentType: 'passport', documentNumber: 'AA1234567', expiresOn: '', frontKey: '' })).toEqual(['expiresOn', 'frontKey']);
  });
});
