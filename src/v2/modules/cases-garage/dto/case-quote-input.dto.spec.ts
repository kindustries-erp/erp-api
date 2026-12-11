import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateCaseDto, UpdateCaseDto } from './case-write.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const update = (body: unknown) =>
  pipe.transform(body, {
    type: 'body',
    metatype: UpdateCaseDto,
  } as ArgumentMetadata);
const create = (body: unknown) =>
  pipe.transform(body, {
    type: 'body',
    metatype: CreateCaseDto,
  } as ArgumentMetadata);

describe('CaseQuoteInputDto (qua quote của CreateCaseDto/UpdateCaseDto)', () => {
  it('nhận đủ nhóm báo giá khi tạo phiếu', async () => {
    const dto = await create({
      licensePlate: '51A12345',
      customerPhone: '0912345678',
      quote: {
        customerAddress: '12 Lê Lợi',
        taxCode: '0312345678',
        driverName: 'An',
        engineNumber: 'EN-1',
        odometerKm: 12000,
        previousOdometerKm: 10000,
        isInsuranceVehicle: true,
        insurerReceivableAmount: 150000,
        deductibleAmount: 50000,
        penaltyAmount: 0,
        discountRate: 10,
        discountAmount: null,
        insurerCommissionAmount: 5000,
        assessorName: 'GDV A',
        brokerCommissionAmount: 10000,
        brokerName: 'MG B',
        generalCommissionAmount: 2000,
        externalPartsCost: 30000,
        outsourceLaborCost: 20000,
      },
    });
    expect(dto.quote).toMatchObject({
      isInsuranceVehicle: true,
      discountRate: 10,
      odometerKm: 12000,
    });
  });

  it('cho null ở từng field và null cả nhóm khi sửa', async () => {
    await expect(
      update({ quote: { brokerName: null, discountAmount: null } }),
    ).resolves.toMatchObject({ quote: { brokerName: null } });
    await expect(update({ quote: null })).resolves.toMatchObject({
      quote: null,
    });
    await expect(update({})).resolves.toBeDefined();
  });

  it.each([
    ['insurerReceivableAmount', -1],
    ['discountRate', 101],
    ['discountAmount', 1.234],
    ['odometerKm', 1.5],
    ['isInsuranceVehicle', 'true'],
    ['totalPayableAmount', 1000],
    ['afterPenaltyAmount', 1000],
  ])('từ chối quote.%s = %p', async (key, value) => {
    await expect(update({ quote: { [key]: value } })).rejects.toThrow();
  });
});
