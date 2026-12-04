import { ConflictException } from '@nestjs/common';

import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import {
  assertCanEditHeader,
  assertCanEditStage,
  assertTransition,
  canEditStage,
} from './reception-status.rules';

const { DRAFT, RECEIVED, DELIVERED, CANCELLED } = ReceptionStatus;

describe('reception-status.rules', () => {
  it('cho phép DRAFT → RECEIVED → DELIVERED và hủy từ DRAFT/RECEIVED', () => {
    expect(() => assertTransition(DRAFT, RECEIVED)).not.toThrow();
    expect(() => assertTransition(RECEIVED, DELIVERED)).not.toThrow();
    expect(() => assertTransition(DRAFT, CANCELLED)).not.toThrow();
    expect(() => assertTransition(RECEIVED, CANCELLED)).not.toThrow();
  });

  it('chuyển sai trạng thái thì 409', () => {
    expect(() => assertTransition(DRAFT, DELIVERED)).toThrow(ConflictException);
    expect(() => assertTransition(DELIVERED, CANCELLED)).toThrow(
      ConflictException,
    );
    expect(() => assertTransition(CANCELLED, RECEIVED)).toThrow(
      ConflictException,
    );
    expect(() => assertTransition(RECEIVED, RECEIVED)).toThrow(
      ConflictException,
    );
  });

  it('lần nhận chỉ sửa khi DRAFT, lần giao chỉ sửa khi RECEIVED', () => {
    expect(canEditStage(DRAFT, ReceptionStage.RECEPTION)).toBe(true);
    expect(canEditStage(RECEIVED, ReceptionStage.RECEPTION)).toBe(false);
    expect(canEditStage(DRAFT, ReceptionStage.DELIVERY)).toBe(false);
    expect(canEditStage(RECEIVED, ReceptionStage.DELIVERY)).toBe(true);
    expect(canEditStage(DELIVERED, ReceptionStage.DELIVERY)).toBe(false);
    expect(() =>
      assertCanEditStage(DELIVERED, ReceptionStage.DELIVERY),
    ).toThrow(ConflictException);
  });

  it('header chỉ sửa khi DRAFT hoặc RECEIVED', () => {
    expect(() => assertCanEditHeader(DRAFT)).not.toThrow();
    expect(() => assertCanEditHeader(RECEIVED)).not.toThrow();
    expect(() => assertCanEditHeader(DELIVERED)).toThrow(ConflictException);
    expect(() => assertCanEditHeader(CANCELLED)).toThrow(ConflictException);
  });
});
