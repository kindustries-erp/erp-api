import { BadRequestException } from '@nestjs/common';
import { parseBranchHeader } from './current-branch-id.decorator';

describe('parseBranchHeader', () => {
  const id = '3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b';

  it('trả undefined khi không gửi hoặc chuỗi rỗng', () => {
    expect(parseBranchHeader(undefined)).toBeUndefined();
    expect(parseBranchHeader('')).toBeUndefined();
    expect(parseBranchHeader('   ')).toBeUndefined();
  });

  it('trả UUID hợp lệ (cắt khoảng trắng, lấy phần tử đầu nếu mảng)', () => {
    expect(parseBranchHeader(` ${id} `)).toBe(id);
    expect(parseBranchHeader([id, 'x'])).toBe(id);
  });

  it('ném 400 khi không phải UUID (ví dụ mã KGara cũ)', () => {
    expect(() => parseBranchHeader('CN-01')).toThrow(BadRequestException);
  });
});
