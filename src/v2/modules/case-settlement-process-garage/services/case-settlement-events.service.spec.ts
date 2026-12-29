import { CaseSettlementEventsService } from './case-settlement-events.service';

it('chia sự kiện về đúng nơi nhận, bỏ qua hóa đơn cấn khoản nợ', async () => {
  const vouchers = { publish: jest.fn(() => Promise.resolve()) };
  const netoff = { publish: jest.fn(() => Promise.resolve()) };
  const service = new CaseSettlementEventsService(
    vouchers as never,
    netoff as never,
  );
  const voucher = { type: 'GARAGE_VOUCHER_CHANGED', documentId: 'v' };
  const cash = { type: 'NETOFF_ALLOCATED', documentType: 'CASHFLOW' };
  const invoice = { type: 'NETOFF_ALLOCATED', documentType: 'INVOICE' };
  await service.publish([voucher, invoice, cash] as never);
  expect(vouchers.publish).toHaveBeenCalledWith([voucher]);
  expect(netoff.publish).toHaveBeenCalledWith([cash]);
  await service.publish([invoice] as never);
  expect(netoff.publish).toHaveBeenCalledTimes(1);
  expect(vouchers.publish).toHaveBeenCalledTimes(1);
});
