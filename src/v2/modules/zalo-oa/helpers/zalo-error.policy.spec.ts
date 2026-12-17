import { decideZaloError } from './zalo-error.policy';

describe('decideZaloError (plan 4.6)', () => {
  it.each([
    [-133, 'RESCHEDULE_NEXT_DAY'],
    [-144, 'RESCHEDULE_NEXT_DAY'],
    [-147, 'RESCHEDULE_NEXT_DAY'],
    [-1471, 'RESCHEDULE_NEXT_DAY'],
    [-1472, 'RESCHEDULE_NEXT_DAY'],
    [-1441, 'STOP_CAMPAIGN_MONTH'],
    [-108, 'FAIL'],
    [-118, 'FAIL'],
    [-139, 'FAIL_OPT_OUT'],
    [-141, 'FAIL_OPT_OUT'],
    [-100, 'RETRY'],
    [-99999, 'FAIL'],
  ])('mã %i → %s', (code, action) => {
    expect(decideZaloError(code).action).toBe(action);
  });

  it.each([
    [-115, 'BALANCE'],
    [-137, 'BALANCE'],
    [-120, 'CONFIG'],
    [-135, 'CONFIG'],
    [-136, 'CONFIG'],
    [-131, 'TEMPLATE'],
    [-1122, 'TEMPLATE'],
  ])('mã %i dừng lô và báo admin (%s)', (code, alert) => {
    expect(decideZaloError(code)).toEqual({ action: 'STOP_BATCH', alert });
  });

  it('-1351: OA bị chặn, dừng toàn bộ', () => {
    expect(decideZaloError(-1351)).toEqual({
      action: 'STOP_ALL',
      alert: 'OA_BLOCKED',
    });
  });

  it('-124: lỗi token', () => {
    expect(decideZaloError(-124)).toEqual({
      action: 'TOKEN_INVALID',
      alert: 'TOKEN',
    });
  });
});
