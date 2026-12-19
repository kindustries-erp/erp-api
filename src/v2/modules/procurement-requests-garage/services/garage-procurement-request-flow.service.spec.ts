import type { DataSource, EntityManager } from 'typeorm';
import { GarageProcurementRequestFlowService } from './garage-procurement-request-flow.service';

function setup() {
  const manager = {} as EntityManager;
  const dataSource = {
    transaction: jest.fn((work: (m: EntityManager) => Promise<unknown>) =>
      work(manager),
    ),
  } as unknown as DataSource;
  const command = {
    createDraft: jest.fn().mockResolvedValue({ id: 'r1' }),
    updateHeader: jest.fn().mockResolvedValue(undefined),
    replaceDraftLines: jest.fn().mockResolvedValue(undefined),
    transition: jest.fn().mockResolvedValue({ id: 'r1' }),
  };
  const flow = new GarageProcurementRequestFlowService(
    dataSource,
    {} as never,
    command as never,
  );
  return { flow, command, manager, dataSource };
}

const actor = { id: 'u1', roles: [] };
const input = { header: { requestDate: '2026-11-11' }, lines: [] } as never;

describe('GarageProcurementRequestFlowService.saveAndSubmit', () => {
  it('tạo mới: createDraft rồi submit cùng một manager trong một transaction', async () => {
    const { flow, command, manager, dataSource } = setup();
    await flow.saveAndSubmit(null, input, actor, 'ap1');
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(command.createDraft).toHaveBeenCalledWith(
      actor,
      expect.anything(),
      [],
      manager,
    );
    expect(command.transition).toHaveBeenCalledWith(
      'r1',
      'submit',
      actor,
      undefined,
      'ap1',
      manager,
    );
  });

  it('cập nhật: updateHeader + replaceDraftLines rồi submit đúng id', async () => {
    const { flow, command, manager } = setup();
    await flow.saveAndSubmit('r9', input, actor, null);
    expect(command.updateHeader).toHaveBeenCalledWith(
      'r9',
      expect.anything(),
      manager,
    );
    expect(command.replaceDraftLines).toHaveBeenCalledWith('r9', [], manager);
    expect(command.createDraft).not.toHaveBeenCalled();
    expect(command.transition).toHaveBeenCalledWith(
      'r9',
      'submit',
      actor,
      undefined,
      null,
      manager,
    );
  });

  it('submit lỗi thì lỗi nổi lên (transaction rollback)', async () => {
    const { flow, command } = setup();
    command.transition.mockRejectedValueOnce(new Error('thiếu người duyệt'));
    await expect(flow.saveAndSubmit(null, input, actor, null)).rejects.toThrow(
      'thiếu người duyệt',
    );
  });
});
