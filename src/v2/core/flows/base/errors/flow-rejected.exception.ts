import { BadRequestException } from '@nestjs/common';

import type { FlowIssue } from '../contracts/flow.contract';

/** Số lỗi nêu trong `message`; danh sách đủ nằm ở `issues`. */
const MAX_MESSAGES = 3;

function summarize(issues: FlowIssue[]): string {
  const errors = issues.filter((i) => i.severity === 'error');
  const shown = errors.slice(0, MAX_MESSAGES).map((i) => i.message);
  const rest = errors.length - shown.length;
  return shown.join('; ') + (rest > 0 ? ` (và ${rest} lỗi khác)` : '');
}

/** Lệnh bị chặn vì có lỗi nghiệp vụ: HTTP 400, body `{ message, issues }`. */
export class FlowRejectedException extends BadRequestException {
  constructor(readonly issues: FlowIssue[]) {
    super({ message: summarize(issues), issues });
  }
}
