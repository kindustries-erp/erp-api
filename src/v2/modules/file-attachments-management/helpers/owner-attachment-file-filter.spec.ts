import { BadRequestException } from '@nestjs/common';

import { ownerAttachmentFileFilter } from './owner-attachment-file-filter';

const run = (name: string) => {
  const cb = jest.fn();
  ownerAttachmentFileFilter(null, { originalname: name }, cb);
  return cb.mock.calls[0] as [Error | null, boolean];
};

describe('ownerAttachmentFileFilter', () => {
  it('nhận đuôi trong chính sách lưu trữ, không phân biệt hoa thường', () => {
    expect(run('a.pdf')).toEqual([null, true]);
    expect(run('b.JPG')).toEqual([null, true]);
  });

  it('chặn đuôi lạ hoặc thiếu đuôi bằng 400', () => {
    const [err, ok] = run('c.exe');
    expect(ok).toBe(false);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(run('README')[1]).toBe(false);
  });
});
