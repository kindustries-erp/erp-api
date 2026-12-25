import type {
  PostingDefaults,
  PostingEntryRecord,
  PostingIssueCode,
} from '../contracts/posting-flow-core.contract';
import {
  isBalanced,
  touchesParentAccount,
  touchesSplitAccount,
} from './posting.engine';

export type PostingRefusal = [code: PostingIssueCode, message: string];

/** Lý do chưa duyệt được xét trên chính bút toán (chưa xét chứng từ nguồn); null khi đạt. */
export function entryRefusal(
  entry: PostingEntryRecord,
  defaults: PostingDefaults,
): PostingRefusal | null {
  if (entry.status !== 'PENDING') {
    return ['NOT_PENDING', 'Bút toán không ở trạng thái chờ duyệt.'];
  }
  if (!isBalanced(entry.lines)) {
    return ['UNBALANCED', 'Bút toán chưa cân Nợ Có.'];
  }
  if (entry.lines.some((l) => defaults.tempAccountIds.includes(l.accountId))) {
    return [
      'TEMP_ACCOUNT',
      'Còn tài khoản tạm, hãy chọn tài khoản trước khi duyệt.',
    ];
  }
  if (touchesSplitAccount(entry.lines, defaults)) {
    return [
      'CHILD_ACCOUNT_MISSING',
      'Còn dòng ở tài khoản đã tách theo chi nhánh và hóa đơn, hãy bổ sung chi nhánh, lựa chọn hóa đơn hoặc sinh tài khoản con.',
    ];
  }
  if (touchesParentAccount(entry.lines, defaults)) {
    return [
      'PARENT_ACCOUNT',
      'Còn dòng ở tài khoản tổng hợp, hãy chọn tài khoản chi tiết trước khi duyệt.',
    ];
  }
  return null;
}

/** Bút toán cặp đã ghi sổ thì không bỏ riêng cái còn lại: hai sổ sẽ lệch nhau. */
export const PAIR_POSTED_MESSAGE =
  'Bút toán cặp ở sổ còn lại đã ghi sổ, hãy hủy bút toán đó trước.';
