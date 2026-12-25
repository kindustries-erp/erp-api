import { assertNotSelfApproval } from './approval.engine';
import { assertCanDecide } from './approval-gate.helper';
import {
  approvalInboxScopeSql,
  isAwaitingDecisionBy,
} from './approval-inbox-filter.helper';

const ACTOR = 'u-me';
const OTHER = 'u-other';

/** Nút Duyệt có cho `ACTOR` quyết định chứng từ này không (luật của lõi). */
function gateAllows(approverId: string | null, createdBy: string | null) {
  try {
    assertNotSelfApproval(ACTOR, createdBy);
    assertCanDecide(approverId, ACTOR);
    return true;
  } catch {
    return false;
  }
}

describe('approval-inbox-filter.helper', () => {
  describe('isAwaitingDecisionBy', () => {
    const ids = [null, ACTOR, OTHER];

    it.each(ids.flatMap((a) => ids.map((c) => [a, c] as const)))(
      'khớp luật nút Duyệt khi approverId=%s, createdBy=%s',
      (approverId, createdBy) => {
        expect(isAwaitingDecisionBy({ approverId, createdBy }, ACTOR)).toBe(
          gateAllows(approverId, createdBy),
        );
      },
    );

    it('chứng từ chỉ định tôi và chứng từ không chỉ định ai đều hiện', () => {
      expect(isAwaitingDecisionBy({ approverId: ACTOR }, ACTOR)).toBe(true);
      expect(isAwaitingDecisionBy({ approverId: null }, ACTOR)).toBe(true);
    });

    it('chứng từ chỉ định người khác hoặc do tôi tạo thì không hiện', () => {
      expect(isAwaitingDecisionBy({ approverId: OTHER }, ACTOR)).toBe(false);
      expect(isAwaitingDecisionBy({ createdBy: ACTOR }, ACTOR)).toBe(false);
    });

    it('loại không chỉ định người duyệt và không cấm tự duyệt thì luôn hiện', () => {
      expect(isAwaitingDecisionBy({}, ACTOR)).toBe(true);
    });
  });

  describe('approvalInboxScopeSql', () => {
    it('đủ hai cột: người duyệt là tôi hoặc trống, người tạo khác tôi', () => {
      expect(
        approvalInboxScopeSql('h', 1, {
          approverColumn: 'approver_id',
          creatorColumn: 'created_by',
        }),
      ).toBe(
        '(h.approver_id IS NULL OR h.approver_id = $1::uuid) AND ' +
          '(h.created_by IS NULL OR h.created_by <> $1::uuid)',
      );
    });

    it('không có cột nào thì không lọc', () => {
      expect(approvalInboxScopeSql('e', 2, {})).toBe('TRUE');
    });

    it('dùng đúng vị trí tham số được truyền', () => {
      expect(
        approvalInboxScopeSql('h', 3, { approverColumn: 'approver_id' }),
      ).toBe('(h.approver_id IS NULL OR h.approver_id = $3::uuid)');
    });
  });
});
