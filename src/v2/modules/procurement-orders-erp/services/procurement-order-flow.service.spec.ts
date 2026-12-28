import { ProcurementOrderFlowService } from './procurement-order-flow.service';

const setup = () => {
  const manager = {};
  const command = {
    createDraft: jest.fn().mockResolvedValue({ id: 'o9' }),
    updateHeader: jest.fn(),
    replaceDraftLines: jest.fn(),
    transition: jest.fn().mockResolvedValue({ id: 'o9' }),
  };
  const service = new ProcurementOrderFlowService(
    { transaction: (work: (m: unknown) => unknown) => work(manager) } as never,
    {} as never,
    command as never,
  );
  return { manager, command, service };
};
const input = { header: { note: 'x' }, lines: [] } as never;
const actor = { id: 'u' } as never;

describe('ProcurementOrderFlowService', () => {
  it('tạo mới rồi gửi duyệt trong cùng transaction', async () => {
    const t = setup();
    await t.service.saveAndSubmit(null, input, actor, 'boss');
    expect(t.command.createDraft).toHaveBeenCalledWith(
      actor,
      { note: 'x' },
      [],
      t.manager,
    );
    expect(t.command.transition).toHaveBeenCalledWith(
      'o9',
      'submit',
      actor,
      undefined,
      'boss',
      t.manager,
    );
  });

  it('đơn đã có thì cập nhật, không tạo thêm', async () => {
    const t = setup();
    await t.service.saveAndSubmit('o1', input, actor, null);
    expect(t.command.createDraft).not.toHaveBeenCalled();
    expect(t.command.replaceDraftLines).toHaveBeenCalledWith(
      'o1',
      [],
      t.manager,
    );
  });
});
