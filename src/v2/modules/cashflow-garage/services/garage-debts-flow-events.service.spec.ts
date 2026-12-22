import { GarageDebtsFlowEventsService } from './garage-debts-flow-events.service';

describe('GarageDebtsFlowEventsService', () => {
  it('không có phụ thuộc và không làm gì sau commit', async () => {
    expect(GarageDebtsFlowEventsService.length).toBe(0);
    await expect(
      new GarageDebtsFlowEventsService().publish([
        {
          type: 'GARAGE_VOUCHER_CHANGED',
          documentType: 'X',
          documentId: 'v1',
          payload: { caseIds: ['a'] },
        },
      ]),
    ).resolves.toBeUndefined();
  });
});
