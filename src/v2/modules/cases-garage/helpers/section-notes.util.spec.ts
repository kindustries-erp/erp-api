import { BadRequestException } from '@nestjs/common';

import { mergeSectionNotes } from './section-notes.util';

describe('mergeSectionNotes', () => {
  it('ghi đè, thêm mới, chuỗi rỗng hoặc null xóa key', () => {
    expect(
      mergeSectionNotes(
        { INTERIOR: 'cũ', BELONGINGS: 'ví' },
        { INTERIOR: '  mới ', BELONGINGS: '', ENGINE_BAY: 'rò dầu' },
      ),
    ).toEqual({ INTERIOR: 'mới', ENGINE_BAY: 'rò dầu' });
    expect(mergeSectionNotes({ A: 'x' }, { A: null })).toEqual({});
    expect(mergeSectionNotes(null, undefined)).toEqual({});
  });

  it('key sai định dạng hoặc giá trị không phải chuỗi thì 400', () => {
    expect(() => mergeSectionNotes({}, { 'bad key': 'x' })).toThrow(
      BadRequestException,
    );
    expect(() => mergeSectionNotes({}, { __proto__X: 'x' })).toThrow(
      BadRequestException,
    );
    expect(() => mergeSectionNotes({}, { INTERIOR: 1 })).toThrow(
      BadRequestException,
    );
    expect(() => mergeSectionNotes({}, { INTERIOR: 'x'.repeat(1001) })).toThrow(
      BadRequestException,
    );
  });
});
