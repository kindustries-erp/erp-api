import { BusinessPartner } from '../entities/business-partner.entity';
import {
  toBusinessPartnerEntityFields,
  toBusinessPartnerResponse,
} from './business-partner.mapper';

describe('BusinessPartner mapper', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const entity = {
    id: 'id-1',
    code: 'sample',
    name: 'sample',
    displayName: 'sample',
    partnerType: 'sample',
    taxCode: 'sample',
    phone: 'sample',
    email: 'sample',
    address: 'sample',
    contactName: 'sample',
    status: 'ACTIVE',
    notes: 'sample',
    isDeleted: false,
    createdAt,
    updatedAt: createdAt,
  } as BusinessPartner;

  it('maps the entity to the response DTO without isDeleted', () => {
    expect(toBusinessPartnerResponse(entity)).toEqual({
      id: 'id-1',
      extraData: {},
      code: 'sample',
      name: 'sample',
      displayName: 'sample',
      partnerType: 'sample',
      taxCode: 'sample',
      phone: 'sample',
      email: 'sample',
      address: 'sample',
      contactName: 'sample',
      status: 'ACTIVE',
      notes: 'sample',
      createdAt,
      updatedAt: createdAt,
    });
  });

  it('converts DTO input to entity fields', () => {
    expect(
      toBusinessPartnerEntityFields({
        code: 'sample',
        name: 'sample',
        displayName: 'sample',
        partnerType: 'sample',
        taxCode: 'sample',
        phone: 'sample',
        email: 'sample',
        address: 'sample',
        contactName: 'sample',
        status: 'ACTIVE',
        notes: 'sample',
      }),
    ).toEqual({
      code: 'sample',
      name: 'sample',
      displayName: 'sample',
      partnerType: 'sample',
      taxCode: 'sample',
      phone: 'sample',
      email: 'sample',
      address: 'sample',
      contactName: 'sample',
      status: 'ACTIVE',
      notes: 'sample',
    });
  });

  it('keeps only the keys that were provided', () => {
    expect(toBusinessPartnerEntityFields({})).toEqual({});
  });
});
