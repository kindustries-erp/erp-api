import { NetoffFlowCommandService } from './netoff-flow-command.service';

describe('NetoffFlowCommandService', () => {
  it('khai hóa đơn là loại đích cấn trừ', () => {
    const invoices = { type: 'INVOICE' };
    const service = new NetoffFlowCommandService(
      {} as never,
      {} as never,
      {} as never,
      invoices as never,
      {} as never,
      {} as never,
    );
    expect(service['targets']).toEqual([invoices]);
  });
});
