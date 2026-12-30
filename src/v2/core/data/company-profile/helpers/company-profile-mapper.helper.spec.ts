import type { BaseCompanyProfileEntity } from '../entities/base-company-profile.entity';
import {
  toCompanyProfileResponse,
  toCompanyProfileUpdateFields,
} from './company-profile-mapper.helper';

describe('company-profile-mapper.helper', () => {
  it('toCompanyProfileResponse trả về DTO camelCase chuẩn và extraData mặc định {}', () => {
    const now = new Date('2026-11-29T00:00:00Z');
    const entity = {
      id: '11111111-1111-1111-1111-111111111111',
      companyName: 'Công ty ABC',
      shortName: 'ABC',
      taxCode: '0318334886',
      address: '554 Lê Văn Lương',
      mobiPhone: '0858646566',
      email: 'info@abc.vn',
      note: null,
      logo: 'https://cdn.example/logo.png',
      documentLogo: '/api/v1/files/doc-logo',
      extraData: undefined as unknown as Record<string, unknown>,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    } as BaseCompanyProfileEntity;

    expect(toCompanyProfileResponse(entity)).toEqual({
      id: entity.id,
      companyName: 'Công ty ABC',
      shortName: 'ABC',
      taxCode: '0318334886',
      address: '554 Lê Văn Lương',
      mobiPhone: '0858646566',
      email: 'info@abc.vn',
      note: null,
      logo: 'https://cdn.example/logo.png',
      documentLogo: '/api/v1/files/doc-logo',
      extraData: {},
      createdAt: now,
      updatedAt: now,
    });
  });

  it('toCompanyProfileUpdateFields lọc undefined, trim và đổi chuỗi rỗng thành null', () => {
    const result = toCompanyProfileUpdateFields({
      companyName: '  Greenway Auto  ',
      shortName: '   ',
      taxCode: ' 0318334886 ',
      email: undefined,
      logo: '',
      documentLogo: ' /api/v1/files/doc-logo ',
    });

    expect(result).toEqual({
      companyName: 'Greenway Auto',
      shortName: null,
      taxCode: '0318334886',
      logo: null,
      documentLogo: '/api/v1/files/doc-logo',
    });
    expect('email' in result).toBe(false);
  });

  it('đổi logo web không chạm logo chứng từ, và ngược lại', () => {
    expect(toCompanyProfileUpdateFields({ logo: '/a' })).toEqual({
      logo: '/a',
    });
    expect(toCompanyProfileUpdateFields({ documentLogo: '' })).toEqual({
      documentLogo: null,
    });
  });
});
