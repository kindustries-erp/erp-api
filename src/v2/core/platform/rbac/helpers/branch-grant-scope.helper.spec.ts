import {
  mergePermissionGrants,
  resolveBranchScope,
  resolveRouteBranchScope,
  normalizeGrantConditions,
} from './branch-grant-scope.helper';

const DT = 'dt-id';
const PQ = 'pq-id';
const g = (resource: string, action: string, branchIds?: string[]) => ({
  resource,
  action,
  conditions: branchIds ? { branchIds } : null,
});

describe('branch-grant-scope', () => {
  it('quyền không có điều kiện là toàn công ty', () => {
    expect(
      resolveBranchScope([g('invoices', 'read')], 'invoices', 'read'),
    ).toEqual({ restricted: false, branchIds: [] });
  });

  it('quyền có branchIds thì giới hạn đúng các chi nhánh đó', () => {
    expect(
      resolveBranchScope([g('invoices', 'read', [DT])], 'invoices', 'read'),
    ).toEqual({ restricted: true, branchIds: [DT] });
  });

  it('có thêm quyền khớp không giới hạn (super admin) thì toàn công ty', () => {
    const scope = resolveBranchScope(
      [g('invoices', 'read', [DT]), g('*', '*')],
      'invoices',
      'read',
    );
    expect(scope.restricted).toBe(false);
  });

  it('hai quyền giới hạn khác chi nhánh thì hợp lại', () => {
    const scope = resolveBranchScope(
      [g('invoices', 'read', [DT]), g('invoices', '*', [PQ])],
      'invoices',
      'read',
    );
    expect(scope).toEqual({ restricted: true, branchIds: [DT, PQ] });
  });

  it('route AND: giao phạm vi; route OR: chỉ tính quyền đang có', () => {
    const grants = [
      g('invoices', 'read', [DT, PQ]),
      g('invoice_debts', 'read', [DT]),
    ];
    expect(
      resolveRouteBranchScope(grants, [
        { resource: 'invoices', action: 'read' },
        { resource: 'invoice_debts', action: 'read' },
      ]),
    ).toEqual({ restricted: true, branchIds: [DT] });
    expect(
      resolveRouteBranchScope(
        grants,
        [],
        [
          { resource: 'invoice_debts', action: 'read' },
          { resource: 'journal_entries', action: 'read' },
        ],
      ),
    ).toEqual({ restricted: true, branchIds: [DT] });
  });

  it('gộp quyền trùng: không giới hạn thắng, còn lại hợp chi nhánh', () => {
    const merged = mergePermissionGrants([
      g('invoices', 'read', [DT]),
      g('invoices', 'read', [PQ]),
      g('employees', 'read', [DT]),
      g('employees', 'read'),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].conditions).toEqual({ branchIds: [DT, PQ] });
    expect(merged[1].conditions).toBeNull();
  });
});

describe('normalizeGrantConditions', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('null, object rỗng và branchIds rỗng đều thành null (không giới hạn)', () => {
    expect(normalizeGrantConditions(null)).toBeNull();
    expect(normalizeGrantConditions({})).toBeNull();
    expect(normalizeGrantConditions({ branchIds: [] })).toBeNull();
  });

  it('khử trùng branchIds và giữ khóa khác', () => {
    expect(normalizeGrantConditions({ branchIds: [ID, ID], x: 1 })).toEqual({
      branchIds: [ID],
      x: 1,
    });
  });

  it('branchIds sai kiểu thì ném lỗi thay vì lưu thành quyền không giới hạn', () => {
    expect(() => normalizeGrantConditions({ branchIds: ID })).toThrow(
      TypeError,
    );
    expect(() => normalizeGrantConditions({ branchIds: ['abc'] })).toThrow(
      TypeError,
    );
    expect(() => normalizeGrantConditions('x')).toThrow(TypeError);
  });
});
