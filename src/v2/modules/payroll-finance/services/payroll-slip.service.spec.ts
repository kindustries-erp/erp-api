import type { DataSource } from 'typeorm';
import type { PayrollSlip } from '../entities/payroll-slip.entity';
import type { PayrollLine } from '../payroll.types';
import type { PayrollSheetService } from './payroll-sheet.service';
import { PayrollSlipService } from './payroll-slip.service';

const line = (employeeId: string, net = 8) =>
  ({
    employeeId,
    fullName: employeeId,
    terms: {},
    attendance: {},
    items: [],
    costs: [{ branchId: 'dt', branchName: 'Đào Trí', amount: 12 }],
    result: { net, employerCost: 12, warnings: ['NO_ATTENDANCE'] },
  }) as unknown as PayrollLine;
const SENT_AT = new Date('2027-02-05T03:00:00Z');
const slip = (employeeId: string, over: Partial<PayrollSlip> = {}) =>
  ({
    id: `s-${employeeId}`,
    employeeId,
    branchId: 'dt',
    period: '2027-01-01',
    detail: line(employeeId),
    status: 'SENT',
    sentAt: SENT_AT,
    answeredAt: null,
    onPaper: false,
    reason: null,
    reply: null,
    ...over,
  }) as PayrollSlip;

function setup(lines: PayrollLine[], slips: PayrollSlip[], me: string | null) {
  const saved: Partial<PayrollSlip>[] = [];
  const m = {
    query: (text: string) =>
      Promise.resolve(
        text.includes('users_management')
          ? me
            ? [{ id: me }]
            : []
          : [{ id: 'dt', name: 'Đào Trí' }],
      ),
    find: (_e: unknown, { where }: { where: { employeeId?: unknown } }) =>
      Promise.resolve(
        typeof where.employeeId === 'string'
          ? slips.filter((s) => s.employeeId === where.employeeId)
          : slips,
      ),
    findOne: (
      _e: unknown,
      { where }: { where: { id: string; employeeId: string } },
    ) =>
      Promise.resolve(
        slips.find(
          (s) => s.id === where.id && s.employeeId === where.employeeId,
        ) ?? null,
      ),
    create: (_e: unknown, row: object) => row,
    save: (...args: unknown[]) => {
      const row = (args.length > 1 ? args[1] : args[0]) as object;
      saved.push(...[row].flat());
      return Promise.resolve(row);
    },
  };
  const service = new PayrollSlipService(
    {
      manager: m,
      transaction: (run: (x: unknown) => unknown) => run(m),
    } as unknown as DataSource,
    {
      sheet: () => Promise.resolve({ lines }),
    } as unknown as PayrollSheetService,
  );
  return { service, saved };
}
const send = { month: '2027-01', branchId: 'dt' };

describe('PayrollSlipService', () => {
  it('gửi chung: người chưa gửi và người đổi số; bỏ qua phiếu còn đúng và phiếu đang khiếu nại', async () => {
    const { service, saved } = setup(
      [line('moi'), line('doi', 9), line('dung'), line('khieunai', 9)],
      [
        slip('doi', { status: 'CONFIRMED' }),
        slip('dung', { status: 'CONFIRMED' }),
        slip('khieunai', { status: 'DISPUTED', reason: 'thiếu công' }),
      ],
      null,
    );
    expect(await service.send(send, 'u')).toEqual({ sent: 2 });
    expect(saved.map((s) => [s.employeeId, s.status])).toEqual([
      ['moi', 'SENT'],
      ['doi', 'SENT'],
    ]);
  });

  it('gửi đích danh sau khiếu nại: giữ lý do, kèm lời giải thích, xóa câu trả lời cũ', async () => {
    const { service, saved } = setup(
      [line('a')],
      [slip('a', { status: 'DISPUTED', reason: 'sai', answeredAt: SENT_AT })],
      null,
    );
    await service.send({ ...send, employeeIds: ['a'], reply: ' Đủ ' }, 'u');
    expect(saved[0]).toMatchObject({
      id: 's-a',
      status: 'SENT',
      reason: 'sai',
      reply: 'Đủ',
      answeredAt: null,
    });
    await expect(
      service.send({ ...send, employeeIds: ['la'] }, 'u'),
    ).rejects.toThrow('không nằm trong bảng lương');
  });

  it('đổi số sau khi gửi thì báo cần gửi lại và không ghi nhận ký giấy; đổi tên chi nhánh thì không', async () => {
    const renamed = { ...line('b'), costs: [] };
    const { service, saved } = setup(
      [line('a', 9), renamed],
      [slip('a'), slip('b')],
      null,
    );
    expect((await service.list('2027-01', 'dt')).map((s) => s.stale)).toEqual([
      true,
      false,
    ]);
    await expect(
      service.confirmOnPaper('2027-01', 'dt', 'a', 'u'),
    ).rejects.toThrow('gửi lại phiếu');
    await service.confirmOnPaper('2027-01', 'dt', 'b', 'u');
    expect(saved[0]).toMatchObject({
      status: 'CONFIRMED',
      onPaper: true,
      answeredBy: 'u',
    });
  });

  it('chỉ xem phiếu của mình, không thấy chi phí công ty', async () => {
    const { service } = setup([], [slip('a'), slip('b')], 'a');
    const { slips } = await service.mine('u');
    expect(slips.map((s) => s.id)).toEqual(['s-a']);
    expect(JSON.stringify(slips)).not.toMatch(/employerCost|costs|warnings/);
    expect(await setup([], [], null).service.mine('u')).toEqual({
      linked: false,
      slips: [],
    });
  });

  it('không trả lời được phiếu người khác, phiếu vừa gửi lại, phiếu đã trả lời', async () => {
    const answer = { agree: true, sentAt: SENT_AT.toISOString() };
    const { service, saved } = setup(
      [],
      [slip('a'), slip('b'), slip('c', { status: 'CONFIRMED' })],
      'a',
    );
    await expect(service.answer('s-b', 'u', answer)).rejects.toThrow(
      'Không tìm thấy',
    );
    await expect(
      service.answer('s-a', 'u', { agree: true, sentAt: '2027-02-01' }),
    ).rejects.toThrow('vừa được gửi lại');
    expect(() =>
      service.answer('s-a', 'u', { ...answer, agree: false, reason: ' ' }),
    ).toThrow('chỗ sai');
    await service.answer('s-a', 'u', {
      ...answer,
      agree: false,
      reason: 'thiếu',
    });
    expect(saved[0]).toMatchObject({ status: 'DISPUTED', reason: 'thiếu' });
    await expect(
      setup([], [slip('c', { status: 'CONFIRMED' })], 'c').service.answer(
        's-c',
        'u',
        answer,
      ),
    ).rejects.toThrow('đã trả lời');
  });
});
