import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfirmBankLineDto } from '../dto/debt-diagnosis-request.dto';
import { DebtDiagnosisConfirmationGarage } from '../entities/debt-diagnosis-confirmation-garage.entity';
import { DebtDiagnosisReaderService } from './debt-diagnosis-reader.service';

export interface ConfirmationActor {
  id?: string;
  name?: string;
}

/** Ghi và bỏ xác nhận "dòng tiền này đúng là của khách". Không đụng phiếu thu, công nợ hay cấn trừ. */
@Injectable()
export class DebtDiagnosisConfirmationService {
  constructor(
    @InjectRepository(DebtDiagnosisConfirmationGarage)
    private readonly repo: Repository<DebtDiagnosisConfirmationGarage>,
    private readonly reader: DebtDiagnosisReaderService,
  ) {}

  async confirm(
    dto: ConfirmBankLineDto,
    actor: ConfirmationActor,
    branchId?: string,
  ): Promise<{ id: string }> {
    const [input] = await this.reader.inputs([dto.caseId], branchId);
    if (!input) throw new NotFoundException('Không tìm thấy phiếu dịch vụ');
    const line = input.bankLines.find((l) => l.id === dto.managementId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng tiền');
    if (line.confirmation) return { id: line.confirmation.id };
    if (line.isInternal) {
      throw new BadRequestException(
        'Dòng chuyển vốn nội bộ không phải tiền của khách',
      );
    }
    if (!input.debts.some((d) => d.party === dto.party)) {
      throw new BadRequestException('Phiếu không có phần phải thu của bên này');
    }
    // Hai người bấm cùng lúc: chỉ mục duy nhất giữ một dòng, người sau nhận lại dòng đã có.
    await this.repo
      .createQueryBuilder()
      .insert()
      .values({
        caseId: dto.caseId,
        managementId: dto.managementId,
        partyType: dto.party,
        confirmedBy: actor.id ?? null,
        confirmedByName: actor.name ?? null,
      })
      .orIgnore()
      .execute();
    const saved = await this.repo.findOneOrFail({
      where: {
        caseId: dto.caseId,
        managementId: dto.managementId,
        isDeleted: false,
      },
    });
    return { id: saved.id };
  }

  async remove(
    id: string,
    actor: ConfirmationActor,
    branchId?: string,
  ): Promise<{ id: string }> {
    const row = await this.repo.findOne({ where: { id, isDeleted: false } });
    const visible = row && (await this.reader.inputs([row.caseId], branchId));
    if (!row || !visible?.length) {
      throw new NotFoundException('Không tìm thấy xác nhận');
    }
    await this.repo.update(
      { id },
      { isDeleted: true, removedBy: actor.id ?? null },
    );
    return { id };
  }
}
