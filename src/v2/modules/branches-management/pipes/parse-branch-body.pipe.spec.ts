import { BadRequestException } from '@nestjs/common';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { ParseBranchBodyPipe } from './parse-branch-body.pipe';

describe('ParseBranchBodyPipe', () => {
  const createPipe = new ParseBranchBodyPipe(CreateBranchDto);
  const updatePipe = new ParseBranchBodyPipe(UpdateBranchDto);

  describe('POST (CreateBranchDto)', () => {
    it('passes the UI payload {code,name,is_active,branchNo} unchanged', async () => {
      await expect(
        createPipe.transform({
          code: 'HN',
          name: 'Ha Noi',
          is_active: false,
          branchNo: '04',
        }),
      ).resolves.toEqual({
        code: 'HN',
        name: 'Ha Noi',
        is_active: false,
        branchNo: '04',
      });
    });

    it('drops unknown fields instead of rejecting them', async () => {
      await expect(
        createPipe.transform({
          code: 'HN',
          name: 'Ha Noi',
          branchNo: '04',
          address: 'x',
          foo: 1,
        }),
      ).resolves.toEqual({ code: 'HN', name: 'Ha Noi', branchNo: '04' });
    });

    it.each([
      ['missing code', { name: 'Ha Noi', branchNo: '04' }],
      ['missing name', { code: 'HN', branchNo: '04' }],
      ['non-string code', { code: 123, name: 'Ha Noi', branchNo: '04' }],
      ['empty code', { code: '', name: 'Ha Noi', branchNo: '04' }],
      [
        'code longer than 100',
        { code: 'x'.repeat(101), name: 'Ha Noi', branchNo: '04' },
      ],
      [
        'name longer than 255',
        { code: 'HN', name: 'x'.repeat(256), branchNo: '04' },
      ],
      [
        'non-boolean is_active',
        { code: 'HN', name: 'Ha Noi', branchNo: '04', is_active: 'abc' },
      ],
      [
        'string "true" is_active',
        { code: 'HN', name: 'Ha Noi', branchNo: '04', is_active: 'true' },
      ],
      [
        'null is_active',
        { code: 'HN', name: 'Ha Noi', branchNo: '04', is_active: null },
      ],
      ['missing branchNo', { code: 'HN', name: 'Ha Noi' }],
      ['null branchNo', { code: 'HN', name: 'Ha Noi', branchNo: null }],
      ['empty branchNo', { code: 'HN', name: 'Ha Noi', branchNo: '' }],
      ['3-digit branchNo', { code: 'HN', name: 'Ha Noi', branchNo: '123' }],
      ['non-object body', 'not-an-object'],
      ['missing body', undefined],
    ])('rejects %s with 400', async (_label, body) => {
      await expect(createPipe.transform(body)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('PATCH (UpdateBranchDto)', () => {
    it('accepts an empty body and partial fields', async () => {
      await expect(updatePipe.transform({})).resolves.toEqual({});
      await expect(updatePipe.transform({ name: 'Moi' })).resolves.toEqual({
        name: 'Moi',
      });
      await expect(
        updatePipe.transform({ is_active: false, extra: 1 }),
      ).resolves.toEqual({ is_active: false });
    });

    it.each([
      ['null name', { name: null }],
      ['empty code', { code: '' }],
      ['non-boolean is_active', { is_active: 'abc' }],
      ['null branchNo', { branchNo: null }],
      ['empty branchNo', { branchNo: '' }],
      ['1-digit branchNo', { branchNo: '7' }],
    ])('rejects %s with 400', async (_label, body) => {
      await expect(updatePipe.transform(body)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});
