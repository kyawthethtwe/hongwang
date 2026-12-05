import { messageRowToDto, visibleBody } from './messages-sql';

describe('what a viewer reads', () => {
  const row = {
    id: 'm1',
    threadId: 't1',
    senderId: 'guest',
    body: 'Call 081 234 5678',
    bodyMasked: 'Call [hidden]',
    hasMaskedContact: true,
    createdAt: new Date('2026-12-01T03:00:00.000Z'),
  };

  it('is the masked copy until unlocked, for sender and recipient alike', () => {
    expect(messageRowToDto(row, 'guest', false)).toMatchObject({ body: 'Call [hidden]', mine: true, masked: true });
    expect(messageRowToDto(row, 'host', false)).toMatchObject({ body: 'Call [hidden]', mine: false, masked: true });
    expect(messageRowToDto(row, 'host', true)).toMatchObject({ body: 'Call 081 234 5678', masked: false });
    expect(visibleBody(row, true)).toBe('Call 081 234 5678');
  });
});
