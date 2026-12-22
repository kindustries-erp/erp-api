import { ConflictException, NotFoundException } from '@nestjs/common';
import { DeepPartial, FindOptionsWhere, Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  assertValidExtraData,
  mergeExtraData,
} from '../../base/helpers/extra-data.util';
import { BranchInput, BranchReferencePort } from '../contracts/branch.contract';
import { BaseBranchEntity } from '../entities/base-branch.entity';

/**
 * Ghi chi nhánh: tạo, sửa, xóa mềm. Xóa bị chặn (409) khi cổng tham chiếu
 * báo còn bảng đang dùng chi nhánh. Module cung cấp repository và cổng.
 */
export abstract class AbstractBranchCommandService<
  TBranch extends BaseBranchEntity,
> {
  protected abstract readonly repository: Repository<TBranch>;
  protected abstract readonly references: BranchReferencePort;

  private liveWhere(id: string): FindOptionsWhere<TBranch> {
    return { id, isDeleted: false } as unknown as FindOptionsWhere<TBranch>;
  }

  /** Chuẩn hóa `branchNo` từ body: chuỗi rỗng coi như bỏ mã (null). */
  private readBranchNo(data: BranchInput): string | null | undefined {
    if (data.branchNo === undefined) return undefined;
    // DTO đã kiểm định dạng 2 chữ số; giá trị khác chuỗi coi như bỏ mã.
    if (typeof data.branchNo !== 'string' || data.branchNo === '') return null;
    return data.branchNo;
  }

  /** 409 khi mã số đã thuộc về chi nhánh sống khác. */
  private async assertBranchNoFree(branchNo: string, exceptId?: string) {
    const holder = await this.repository.findOne({
      where: {
        branchNo,
        isDeleted: false,
      } as unknown as FindOptionsWhere<TBranch>,
    });
    if (holder && holder.id !== exceptId) {
      throw new ConflictException(
        `Mã số chi nhánh ${branchNo} đã được dùng cho chi nhánh ${holder.code}.`,
      );
    }
  }

  async create(data: BranchInput) {
    if (data.extraData !== undefined) assertValidExtraData(data.extraData);
    const branchNo = this.readBranchNo(data);
    if (branchNo) await this.assertBranchNoFree(branchNo);
    const item = this.repository.create({
      code: data.code as string,
      name: data.name as string,
      isActive: data.is_active as boolean,
      // Chỉ gửi branchNo khi client có gửi: cột DB mặc định null.
      ...(branchNo !== undefined ? { branchNo } : {}),
      // Không gửi extraData khi client bỏ trống: cột DB mặc định '{}'.
      ...(data.extraData !== undefined
        ? { extraData: data.extraData as Record<string, unknown> }
        : {}),
    } as unknown as DeepPartial<TBranch>);
    const saved = await this.repository.save(item);
    return { data: saved, message: 'Branch created successfully' };
  }

  async update(id: string, data: BranchInput) {
    const current = await this.repository.findOne({
      where: this.liveWhere(id),
    });
    // Hợp đồng cũ: PATCH bản ghi không có (hoặc đã xóa mềm) trả `data: null`, không lỗi.
    if (!current) {
      return { data: null, message: 'Branch updated successfully' };
    }

    const patch: Record<string, unknown> = {
      code: data.code,
      name: data.name,
      isActive: data.is_active,
    };
    const branchNo = this.readBranchNo(data);
    if (branchNo !== undefined && branchNo !== (current.branchNo ?? null)) {
      // Mã số đã nằm trong mã tài khoản con thì không đổi được nữa.
      if (current.branchNo && (await this.references.isBranchNoLocked(id))) {
        throw new ConflictException(
          'Chi nhánh đã có tài khoản con, không thể đổi mã số chi nhánh.',
        );
      }
      if (branchNo) await this.assertBranchNoFree(branchNo, id);
      patch.branchNo = branchNo;
    }
    if (data.extraData !== undefined) {
      assertValidExtraData(data.extraData);
      // Merge cấp 1 với dữ liệu đang lưu; chỉ ghi cột khi client gửi extraData.
      patch.extraData = mergeExtraData(
        current.extraData ?? {},
        data.extraData as Record<string, unknown>,
      );
    }
    await this.repository.update(id, patch as QueryDeepPartialEntity<TBranch>);
    const updated = await this.repository.findOne({
      where: this.liveWhere(id),
    });
    return { data: updated, message: 'Branch updated successfully' };
  }

  /** Xóa mềm: `isDeleted = true`, `isActive = false`. 409 khi còn tham chiếu. */
  async remove(id: string) {
    const current = await this.repository.findOne({
      where: this.liveWhere(id),
    });
    if (!current) throw new NotFoundException('Không tìm thấy chi nhánh.');

    const refs = await this.references.findReferences(id);
    if (refs.length > 0) {
      throw new ConflictException({
        message: 'Chi nhánh đang được sử dụng, không thể xóa.',
        references: refs,
      });
    }

    await this.repository.update(id, {
      isDeleted: true,
      isActive: false,
    } as unknown as QueryDeepPartialEntity<TBranch>);
    return { message: 'Branch deleted successfully' };
  }
}
