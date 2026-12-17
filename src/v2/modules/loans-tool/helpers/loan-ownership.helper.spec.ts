import { ForbiddenException } from '@nestjs/common';
import {
  assertLoanOwnership,
  requireAuthenticatedUserId,
} from './loan-ownership.helper';
import { LoanEntity } from '../entities';

describe('loan-ownership.helper', () => {
  describe('requireAuthenticatedUserId', () => {
    it('trả về userId hợp lệ sau khi trim', () => {
      expect(requireAuthenticatedUserId(' user-1 ')).toBe('user-1');
    });

    it('ném ForbiddenException nếu thiếu userId hoặc rỗng', () => {
      expect(() => requireAuthenticatedUserId(undefined)).toThrow(
        ForbiddenException,
      );
      expect(() => requireAuthenticatedUserId('')).toThrow(ForbiddenException);
      expect(() => requireAuthenticatedUserId('   ')).toThrow(
        ForbiddenException,
      );
    });
  });

  describe('assertLoanOwnership', () => {
    const ownedLoan = {
      id: 'loan-1',
      createdBy: 'user-owner',
    } as LoanEntity;

    it('không ném lỗi nếu đúng chủ sở hữu', () => {
      expect(() => assertLoanOwnership(ownedLoan, 'user-owner')).not.toThrow();
    });

    it('ném ForbiddenException nếu khác chủ sở hữu (kể cả admin)', () => {
      expect(() => assertLoanOwnership(ownedLoan, 'user-admin')).toThrow(
        ForbiddenException,
      );
    });

    it('ném ForbiddenException nếu thiếu userId', () => {
      expect(() => assertLoanOwnership(ownedLoan, undefined)).toThrow(
        ForbiddenException,
      );
    });

    it('ném ForbiddenException nếu bản ghi không có createdBy (null/empty)', () => {
      const orphanLoan = { id: 'loan-2', createdBy: null } as LoanEntity;
      expect(() => assertLoanOwnership(orphanLoan, 'user-owner')).toThrow(
        ForbiddenException,
      );
    });
  });
});
