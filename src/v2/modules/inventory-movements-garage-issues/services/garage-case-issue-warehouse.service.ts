import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { assertSelectableWarehouse } from '@/v2/modules/warehouses-garage/helpers/garage-warehouse-lookup.helper';
import { GARAGE_ISSUE_SOURCE_CASE } from '../dto/inventory-movements-garage-issue-response.dto';
import { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import { GarageCaseStockIssueService } from './garage-case-stock-issue.service';

/**
 * Đổi kho lấy hàng của phiếu xuất sinh từ phiếu dịch vụ. Phiếu đã ghi sổ được hủy rồi lập phiếu mới lấy ở kho
 * vừa chọn, trong một transaction, nên sổ kho luôn đủ dấu vết. Trả id phiếu xuất đang hiệu lực.
 */
@Injectable()
export class GarageCaseIssueWarehouseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly caseIssues: GarageCaseStockIssueService,
  ) {}

  async change(
    issueId: string,
    warehouseId: string | null,
    actorId: string,
  ): Promise<string> {
    const { caseId, currentId } = await this.dataSource.transaction(
      async (m) => {
        const issue = await m.findOne(InventoryMovementsGarageIssue, {
          where: { id: issueId, isDeleted: false },
        });
        if (issue?.sourceType !== GARAGE_ISSUE_SOURCE_CASE || !issue.sourceId) {
          throw new BadRequestException(
            'Chỉ đổi kho theo cách này với phiếu xuất sinh từ phiếu dịch vụ. Phiếu lập tay thì sửa ở bản nháp.',
          );
        }
        // Khóa phiếu dịch vụ trước, cùng thứ tự với lệnh của phiếu, rồi mới đọc lại phiếu xuất.
        const [kase] = (await m.query(
          `SELECT "status" FROM "cases_garage" WHERE "id" = $1 FOR UPDATE`,
          [issue.sourceId],
        )) as { status: string }[];
        const live = await m.findOneOrFail(InventoryMovementsGarageIssue, {
          where: { id: issueId },
        });
        if (live.status === 'CANCELLED') {
          throw new BadRequestException(
            'Phiếu xuất đã bị thay bằng phiếu khác. Hãy tải lại phiếu dịch vụ.',
          );
        }
        if (kase?.status !== 'IN_PROGRESS') {
          throw new BadRequestException(
            'Chỉ đổi được kho khi phiếu dịch vụ đang sửa.',
          );
        }
        await assertSelectableWarehouse(m, live.branchId, warehouseId);
        const result = await this.caseIssues.syncCase(
          m,
          issue.sourceId,
          actorId,
          { warehouseId },
        );
        if (result.action === 'NONE') {
          throw new BadRequestException(
            'Phiếu dịch vụ này không tự xuất kho nên không đổi được kho lấy hàng.',
          );
        }
        // Phiếu đang ghi sổ mà kho mới không đủ hàng: giữ nguyên phiếu cũ, không âm thầm đưa về nháp.
        if (live.status === 'POSTED' && result.issue?.status !== 'POSTED') {
          throw new BadRequestException(
            'Kho đã chọn không đủ hàng cho phiếu xuất này. Hãy điều chuyển hàng tới kho đó trước, hoặc chọn kho khác.',
          );
        }
        return {
          caseId: issue.sourceId,
          currentId: result.issue?.id ?? issueId,
        };
      },
    );
    await this.caseIssues.publishChanged(caseId, actorId);
    return currentId;
  }
}
