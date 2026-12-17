import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export interface GarageCustomerVehicle {
  licensePlate: string;
  vehicleBrandName: string | null;
  vehicleModelName: string | null;
  receptionCount: number;
  caseCount: number;
  lastVisitAt: string | null;
}

/**
 * Xe của khách garage: gom biển số từ phiếu tiếp nhận và phiếu dịch vụ đã gắn `customer_id`.
 * Hãng, dòng xe lấy theo lần đến gần nhất.
 */
@Injectable()
export class GarageCustomerVehiclesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async findByCustomer(customerId: string): Promise<GarageCustomerVehicle[]> {
    const rows = (await this.dataSource.query(
      `
      WITH visits AS (
        SELECT upper(trim(r.license_plate)) AS plate, r.vehicle_brand_name AS brand,
               r.vehicle_model_name AS model, r.created_at AS at, 'R' AS kind
          FROM vehicle_receptions_garage r
         WHERE r.customer_id = $1 AND r.is_deleted = false
        UNION ALL
        SELECT upper(trim(c.license_plate)), c.vehicle_brand_name, c.vehicle_model_name,
               COALESCE(c.received_at, c.issued_at, c.created_at), 'C'
          FROM cases_garage c
         WHERE c.customer_id = $1 AND c.is_deleted = false AND c.external_deleted_at IS NULL
      )
      SELECT plate AS "licensePlate",
             (array_agg(brand ORDER BY at DESC) FILTER (WHERE brand IS NOT NULL))[1] AS "vehicleBrandName",
             (array_agg(model ORDER BY at DESC) FILTER (WHERE model IS NOT NULL))[1] AS "vehicleModelName",
             count(*) FILTER (WHERE kind = 'R')::int AS "receptionCount",
             count(*) FILTER (WHERE kind = 'C')::int AS "caseCount",
             max(at) AS "lastVisitAt"
        FROM visits
       WHERE plate <> ''
       GROUP BY plate
       ORDER BY max(at) DESC NULLS LAST
      `,
      [customerId],
    )) as GarageCustomerVehicle[];
    return rows;
  }
}
