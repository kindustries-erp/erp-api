import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';

type ReceptionSource = Pick<
  VehicleReceptionGarage,
  | 'id'
  | 'receptionNo'
  | 'customerId'
  | 'customerCode'
  | 'customerName'
  | 'customerPhone'
  | 'licensePlate'
  | 'vehicleBrandName'
  | 'vehicleModelName'
  | 'odometerKm'
  | 'fuelLevel'
  | 'customerRequest'
  | 'receivedAt'
>;

/** Dấu vết phiếu tiếp nhận trên RO: id, mã, số km, nhiên liệu (RO không có cột riêng). */
export const receptionExtraData = (
  r: Pick<ReceptionSource, 'id' | 'receptionNo' | 'odometerKm' | 'fuelLevel'>,
) => ({
  reception: {
    id: r.id,
    receptionNo: r.receptionNo,
    odometerKm: r.odometerKm ?? null,
    fuelLevel: r.fuelLevel ?? null,
  },
});

const text = (v: string | null | undefined) =>
  v && v.trim() ? v.trim() : undefined;

/**
 * Phiếu tiếp nhận → body tạo phiếu dịch vụ (RO): khách, xe, yêu cầu của khách, ngày nhận xe.
 * Phiếu dịch vụ không có cột số km/nhiên liệu: lưu ở `extraData.reception` cùng mã phiếu tiếp nhận.
 * Không chép hạng mục kiểm tra NG thành dòng dịch vụ.
 */
export function toCreateCaseFromReception(r: ReceptionSource): CreateCaseDto {
  const dto: CreateCaseDto = {
    licensePlate: r.licensePlate,
    vehicleBrandName: text(r.vehicleBrandName),
    vehicleModelName: text(r.vehicleModelName),
    customerId: r.customerId ?? undefined,
    customerCode: text(r.customerCode),
    customerName: text(r.customerName),
    customerPhone: text(r.customerPhone),
    requestDescription: text(r.customerRequest),
    receivedAt: r.receivedAt ? r.receivedAt.toISOString() : undefined,
    extraData: receptionExtraData(r),
  };
  return Object.fromEntries(
    Object.entries(dto).filter(([, v]) => v !== undefined),
  ) as CreateCaseDto;
}
