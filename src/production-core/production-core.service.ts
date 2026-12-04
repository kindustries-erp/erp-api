import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  DeepPartial,
  EntityManager,
  ILike,
  In,
  Repository,
  Between,
  MoreThanOrEqual,
  LessThanOrEqual,
} from 'typeorm';
import { ErpBom } from '../bom-core/entities/erp_bom.entity';
import { PaginationDto } from '../common/dto/pagination.dto';
import { applyNumberSearchFilter } from '../common/utils/table-query';
import { resolveSortOrder } from '../common/utils/sort.util';
import { ErpBomLine } from '../bom-core/entities/erp_bom_line.entity';
import { ErpInventoryBalance } from '../inventory-core/entities/erp_inventory_balance.entity';
import { ErpInventoryTransaction } from '../inventory-core/entities/erp_inventory_transaction.entity';
import { ExecuteProductionDto } from './dto/execute-production.dto';
import { ErpProductionOrder } from './entities/erp_production_order.entity';
import { getGMT7YearMonthDayString } from '../common/utils/date.util';
import { ErpProductionOrderMaterial } from './entities/erp_production_order_material.entity';
import { ErpInventoryItem } from '../inventory-core/entities/erp_inventory_item.entity';
import { ErpGoodsIssue } from '../goods-issues-core/entities/erp_goods_issue.entity';
import { ErpGoodsIssueLine } from '../goods-issues-core/entities/erp_goods_issue_line.entity';
import { ErpGoodsReceipt } from '../goods-receipts-core/entities/erp_goods_receipt.entity';
import { ErpGoodsReceiptLine } from '../goods-receipts-core/entities/erp_goods_receipt_line.entity';
import { ErpInventoryTrackingSerial } from '../inventory-core/entities/erp_inventory_tracking_serial.entity';
import { ErpVehicle } from '../erp-mfg-core/entities/erp_vehicle.entity';
import { StartProductionDto } from './dto/start-production.dto';
import { CompleteProductionDto } from './dto/complete-production.dto';
import { UpdateProducedVehiclesDto } from './dto/update-produced-vehicles.dto';
import { ErpProductionOrderSerialAssignment } from './entities/erp_production_order_serial_assignment.entity';

import { ListProductionDto } from './dto/list-production.dto';
import { CompanyProfileManagementService } from '@/v2/modules/company-profile-management';
import * as ExcelJS from 'exceljs';
import { format } from 'date-fns';
import { EntityCustomFieldsHelper } from '../module-config/helpers/entity-custom-fields.helper';

@Injectable()
export class ProductionCoreService {
  private formatInventoryItemLabel(
    item?: Partial<ErpInventoryItem> | null,
    fallbackId?: string | null,
  ) {
    const sku = item?.sku?.trim();
    const itemName = item?.itemName?.trim();
    if (sku && itemName) return `${sku} — ${itemName}`;
    if (sku) return sku;
    if (itemName) return itemName;
    return fallbackId ?? 'N/A';
  }

  async generateProductionReferenceNo() {
    const now = new Date();
    const yearMonth = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const monthlyCount = await this.productionOrderRepository.count({
      where: {
        isDeleted: false,
        createdAt: Between(start, end),
      } as any,
    });

    return `MO-${yearMonth}${String(monthlyCount + 1).padStart(4, '0')}`;
  }

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ErpBom)
    private readonly bomRepository: Repository<ErpBom>,
    @InjectRepository(ErpBomLine)
    private readonly bomLineRepository: Repository<ErpBomLine>,
    @InjectRepository(ErpInventoryBalance)
    private readonly balanceRepository: Repository<ErpInventoryBalance>,
    @InjectRepository(ErpInventoryTransaction)
    private readonly transactionRepository: Repository<ErpInventoryTransaction>,
    @InjectRepository(ErpProductionOrder)
    private readonly productionOrderRepository: Repository<ErpProductionOrder>,
    @InjectRepository(ErpProductionOrderMaterial)
    private readonly productionMaterialRepository: Repository<ErpProductionOrderMaterial>,
    @InjectRepository(ErpGoodsIssue)
    private readonly goodsIssueRepository: Repository<ErpGoodsIssue>,
    @InjectRepository(ErpGoodsIssueLine)
    private readonly goodsIssueLineRepository: Repository<ErpGoodsIssueLine>,
    @InjectRepository(ErpGoodsReceipt)
    private readonly goodsReceiptRepository: Repository<ErpGoodsReceipt>,
    @InjectRepository(ErpGoodsReceiptLine)
    private readonly goodsReceiptLineRepository: Repository<ErpGoodsReceiptLine>,
    @InjectRepository(ErpProductionOrderSerialAssignment)
    private readonly serialAssignmentRepository: Repository<ErpProductionOrderSerialAssignment>,
    private readonly companyProfileService: CompanyProfileManagementService,
  ) {}

  async findOrders(query: ListProductionDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const order = resolveSortOrder(query.sort, {
      allowedFields: [
        'createdAt',
        'referenceNo',
        'status',
        'plannedStartDate',
        'plannedEndDate',
        'finishedGoodItemName',
        'qtyProduced',
      ],
      columnMap: {
        created_at: 'createdAt',
        reference_no: 'referenceNo',
        planned_start_date: 'plannedStartDate',
        planned_end_date: 'plannedEndDate',
        finished_good_item_name: 'finishedGoodItemName',
        qty_produced: 'qtyProduced',
      },
      defaultOrder: { createdAt: 'DESC' },
    });

    const qb = this.productionOrderRepository
      .createQueryBuilder('po')
      .leftJoin(ErpInventoryItem, 'item', 'item.id = po.finishedGoodItemId')
      .where('po.isDeleted = :isDeleted', { isDeleted: false });

    if (query.search) {
      qb.andWhere('po.referenceNo ILIKE :search', {
        search: `%${query.search}%`,
      });
    }
    if (query.status) {
      qb.andWhere('po.status = :status', { status: query.status });
    }
    if (query.finishedGoodItemId) {
      qb.andWhere('po.finishedGoodItemId = :fgId', {
        fgId: query.finishedGoodItemId,
      });
    }
    let effectiveDateTo = query.dateTo;
    if (effectiveDateTo && effectiveDateTo.length === 10) {
      effectiveDateTo = `${effectiveDateTo} 23:59:59.999`;
    }

    if (query.dateFrom && effectiveDateTo) {
      qb.andWhere('po.plannedStartDate BETWEEN :from AND :to', {
        from: query.dateFrom,
        to: effectiveDateTo,
      });
    } else if (query.dateFrom) {
      qb.andWhere('po.plannedStartDate >= :from', { from: query.dateFrom });
    } else if (effectiveDateTo) {
      qb.andWhere('po.plannedStartDate <= :to', { to: effectiveDateTo });
    }

    for (const [key, dir] of Object.entries(order)) {
      if (key === 'finishedGoodItemName') {
        qb.addOrderBy('item.itemName', dir);
      } else {
        qb.addOrderBy(`po.${key}`, dir);
      }
    }

    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();

    const finishedGoodIds = Array.from(
      new Set(items.map((item) => item.finishedGoodItemId).filter(Boolean)),
    ) as string[];
    const itemRepo = this.dataSource.getRepository(ErpInventoryItem);
    const inventoryItems = finishedGoodIds.length
      ? await itemRepo.find({ where: { id: In(finishedGoodIds) } })
      : [];
    const itemNameMap = new Map(
      inventoryItems.map((item) => [item.id, item.itemName]),
    );

    const bomIds = Array.from(
      new Set(items.map((item) => item.outputMetadata?.bomId).filter(Boolean)),
    ) as string[];
    const bomVersionMap = new Map<string, string>();
    if (bomIds.length) {
      const boms = await this.dataSource.query(
        `SELECT id, bom_name, version FROM erp_boms WHERE id = ANY($1)`,
        [bomIds],
      );
      boms.forEach((b: any) =>
        bomVersionMap.set(b.id, `${b.bom_name} (v${b.version ?? '?'})`),
      );
    }

    return {
      items: items.map((item) => ({
        ...item,
        finishedGoodItemName:
          itemNameMap.get(item.finishedGoodItemId ?? '') ?? null,
        bomVersion: bomVersionMap.get(item.outputMetadata?.bomId ?? '') ?? null,
        qtyProduced: item.qtyProduced,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async getBomDetailsWithAttributes(
    bomId: string,
    manager?: EntityManager,
  ): Promise<{
    id: string;
    bomCode: string;
    bomName: string;
    version: string;
    status: string;
    categoryId: string | null;
    categoryCode: string | null;
    categoryName: string | null;
    attributes: Record<string, string>;
    globalAttributes: Record<string, any>;
    attributeDetails: Array<{
      id: string;
      code: string;
      name: string;
      nameEn?: string | null;
      fieldType: string;
      value: any;
      label: string;
      options?: any[] | null;
      isRequired: boolean;
      isGlobal: boolean;
      sortOrder: number;
    }>;
  }> {
    const ds = manager || this.dataSource;
    const bomRows = await ds.query(
      `SELECT b.id, b.bom_code, b.bom_name, b.version, b.status, b.category_id,
              c.code as category_code, c.name as category_name
       FROM public.erp_boms b
       LEFT JOIN public.erp_module_categories c ON b.category_id = c.id
       WHERE b.id = $1::uuid AND b.is_deleted = false`,
      [bomId],
    );
    if (!bomRows || bomRows.length === 0) {
      throw new NotFoundException('Không tìm thấy BOM');
    }
    const bom = bomRows[0];

    // 1. Load category attribute defs & values (exclude global defs)
    const attrRows = bom.category_id
      ? await ds.query(
          `SELECT def.id, def.code, def.name, def.name_en, def.field_type, def.options, def.is_required, def.sort_order, def.is_global,
                  eav.value_text as value_text
           FROM public.erp_module_attribute_defs def
           LEFT JOIN public.erp_entity_attribute_values eav ON eav.attr_def_id = def.id AND eav.entity_id = $1::uuid AND eav.entity_type = 'BOM'
           WHERE def.category_id = $2::uuid AND (def.is_global = false OR def.is_global IS NULL) AND def.is_deleted = false AND def.is_active = true
           ORDER BY def.sort_order ASC, def.created_at ASC`,
          [bomId, bom.category_id],
        )
      : [];

    // 2. Load global attribute defs & values
    const globalRows = await ds.query(
      `SELECT def.id, def.code, def.name, def.name_en, def.field_type, def.options, def.is_required, def.sort_order, def.is_global,
              eav.value_text as value_text
       FROM public.erp_module_attribute_defs def
       LEFT JOIN public.erp_entity_attribute_values eav ON eav.attr_def_id = def.id AND eav.entity_id = $1::uuid AND eav.entity_type = 'BOM'
       WHERE def.module_key_global = 'BOM' AND def.is_global = true AND def.is_deleted = false AND def.is_active = true
       ORDER BY def.sort_order ASC, def.created_at ASC`,
      [bomId],
    );

    const attributesMap: Record<string, string> = {};
    const globalAttributesMap: Record<string, any> = {};
    const attributeDetails: any[] = [];
    const seenCodes = new Set<string>();
    const seenIds = new Set<string>();

    const formatLabel = (def: any, val: any) => {
      if (val === undefined || val === null || val === '') return '—';
      if (def.field_type === 'CHECKBOX') {
        return val === true || val === 'true' ? 'Có' : 'Không';
      }
      if (def.field_type === 'SELECT' && Array.isArray(def.options)) {
        const matched = def.options.find((opt: any) => opt.value === val);
        if (matched) {
          return matched.label || matched.value;
        }
      }
      return String(val);
    };

    for (const row of globalRows) {
      const val =
        row.value_text ?? (row.code === 'version' ? bom.version : null);
      if (val !== null && val !== undefined && val !== '') {
        globalAttributesMap[row.id] = val;
        if (row.code) {
          globalAttributesMap[row.code] = val;
        }
      }
      const codeKey = (row.code || '').toLowerCase();
      if (codeKey) seenCodes.add(codeKey);
      seenIds.add(row.id);

      attributeDetails.push({
        id: row.id,
        code: row.code,
        name: row.name,
        nameEn: row.name_en ?? null,
        fieldType: row.field_type,
        value: val,
        label: formatLabel(row, val),
        options: row.options ?? null,
        isRequired: row.is_required ?? false,
        isGlobal: true,
        sortOrder: row.sort_order ?? 0,
      });
    }

    for (const row of attrRows) {
      const val =
        row.value_text ?? (row.code === 'version' ? bom.version : null);
      if (val !== null && val !== undefined && val !== '') {
        attributesMap[row.id] = val;
        if (row.code) {
          attributesMap[row.code] = val;
        }
      }
      const codeKey = (row.code || '').toLowerCase();

      // Deduplicate if already present from globalRows or previous row
      if (seenIds.has(row.id) || (codeKey && seenCodes.has(codeKey))) {
        const existing = attributeDetails.find(
          (d) =>
            d.id === row.id ||
            (codeKey && (d.code || '').toLowerCase() === codeKey),
        );
        if (existing) {
          if (
            (existing.value === null ||
              existing.value === undefined ||
              existing.value === '') &&
            val !== null &&
            val !== undefined &&
            val !== ''
          ) {
            existing.value = val;
            existing.label = formatLabel(row, val);
          }
          if (!existing.options && row.options) {
            existing.options = row.options;
            existing.label = formatLabel(row, existing.value);
          }
        }
        continue;
      }

      if (codeKey) seenCodes.add(codeKey);
      seenIds.add(row.id);

      attributeDetails.push({
        id: row.id,
        code: row.code,
        name: row.name,
        nameEn: row.name_en ?? null,
        fieldType: row.field_type,
        value: val,
        label: formatLabel(row, val),
        options: row.options ?? null,
        isRequired: row.is_required ?? false,
        isGlobal: false,
        sortOrder: row.sort_order ?? 0,
      });
    }

    return {
      id: bom.id,
      bomCode: bom.bom_code,
      bomName: bom.bom_name,
      version: bom.version,
      status: bom.status,
      categoryId: bom.category_id ?? null,
      categoryCode: bom.category_code ?? null,
      categoryName: bom.category_name ?? null,
      attributes: attributesMap,
      globalAttributes: globalAttributesMap,
      attributeDetails,
    };
  }

  async explodePreview(bomId: string, qtyToProduce: number) {
    const bomRepo = this.dataSource.getRepository(ErpBom);
    const bomLineRepo = this.dataSource.getRepository(ErpBomLine);
    const itemRepo = this.dataSource.getRepository(ErpInventoryItem);

    const bom = await bomRepo.findOne({ where: { id: bomId } });
    if (!bom) {
      throw new NotFoundException('Không tìm thấy BOM');
    }

    const exploded = new Map<string, { itemId: string; qtyRequired: number }>();
    const explosionTree: any[] = [];
    await this.explodeBom(
      bom.id,
      qtyToProduce,
      bomRepo,
      bomLineRepo,
      exploded,
      explosionTree,
      bom.finishedGoodItemId,
    );

    const finalMaterials = Array.from(exploded.values());

    const collectTreeItemIds = (nodes: any[], set: Set<string>) => {
      for (const node of nodes) {
        set.add(node.itemId);
        if (node.children) collectTreeItemIds(node.children, set);
      }
    };
    const allItemIds = new Set<string>(finalMaterials.map((m) => m.itemId));
    collectTreeItemIds(explosionTree, allItemIds);

    const inventoryItems = allItemIds.size
      ? await itemRepo.find({
          where: { id: In(Array.from(allItemIds)) },
          relations: ['itemType'],
        })
      : [];
    const inventoryItemMap = new Map(
      inventoryItems.map((item) => [item.id, item]),
    );

    const populateTreeItems = (nodes: any[]) => {
      for (const node of nodes) {
        const item = inventoryItemMap.get(node.itemId);
        if (item) {
          node.itemName = item.itemName;
          node.itemCode = item.sku;
          node.uom = item.uom;
          node.itemTypeCode = item.itemType?.code;
        }
        if (node.children) populateTreeItems(node.children);
      }
    };
    populateTreeItems(explosionTree);

    const materialsWithDetails = finalMaterials.map((m) => {
      const item = inventoryItemMap.get(m.itemId);
      return {
        ...m,
        itemName: item?.itemName,
        itemCode: item?.sku,
        uom: item?.uom,
        itemTypeCode: item?.itemType?.code,
      };
    });

    let bomDetails: any = null;
    try {
      bomDetails = await this.getBomDetailsWithAttributes(bom.id);
    } catch {
      bomDetails = {
        id: bom.id,
        bomCode: bom.bomCode,
        bomName: bom.bomName,
        version: bom.version,
        status: bom.status,
        categoryId: bom.categoryId,
        attributes: {},
        globalAttributes: {},
        attributeDetails: [],
      };
    }

    return {
      flatMaterials: materialsWithDetails,
      explosionTree,
      bom: bomDetails,
    };
  }

  async execute(dto: ExecuteProductionDto) {
    return this.dataSource.transaction(async (manager) => {
      const bomRepo = manager.getRepository(ErpBom);
      const bomLineRepo = manager.getRepository(ErpBomLine);
      const balanceRepo = manager.getRepository(ErpInventoryBalance);
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
      const itemRepo = manager.getRepository(ErpInventoryItem);

      const rootBom = dto.bomId
        ? await bomRepo.findOne({
            where: {
              id: dto.bomId,
              finishedGoodItemId: dto.finishedGoodItemId,
            },
          })
        : await bomRepo.findOne({
            where: {
              finishedGoodItemId: dto.finishedGoodItemId,
              status: 'ACTIVE',
            },
            order: { createdAt: 'DESC' },
          });
      if (!rootBom) {
        throw new BadRequestException(
          dto.bomId
            ? 'Không tìm thấy BOM theo id đã chọn cho thành phẩm này'
            : 'Không tìm thấy BOM ACTIVE cho thành phẩm cần sản xuất',
        );
      }

      const qtyToProduce = Number(dto.qtyToProduce || 0);
      if (qtyToProduce <= 0) {
        throw new BadRequestException('Số lượng sản xuất phải lớn hơn 0');
      }

      const exploded = new Map<
        string,
        { itemId: string; qtyRequired: number }
      >();
      const visited = new Set<string>();
      const explosionTree: any[] = [];
      await this.explodeBom(
        rootBom.id,
        qtyToProduce,
        bomRepo,
        bomLineRepo,
        exploded,
        explosionTree,
        rootBom.finishedGoodItemId,
      );
      // Apply materialOverrides: remap any originalItemId -> alternativeItemId
      const overrideMap = new Map<
        string,
        { alternativeItemId: string; notes?: string }
      >();
      if (dto.materialOverrides?.length) {
        for (const ov of dto.materialOverrides) {
          const key = ov.path || ov.originalItemId;
          if (key && ov.alternativeItemId) {
            overrideMap.set(key, {
              alternativeItemId: ov.alternativeItemId,
              notes: ov.notes,
            });
          }
        }
      }

      // Replace itemId with alternativeItemId where override exists, merging qty
      const effectiveMaterials = new Map<
        string,
        {
          itemId: string;
          qtyRequired: number;
          originalItemId?: string;
          alternativeNotes?: string;
        }
      >();

      const traverseTreeAndApplyOverrides = (nodes: any[]) => {
        for (const node of nodes) {
          if (node.isLeaf) {
            const override =
              overrideMap.get(node.path) || overrideMap.get(node.itemId);
            const effectiveItemId = override
              ? override.alternativeItemId
              : node.itemId;
            const existing = effectiveMaterials.get(effectiveItemId);
            effectiveMaterials.set(effectiveItemId, {
              itemId: effectiveItemId,
              qtyRequired: (existing?.qtyRequired ?? 0) + node.qtyRequired,
              originalItemId: override ? node.itemId : undefined,
              alternativeNotes: override?.notes,
            });
          }
          if (node.children) {
            traverseTreeAndApplyOverrides(node.children);
          }
        }
      };
      traverseTreeAndApplyOverrides(explosionTree);

      const finalMaterials = Array.from(effectiveMaterials.values());
      if (finalMaterials.length === 0) {
        throw new BadRequestException(
          'BOM không có định mức nguyên vật liệu khả dụng để xuất',
        );
      }

      const materialItemIds = Array.from(
        new Set(
          finalMaterials.map((material) => material.itemId).filter(Boolean),
        ),
      ) as string[];
      const collectTreeItemIds = (nodes: any[], set: Set<string>) => {
        for (const node of nodes) {
          set.add(node.itemId);
          if (node.children) collectTreeItemIds(node.children, set);
        }
      };
      const allItemIds = new Set<string>(materialItemIds);
      collectTreeItemIds(explosionTree, allItemIds);

      const inventoryItems = allItemIds.size
        ? await itemRepo.find({
            where: { id: In(Array.from(allItemIds)) },
            relations: ['itemType'],
          })
        : [];
      const inventoryItemMap = new Map(
        inventoryItems.map((item) => [item.id, item]),
      );

      const populateTreeItems = (nodes: any[]) => {
        for (const node of nodes) {
          const item = inventoryItemMap.get(node.itemId);
          if (item) {
            node.itemName = item.itemName;
            node.itemCode = item.sku;
            node.uom = item.uom;
          }
          if (node.children) populateTreeItems(node.children);
        }
      };
      populateTreeItems(explosionTree);

      const finishedGoodItem = await itemRepo.findOne({
        where: { id: dto.finishedGoodItemId },
      });

      const balances = await balanceRepo.find({
        where: {
          itemId: In(materialItemIds),
          ...(dto.warehouseCode ? { warehouseCode: dto.warehouseCode } : {}),
        },
      });
      const balanceMap = new Map(balances.map((b) => [b.itemId, b]));

      const targetStatus = dto.status === 'DRAFT' ? 'DRAFT' : 'CONFIRMED';

      // For CONFIRMED orders, validate inventory balances exist and have sufficient qty.
      // For DRAFT, we allow creation even if NVL has no balance yet (planning mode).
      if (targetStatus === 'CONFIRMED') {
        for (const material of finalMaterials) {
          const item = inventoryItemMap.get(material.itemId);
          if (item?.itemType?.code === 'SERVICE') {
            continue; // Bypass inventory check for non-physical service items
          }
          const existingBalance = balanceMap.get(material.itemId);
          if (!existingBalance) {
            const materialLabel = this.formatInventoryItemLabel(
              item,
              material.itemId,
            );
            throw new BadRequestException(
              `Không tìm thấy tồn kho cho NVL ${materialLabel}. Vui lòng nhập kho trước hoặc lưu ở trạng thái DRAFT.`,
            );
          }
        }
      }
      let bomDetails: any = null;
      try {
        bomDetails = await this.getBomDetailsWithAttributes(
          rootBom.id,
          manager,
        );
      } catch {
        bomDetails = {
          id: rootBom.id,
          bomCode: rootBom.bomCode,
          bomName: rootBom.bomName,
          version: rootBom.version,
          status: rootBom.status,
          categoryId: rootBom.categoryId,
          categoryCode: null,
          categoryName: null,
          attributes: {},
          globalAttributes: {},
          attributeDetails: [],
        };
      }

      const referenceNo =
        dto.referenceNo?.trim() || (await this.generateProductionReferenceNo());
      const productionPayload: DeepPartial<ErpProductionOrder> = {
        referenceNo,
        finishedGoodItemId: dto.finishedGoodItemId,
        qtyToProduce: qtyToProduce.toFixed(3),
        warehouseCode: dto.warehouseCode ?? null,
        status: targetStatus,
        outputMetadata: {
          ...(dto.outputMetadata ?? {}),
          materialOverrides: dto.materialOverrides ?? [],
          explosionTree,
          bomId: rootBom.id,
          bomCode: bomDetails.bomCode,
          bomName: bomDetails.bomName,
          bomVersion: bomDetails.version,
          bomCategoryId: bomDetails.categoryId,
          bomCategoryCode: bomDetails.categoryCode,
          bomCategoryName: bomDetails.categoryName,
          bomAttributes: bomDetails.attributes,
          bomGlobalAttributes: bomDetails.globalAttributes,
          bomAttributeDetails: bomDetails.attributeDetails,
        } as any,
        plannedStartDate: dto.plannedStartDate ?? null,
        plannedEndDate: dto.plannedEndDate ?? null,
        notes: dto.notes ?? null,
        createdBy: dto.createdBy ?? null,
      };
      const productionOrder = await productionRepo.save(productionPayload);

      const savedMaterials: any[] = [];
      const materialsToSave: DeepPartial<ErpProductionOrderMaterial>[] = [];
      const balancesToSave: ErpInventoryBalance[] = [];

      for (const material of finalMaterials) {
        const balance = balanceMap.get(material.itemId);
        const currentQty = Number(balance?.qtyOnHand || 0);
        const currentReserved = Number(balance?.qtyReserved || 0);
        const avgUnitCost = Number(balance?.avgUnitCost || 0);
        const availableQty = currentQty - currentReserved;

        const materialItem = inventoryItemMap.get(material.itemId);
        const isService = materialItem?.itemType?.code === 'SERVICE';

        if (
          targetStatus === 'CONFIRMED' &&
          !isService &&
          availableQty < material.qtyRequired
        ) {
          const materialLabel = this.formatInventoryItemLabel(
            materialItem,
            material.itemId,
          );
          throw new BadRequestException(
            `Tồn khả dụng không đủ cho NVL ${materialLabel}. Cần ${material.qtyRequired.toFixed(3)}, có ${availableQty.toFixed(3)}`,
          );
        }

        const amount = material.qtyRequired * avgUnitCost;
        const materialPayload: DeepPartial<ErpProductionOrderMaterial> = {
          productionOrderId: productionOrder.id,
          itemId: material.itemId,
          qtyRequired: material.qtyRequired.toFixed(3),
          unitCost: avgUnitCost.toFixed(3),
          amount: amount.toFixed(3),
        };
        materialsToSave.push(materialPayload);

        savedMaterials.push({
          ...materialPayload,
          itemName: materialItem?.itemName ?? null,
          uom: materialItem?.uom ?? null,
          originalItemId: material.originalItemId ?? null,
          alternativeNotes: material.alternativeNotes ?? null,
        });

        if (targetStatus === 'CONFIRMED' && !isService) {
          balance!.qtyReserved = (
            currentReserved + material.qtyRequired
          ).toFixed(3);
          balancesToSave.push(balance!);
        }
      }

      const savedMaterialEntities = await materialRepo.save(materialsToSave);
      for (let i = 0; i < savedMaterialEntities.length; i++) {
        savedMaterials[i].id = savedMaterialEntities[i].id;
      }
      await balanceRepo.save(balancesToSave);

      return {
        message: 'Tạo lệnh sản xuất thành công',
        data: {
          ...productionOrder,
          finishedGoodItemName: finishedGoodItem?.itemName ?? null,
          materials: savedMaterials,
        },
      };
    });
  }

  async findOne(id: string) {
    const data = await this.productionOrderRepository.findOne({
      where: { id, isDeleted: false },
    });
    if (!data) throw new NotFoundException('Không tìm thấy lệnh sản xuất');

    if (
      data.outputMetadata?.bomId &&
      !data.outputMetadata?.bomAttributeDetails
    ) {
      try {
        const bomDetails = await this.getBomDetailsWithAttributes(
          data.outputMetadata.bomId,
        );
        data.outputMetadata = {
          ...data.outputMetadata,
          bomCode: data.outputMetadata.bomCode ?? bomDetails.bomCode,
          bomName: data.outputMetadata.bomName ?? bomDetails.bomName,
          bomVersion: data.outputMetadata.bomVersion ?? bomDetails.version,
          bomCategoryId:
            data.outputMetadata.bomCategoryId ?? bomDetails.categoryId,
          bomCategoryCode:
            data.outputMetadata.bomCategoryCode ?? bomDetails.categoryCode,
          bomCategoryName:
            data.outputMetadata.bomCategoryName ?? bomDetails.categoryName,
          bomAttributes:
            data.outputMetadata.bomAttributes ?? bomDetails.attributes,
          bomGlobalAttributes:
            data.outputMetadata.bomGlobalAttributes ??
            bomDetails.globalAttributes,
          bomAttributeDetails: bomDetails.attributeDetails,
        };
      } catch {
        // ignore fallback errors
      }
    } else if (
      data.outputMetadata?.bomAttributeDetails &&
      Array.isArray(data.outputMetadata.bomAttributeDetails)
    ) {
      const seen = new Set<string>();
      data.outputMetadata.bomAttributeDetails =
        data.outputMetadata.bomAttributeDetails.filter((item: any) => {
          const key = (item.code || item.id || '').toLowerCase();
          if (!key) return true;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
    }

    const materials = await this.productionMaterialRepository.find({
      where: { productionOrderId: id },
      order: { createdAt: 'ASC' },
    });

    let finishedGoodItemName: string | null = null;
    let finishedGoodItemCode: string | null = null;
    let finishedGoodItemTrackingPolicy: string | null = null;
    if (data.finishedGoodItemId) {
      const item = await this.dataSource.query(
        `SELECT 
           i.sku, 
           i.item_name, 
           p.code as tracking_policy 
         FROM public.erp_inventory_items i
         LEFT JOIN public.erp_tracking_policies p ON i.tracking_policy_id = p.id
         WHERE i.id = $1::uuid`,
        [data.finishedGoodItemId],
      );
      if (item.length > 0) {
        finishedGoodItemCode = item[0].sku;
        finishedGoodItemName = item[0].item_name;
        finishedGoodItemTrackingPolicy = item[0].tracking_policy ?? null;
      }
    }

    // Load produced identifiers (vehicles / serials) linked to this production order
    const producedVehicles = await this.dataSource.query(
      `SELECT v.id, v.vin_no AS "vinNo", v.engine_no AS "engineNo", v.notes, v.created_at AS "createdAt", s.attributes, s.serial_no AS "serialNo"
       FROM public.erp_vehicles v
       LEFT JOIN public.erp_inventory_tracking_serials s ON s.vin_id = v.id
       WHERE v.production_order_id = $1::uuid
       ORDER BY v.created_at ASC`,
      [id],
    );
    const producedSerials = await this.dataSource.query(
      `SELECT id, serial_no AS "serialNo", lot_no AS "lotNo", notes, created_at AS "createdAt", attributes
       FROM public.erp_inventory_tracking_serials
       WHERE production_order_id = $1::uuid
       ORDER BY created_at ASC`,
      [id],
    );
    const serialAssignments = await this.dataSource.query(
      `SELECT a.id, a.vehicle_id AS "vehicleId", a.bom_line_id AS "bomLineId", a.serial_id AS "serialId",
              a.assigned_at AS "assignedAt", a.assignment_source AS "assignmentSource",
              v.vin_no AS "vinNo", v.engine_no AS "engineNo",
              s.serial_no AS "componentSerialNo",
              i.id AS "componentItemId", i.sku AS "componentSku", i.item_name AS "componentItemName"
       FROM public.erp_production_order_serial_assignments a
       LEFT JOIN public.erp_vehicles v ON v.id = a.vehicle_id
       LEFT JOIN public.erp_inventory_tracking_serials s ON s.id = a.serial_id
       LEFT JOIN public.erp_inventory_items i ON i.id = s.item_id
       WHERE a.production_order_id = $1::uuid
       ORDER BY a.assigned_at ASC`,
      [id],
    );

    if (materials.length > 0) {
      const savedOverrides = Array.isArray(
        data.outputMetadata?.materialOverrides,
      )
        ? data.outputMetadata?.materialOverrides
        : [];
      const overrideMap = new Map<
        string,
        { alternativeItemId: string; notes?: string }
      >(
        savedOverrides
          .filter((ov: any) => ov?.originalItemId && ov?.alternativeItemId)
          .map((ov: any) => [
            ov.originalItemId,
            {
              alternativeItemId: ov.alternativeItemId,
              notes: ov.notes,
            },
          ]),
      );
      const reverseOverrideMap = new Map<string, string>(
        savedOverrides
          .filter((ov: any) => ov?.originalItemId && ov?.alternativeItemId)
          .map((ov: any) => [ov.alternativeItemId, ov.originalItemId]),
      );

      const itemIds = Array.from(
        new Set(
          materials
            .flatMap((m) => [m.itemId, (m as any).originalItemId])
            .filter(Boolean),
        ),
      );
      if (itemIds.length > 0) {
        const items = await this.dataSource.query(
          `SELECT i.id, i.sku, i.item_name, t.code as item_type_code 
           FROM public.erp_inventory_items i 
           LEFT JOIN public.erp_item_types t ON i.item_type_id = t.id 
           WHERE i.id = ANY($1::uuid[])`,
          [itemIds],
        );
        const itemMap = new Map(items.map((i: any) => [i.id, i]));
        for (const mat of materials) {
          const originalItemId = reverseOverrideMap.get(mat.itemId) ?? null;
          const matchedOverride = originalItemId
            ? overrideMap.get(originalItemId)
            : null;
          const alternativeItemId = matchedOverride?.alternativeItemId ?? null;

          (mat as any).originalItemId = originalItemId;
          (mat as any).alternativeItemId = alternativeItemId;
          (mat as any).alternativeNotes = matchedOverride?.notes ?? null;

          if (mat.itemId && itemMap.has(mat.itemId)) {
            const item = itemMap.get(mat.itemId) as any;
            (mat as any).itemCode = item.sku;
            (mat as any).itemName = item.item_name;
            (mat as any).itemTypeCode = item.item_type_code;
          }

          if (originalItemId && itemMap.has(originalItemId)) {
            const originalItem = itemMap.get(originalItemId) as any;
            (mat as any).originalItemCode = originalItem.sku;
            (mat as any).originalItemName = originalItem.item_name;
          }
        }
      }
    }

    return {
      message: 'Lấy thông tin thành công',
      data: {
        ...data,
        finishedGoodItemCode,
        finishedGoodItemName,
        finishedGoodItem: data.finishedGoodItemId
          ? {
              id: data.finishedGoodItemId,
              itemCode: finishedGoodItemCode,
              itemName: finishedGoodItemName,
              trackingPolicy: finishedGoodItemTrackingPolicy,
            }
          : null,
        producedVehicles,
        producedSerials,
        serialAssignments,
        materials,
      },
    };
  }

  private async explodeBom(
    bomId: string,
    factor: number,
    bomRepo: Repository<ErpBom>,
    bomLineRepo: Repository<ErpBomLine>,
    exploded: Map<string, { itemId: string; qtyRequired: number }>,
    treeNodes: any[],
    rootFinishedGoodId?: string | null,
    stack: string[] = [],
    pathPrefix: string = 'root',
  ) {
    if (stack.includes(bomId)) {
      throw new BadRequestException(
        `Phát hiện vòng lặp BOM: ${[...stack, bomId].join(' -> ')}`,
      );
    }
    const nextStack = [...stack, bomId];

    const lines = await bomLineRepo.find({
      where: { bomId },
      order: { lineNo: 'ASC' },
    });

    const componentItemIds = lines
      .map((l) => l.componentItemId)
      .filter(Boolean) as string[];

    const childBoms = componentItemIds.length
      ? await bomRepo.find({
          where: { finishedGoodItemId: In(componentItemIds), status: 'ACTIVE' },
        })
      : [];
    const childBomMap = new Map(
      childBoms.map((b) => [b.finishedGoodItemId, b]),
    );

    for (const line of lines) {
      if (!line.componentItemId) continue;
      const baseQty = Number(line.qtyRequired || 0);
      const scrapRate = Number(line.scrapRate || 0);
      const grossQty = baseQty * factor * (1 + scrapRate / 100);
      if (grossQty <= 0) continue;

      const currentPath = `${pathPrefix}/${line.id}`;
      const childBom = childBomMap.get(line.componentItemId);

      if (childBom) {
        if (childBom.finishedGoodItemId === rootFinishedGoodId) {
          throw new BadRequestException(
            `BOM nhiều cấp tự quay về thành phẩm gốc ${rootFinishedGoodId}`,
          );
        }
        const childTreeNodes: any[] = [];
        await this.explodeBom(
          childBom.id,
          grossQty,
          bomRepo,
          bomLineRepo,
          exploded,
          childTreeNodes,
          rootFinishedGoodId,
          nextStack,
          currentPath,
        );
        treeNodes.push({
          path: currentPath,
          itemId: line.componentItemId,
          qtyRequired: grossQty,
          isLeaf: false,
          children: childTreeNodes,
        });
        continue;
      }

      const current = exploded.get(line.componentItemId);
      exploded.set(line.componentItemId, {
        itemId: line.componentItemId,
        qtyRequired: (current?.qtyRequired || 0) + grossQty,
      });
      treeNodes.push({
        path: currentPath,
        itemId: line.componentItemId,
        qtyRequired: grossQty,
        isLeaf: true,
      });
    }
  }

  async cancel(id: string) {
    return this.dataSource.transaction(async (manager) => {
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const existing = await productionRepo.findOne({
        where: { id, isDeleted: false },
      });
      if (!existing)
        throw new NotFoundException('Không tìm thấy lệnh sản xuất');
      if (existing.status === 'CANCELLED') {
        throw new BadRequestException('Lệnh sản xuất đã bị hủy');
      }
      if (existing.status === 'DRAFT') {
        throw new BadRequestException(
          'Lệnh sản xuất DRAFT phải dùng thao tác xóa, không dùng hủy',
        );
      }

      if (existing.status === 'CONFIRMED') {
        const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
        const balanceRepo = manager.getRepository(ErpInventoryBalance);

        const materials = await materialRepo.find({
          where: { productionOrderId: id },
        });

        const materialItemIds = Array.from(
          new Set(materials.map((m) => m.itemId)),
        );

        if (materialItemIds.length > 0) {
          const balances = await balanceRepo.find({
            where: {
              itemId: In(materialItemIds),
              ...(existing.warehouseCode
                ? { warehouseCode: existing.warehouseCode }
                : {}),
            },
          });
          const balanceMap = new Map(balances.map((b) => [b.itemId, b]));

          const balancesToSave: ErpInventoryBalance[] = [];
          for (const material of materials) {
            const balance = balanceMap.get(material.itemId);
            if (balance) {
              const currentReserved = Number(balance.qtyReserved || 0);
              const qtyRequired = Number(material.qtyRequired || 0);
              const newReserved = Math.max(0, currentReserved - qtyRequired);
              balance.qtyReserved = newReserved.toFixed(3);
              balancesToSave.push(balance);
            }
          }
          if (balancesToSave.length > 0) {
            await balanceRepo.save(balancesToSave);
          }
        }
      }

      existing.status = 'CANCELLED';
      await productionRepo.save(existing);

      return {
        message: 'Hủy thành công',
        data: { id },
      };
    });
  }

  async remove(id: string) {
    const existing = await this.productionOrderRepository.findOne({
      where: { id, isDeleted: false },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy lệnh sản xuất');
    }

    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        'Chỉ được xóa lệnh sản xuất ở trạng thái DRAFT',
      );
    }

    await this.productionOrderRepository.update(id, { isDeleted: true } as any);

    return {
      message: 'Xóa lệnh sản xuất nháp thành công',
      data: { id },
    };
  }

  async updateDraft(id: string, dto: ExecuteProductionDto) {
    return this.dataSource.transaction(async (manager) => {
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
      const bomRepo = manager.getRepository(ErpBom);
      const bomLineRepo = manager.getRepository(ErpBomLine);
      const itemRepo = manager.getRepository(ErpInventoryItem);

      const existing = await productionRepo.findOne({
        where: { id, isDeleted: false },
      });

      if (!existing) {
        throw new NotFoundException('Không tìm thấy lệnh sản xuất');
      }

      if (existing.status !== 'DRAFT') {
        // ALLOW updating outputMetadata, planned dates and notes for non-draft orders
        existing.plannedStartDate =
          dto.plannedStartDate ?? existing.plannedStartDate;
        existing.plannedEndDate = dto.plannedEndDate ?? existing.plannedEndDate;
        if (dto.notes !== undefined) existing.notes = dto.notes;
        existing.outputMetadata = {
          ...(existing.outputMetadata ?? {}),
          ...(dto.outputMetadata ?? {}),
          bomId: dto.bomId ?? existing.outputMetadata?.bomId,
        } as any;

        const savedOrder = await productionRepo.save(existing);

        // return early without modifying materials
        return {
          message: 'Cập nhật lệnh sản xuất thành công',
          data: savedOrder,
        };
      }

      const qtyToProduce = Number(dto.qtyToProduce || 0);
      if (!Number.isFinite(qtyToProduce) || qtyToProduce <= 0) {
        throw new BadRequestException('Số lượng sản xuất phải lớn hơn 0');
      }

      const bom = dto.bomId
        ? await bomRepo.findOne({
            where: {
              id: dto.bomId,
              finishedGoodItemId: dto.finishedGoodItemId,
            },
          })
        : await bomRepo.findOne({
            where: {
              finishedGoodItemId: dto.finishedGoodItemId,
              status: 'ACTIVE',
            },
            order: { createdAt: 'DESC' },
          });
      if (!bom) {
        throw new NotFoundException(
          dto.bomId
            ? 'Không tìm thấy BOM theo id đã chọn cho thành phẩm này'
            : 'Không tìm thấy BOM ACTIVE cho thành phẩm cần sản xuất',
        );
      }

      const exploded = new Map<
        string,
        { itemId: string; qtyRequired: number }
      >();
      const explosionTree: any[] = [];
      await this.explodeBom(
        bom.id,
        qtyToProduce,
        bomRepo,
        bomLineRepo,
        exploded,
        explosionTree,
        dto.finishedGoodItemId,
      );

      const overrideMap = new Map(
        (dto.materialOverrides ?? [])
          .filter((ov) => ov?.originalItemId && ov?.alternativeItemId)
          .map((ov) => [ov.originalItemId, ov]),
      );

      const effectiveMaterials = new Map<
        string,
        {
          itemId: string;
          qtyRequired: number;
          originalItemId?: string;
          alternativeNotes?: string | null;
        }
      >();

      for (const material of Array.from(exploded.values())) {
        const override = overrideMap.get(material.itemId);
        const effectiveItemId = override?.alternativeItemId ?? material.itemId;
        const existing = effectiveMaterials.get(effectiveItemId);
        effectiveMaterials.set(effectiveItemId, {
          itemId: effectiveItemId,
          qtyRequired: (existing?.qtyRequired ?? 0) + material.qtyRequired,
          originalItemId: override ? material.itemId : undefined,
          alternativeNotes: override?.notes ?? null,
        });
      }

      const finalMaterials = Array.from(effectiveMaterials.values());

      const collectTreeItemIds = (nodes: any[], set: Set<string>) => {
        for (const node of nodes) {
          set.add(node.itemId);
          if (node.children) collectTreeItemIds(node.children, set);
        }
      };

      const allItemIds = new Set<string>(finalMaterials.map((m) => m.itemId));
      collectTreeItemIds(explosionTree, allItemIds);
      allItemIds.add(dto.finishedGoodItemId);

      const inventoryItems = await itemRepo.find({
        where: { id: In(Array.from(allItemIds)) },
      });
      const inventoryItemMap = new Map(
        inventoryItems.map((item) => [item.id, item]),
      );

      const populateTreeItems = (nodes: any[]) => {
        for (const node of nodes) {
          const item = inventoryItemMap.get(node.itemId);
          if (item) {
            node.itemName = item.itemName;
            node.itemCode = item.sku;
            node.uom = item.uom;
          }
          if (node.children) populateTreeItems(node.children);
        }
      };
      populateTreeItems(explosionTree);

      const finishedGoodItem = inventoryItemMap.get(dto.finishedGoodItemId);

      await materialRepo.delete({ productionOrderId: id });

      const materialPayloads: DeepPartial<ErpProductionOrderMaterial>[] =
        finalMaterials.map((material) => ({
          productionOrderId: id,
          itemId: material.itemId,
          qtyRequired: material.qtyRequired.toFixed(3),
          unitCost: '0.000',
          amount: '0.000',
        }));

      const savedMaterialEntities = await materialRepo.save(materialPayloads);

      let bomDetails: any = null;
      try {
        bomDetails = await this.getBomDetailsWithAttributes(bom.id, manager);
      } catch {
        bomDetails = {
          id: bom.id,
          bomCode: bom.bomCode,
          bomName: bom.bomName,
          version: bom.version,
          status: bom.status,
          categoryId: bom.categoryId,
          categoryCode: null,
          categoryName: null,
          attributes: {},
          globalAttributes: {},
          attributeDetails: [],
        };
      }

      existing.referenceNo = dto.referenceNo?.trim() || existing.referenceNo;
      existing.finishedGoodItemId = dto.finishedGoodItemId;
      existing.qtyToProduce = qtyToProduce.toFixed(3) as any;
      existing.warehouseCode = dto.warehouseCode ?? null;
      existing.plannedStartDate = dto.plannedStartDate ?? null;
      existing.plannedEndDate = dto.plannedEndDate ?? null;
      existing.notes = dto.notes ?? null;
      existing.outputMetadata = {
        ...(dto.outputMetadata ?? {}),
        materialOverrides: dto.materialOverrides ?? [],
        explosionTree,
        bomId: bom.id,
        bomCode: bomDetails.bomCode,
        bomName: bomDetails.bomName,
        bomVersion: bomDetails.version,
        bomCategoryId: bomDetails.categoryId,
        bomCategoryCode: bomDetails.categoryCode,
        bomCategoryName: bomDetails.categoryName,
        bomAttributes: bomDetails.attributes,
        bomGlobalAttributes: bomDetails.globalAttributes,
        bomAttributeDetails: bomDetails.attributeDetails,
      } as any;
      existing.status = 'DRAFT';

      const savedOrder = await productionRepo.save(existing);

      const savedMaterials = savedMaterialEntities.map((entity, idx) => {
        const src = finalMaterials[idx];
        const materialItem = inventoryItemMap.get(src.itemId);
        return {
          ...entity,
          itemName: materialItem?.itemName ?? null,
          uom: materialItem?.uom ?? null,
          originalItemId: src.originalItemId ?? null,
          alternativeItemId:
            src.originalItemId && src.originalItemId !== src.itemId
              ? src.itemId
              : null,
          alternativeNotes: src.alternativeNotes ?? null,
        };
      });

      return {
        message: 'Cập nhật MO nháp thành công',
        data: {
          ...savedOrder,
          finishedGoodItemName: finishedGoodItem?.itemName ?? null,
          materials: savedMaterials,
        },
      };
    });
  }

  async confirmOrder(id: string) {
    return this.dataSource.transaction(async (manager) => {
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
      const balanceRepo = manager.getRepository(ErpInventoryBalance);
      const itemRepo = manager.getRepository(ErpInventoryItem);

      const order = await productionRepo.findOne({
        where: { id },
      });

      if (!order) {
        throw new NotFoundException(`Production order ${id} not found`);
      }

      if (order.status !== 'DRAFT') {
        throw new BadRequestException(
          `Chỉ có thể xác nhận lệnh ở trạng thái DRAFT`,
        );
      }

      const materials = await materialRepo.find({
        where: { productionOrderId: id },
      });

      if (!materials.length) {
        throw new BadRequestException('Lệnh sản xuất không có nguyên vật liệu');
      }

      const materialItemIds = Array.from(
        new Set(materials.map((m) => m.itemId)),
      );

      const inventoryItems = await itemRepo.find({
        where: { id: In(materialItemIds) },
        relations: ['itemType'],
      });
      const inventoryItemMap = new Map(
        inventoryItems.map((item) => [item.id, item]),
      );

      const balances = await balanceRepo.find({
        where: {
          itemId: In(materialItemIds),
          ...(order.warehouseCode
            ? { warehouseCode: order.warehouseCode }
            : {}),
        },
      });
      const balanceMap = new Map(balances.map((b) => [b.itemId, b]));

      const balancesToSave: ErpInventoryBalance[] = [];

      for (const material of materials) {
        const item = inventoryItemMap.get(material.itemId);
        // Skip SERVICE items since they don't have inventory balances
        if (item?.itemType?.code === 'SERVICE') continue;

        const balance = balanceMap.get(material.itemId);
        if (!balance) {
          const materialLabel = this.formatInventoryItemLabel(
            item,
            material.itemId,
          );
          throw new BadRequestException(
            `Không tìm thấy tồn kho cho NVL ${materialLabel}`,
          );
        }

        const currentQty = Number(balance.qtyOnHand || 0);
        const currentReserved = Number(balance.qtyReserved || 0);
        const availableQty = currentQty - currentReserved;
        const qtyRequired = Number(material.qtyRequired || 0);

        if (availableQty < qtyRequired) {
          const materialLabel = this.formatInventoryItemLabel(
            inventoryItemMap.get(material.itemId),
            material.itemId,
          );
          throw new BadRequestException(
            `Tồn khả dụng không đủ cho NVL ${materialLabel}. Cần ${qtyRequired.toFixed(3)}, có ${availableQty.toFixed(3)}`,
          );
        }

        balance.qtyReserved = (currentReserved + qtyRequired).toFixed(3);
        balancesToSave.push(balance);
      }

      await balanceRepo.save(balancesToSave);

      order.status = 'CONFIRMED';
      const updatedOrder = await productionRepo.save(order);

      return {
        message: 'Xác nhận lệnh sản xuất thành công',
        data: updatedOrder,
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // START PRODUCTION — auto-issue NVL proportionally + move MO to IN_PROGRESS
  // ─────────────────────────────────────────────────────────────────────────────
  async startProduction(id: string, dto: StartProductionDto) {
    return this.dataSource.transaction(async (manager) => {
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
      const balanceRepo = manager.getRepository(ErpInventoryBalance);
      const txnRepo = manager.getRepository(ErpInventoryTransaction);
      const giRepo = manager.getRepository(ErpGoodsIssue);
      const giLineRepo = manager.getRepository(ErpGoodsIssueLine);
      const itemRepo = manager.getRepository(ErpInventoryItem);

      const order = await productionRepo.findOne({
        where: { id, isDeleted: false },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy lệnh sản xuất');
      if (!['CONFIRMED', 'IN_PROGRESS'].includes(order.status)) {
        throw new BadRequestException(
          'Chỉ có thể bắt đầu sản xuất cho lệnh ở trạng thái CONFIRMED hoặc IN_PROGRESS',
        );
      }

      const qtyToProduce = Number(order.qtyToProduce || 0);
      const qtyToManufacture = Number(dto.qtyToManufacture);
      if (qtyToManufacture <= 0) {
        throw new BadRequestException('Số lượng sản xuất phải lớn hơn 0');
      }

      const materials = await materialRepo.find({
        where: { productionOrderId: id },
      });
      if (!materials.length) {
        throw new BadRequestException('Lệnh sản xuất không có nguyên vật liệu');
      }

      const materialItemIds = Array.from(
        new Set(materials.map((m) => m.itemId)),
      );
      const warehouseCode =
        dto.warehouseCode ?? order.warehouseCode ?? undefined;

      const balances = await balanceRepo.find({
        where: {
          itemId: In(materialItemIds),
          ...(warehouseCode ? { warehouseCode } : {}),
        },
      });
      const balanceMap = new Map(balances.map((b) => [b.itemId, b]));

      const inventoryItems = materialItemIds.length
        ? await itemRepo.find({
            where: { id: In(materialItemIds) },
            relations: ['itemType'],
          })
        : [];
      const itemMap = new Map(inventoryItems.map((i) => [i.id, i]));

      // Validate stock availability for proportional qty
      const proportion = qtyToManufacture / qtyToProduce;
      const aggregatedToIssue = new Map<string, number>();

      for (const mat of materials) {
        const qtyRequired = Number(mat.qtyRequired || 0);
        const qtyIssued = Number(mat.qtyIssued || 0);
        const qtyNeeded = parseFloat((qtyRequired * proportion).toFixed(3));
        const remaining = parseFloat((qtyRequired - qtyIssued).toFixed(3));
        const toIssue = parseFloat(Math.min(qtyNeeded, remaining).toFixed(3));
        if (toIssue <= 0) continue;

        const item = itemMap.get(mat.itemId);
        if (item?.itemType?.code === 'SERVICE') {
          continue;
        }
        aggregatedToIssue.set(
          mat.itemId,
          (aggregatedToIssue.get(mat.itemId) || 0) + toIssue,
        );
      }

      for (const [itemId, totalIssue] of aggregatedToIssue.entries()) {
        const balance = balanceMap.get(itemId);
        // physicalQty used to ensure we have actual physical stock to deduct from
        const physicalQty = balance ? Number(balance.qtyOnHand || 0) : 0;

        if (physicalQty < totalIssue - 0.0005) {
          const itemLabel = this.formatInventoryItemLabel(
            itemMap.get(itemId),
            itemId,
          );
          throw new BadRequestException(
            `Tồn kho thực tế không đủ cho NVL ${itemLabel}. Cần xuất ${totalIssue.toFixed(3)}, có ${physicalQty.toFixed(3)}`,
          );
        }
      }

      const hasLineToIssue = aggregatedToIssue.size > 0;
      let gi: any = null;
      let issueDate = new Date().toISOString();

      if (hasLineToIssue) {
        // Generate GI number
        const today = new Date();
        const ymd = getGMT7YearMonthDayString(today);
        const giPrefix = `XK-${ymd}-`;
        const latestGi = await giRepo
          .createQueryBuilder('gi')
          .where('gi.issueNo LIKE :prefix', { prefix: `${giPrefix}%` })
          .orderBy('LENGTH(gi.issueNo)', 'DESC')
          .addOrderBy('gi.issueNo', 'DESC')
          .getOne();
        const latestSeq = latestGi?.issueNo?.slice(giPrefix.length) ?? '000';
        const giNo = `${giPrefix}${String(Number(latestSeq || '0') + 1).padStart(3, '0')}`;

        issueDate = today.toISOString();
        gi = (await giRepo.save(
          giRepo.create({
            issueNo: giNo,
            issueDate,
            issueType: 'PRODUCTION',
            productionOrderId: id,
            status: 'POSTED',
            remarks: `Xuất NVL sản xuất ${order.referenceNo} — ${qtyToManufacture} SP`,
          } as any),
        )) as unknown as ErpGoodsIssue;

        await EntityCustomFieldsHelper.saveInTx(manager, 'GOODS_ISSUE', gi.id, {
          category: 'PRODUCTION',
        });
      }

      let lineNo = 1;
      const updatedMaterials: ErpProductionOrderMaterial[] = [];
      const giLinesToSave: any[] = [];
      const balancesToSave: any[] = [];
      const txnsToSave: any[] = [];

      for (const mat of materials) {
        const qtyRequired = Number(mat.qtyRequired || 0);
        const qtyIssued = Number(mat.qtyIssued || 0);
        const qtyNeeded = parseFloat((qtyRequired * proportion).toFixed(3));
        const remaining = parseFloat((qtyRequired - qtyIssued).toFixed(3));
        const toIssue = parseFloat(Math.min(qtyNeeded, remaining).toFixed(3));
        if (toIssue <= 0) {
          lineNo++;
          continue;
        }

        const item = itemMap.get(mat.itemId);
        const isService = item?.itemType?.code === 'SERVICE';

        // GI line
        if (gi) {
          giLinesToSave.push(
            giLineRepo.create({
              goodsIssueId: gi.id,
              lineNo: lineNo++,
              productionOrderMaterialId: mat.id,
              itemId: mat.itemId,
              qtyIssued: toIssue.toFixed(3),
              salesOrderLineId: null,
              serialId: null,
              vehicleId: null,
            } as any),
          );
        }

        const balance = balanceMap.get(mat.itemId);
        const unitCost = Number(balance?.avgUnitCost || 0);

        if (!isService && gi) {
          // Inventory: deduct on-hand + reserved
          if (balance) {
            const newOnHand = Math.max(
              0,
              Number(balance.qtyOnHand || 0) - toIssue,
            );
            const newReserved = Math.max(
              0,
              Number(balance.qtyReserved || 0) - toIssue,
            );
            balance.qtyOnHand = newOnHand.toFixed(3);
            balance.qtyReserved = newReserved.toFixed(3);
            const newValue = newOnHand * Number(balance.avgUnitCost || 0);
            balance.inventoryValue = newValue.toFixed(3);
            balancesToSave.push(balance);
          }

          txnsToSave.push(
            txnRepo.create({
              transactionType: 'ISSUE',
              documentType: 'GOODS_ISSUE',
              documentId: gi.id,
              itemId: mat.itemId,
              warehouseCode: warehouseCode ?? null,
              qtyIn: '0.000',
              qtyOut: toIssue.toFixed(3),
              unitCost: unitCost.toFixed(3),
              transactionDate: issueDate,
              notes: `Auto GI cho LSX ${order.referenceNo}`,
              createdBy: null,
            } as any),
          );
        }

        // Update material qty_issued
        mat.qtyIssued = (qtyIssued + toIssue).toFixed(3) as any;
        updatedMaterials.push(mat);
      }

      if (giLinesToSave.length > 0) await giLineRepo.save(giLinesToSave);
      if (balancesToSave.length > 0) await balanceRepo.save(balancesToSave);
      if (txnsToSave.length > 0) await txnRepo.save(txnsToSave);
      if (updatedMaterials.length > 0)
        await materialRepo.save(updatedMaterials);

      // Transition status
      if (order.status === 'CONFIRMED') {
        order.status = 'IN_PROGRESS';
        await productionRepo.save(order);
      }

      return {
        message: gi
          ? `Bắt đầu sản xuất thành công (Đã tạo phiếu ${gi.issueNo})`
          : 'Bắt đầu sản xuất thành công (Không có vật tư cần xuất thêm)',
        data: {
          id: order.id,
          referenceNo: order.referenceNo,
          status: order.status,
          goodsIssueId: gi?.id || null,
          goodsIssueNo: gi?.issueNo || null,
          qtyToManufacture,
        },
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // COMPLETE PRODUCTION — auto-receipt thành phẩm + cập nhật qtyProduced + status
  // ─────────────────────────────────────────────────────────────────────────────
  async completeProduction(id: string, dto: CompleteProductionDto) {
    return this.dataSource.transaction(async (manager) => {
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const materialRepo = manager.getRepository(ErpProductionOrderMaterial);
      const balanceRepo = manager.getRepository(ErpInventoryBalance);
      const txnRepo = manager.getRepository(ErpInventoryTransaction);
      const grRepo = manager.getRepository(ErpGoodsReceipt);
      const grLineRepo = manager.getRepository(ErpGoodsReceiptLine);
      const itemRepo = manager.getRepository(ErpInventoryItem);
      const serialRepo = manager.getRepository(ErpInventoryTrackingSerial);
      const vehicleRepo = manager.getRepository(ErpVehicle);

      const order = await productionRepo.findOne({
        where: { id, isDeleted: false },
      });
      if (!order) throw new NotFoundException('Không tìm thấy lệnh sản xuất');
      if (order.status !== 'IN_PROGRESS') {
        throw new BadRequestException(
          'Chỉ có thể hoàn thành lệnh ở trạng thái IN_PROGRESS',
        );
      }

      const qtyToProduce = Number(order.qtyToProduce || 0);
      const qtyProducedSoFar = Number(order.qtyProduced || 0);
      const qtyFinished = Number(dto.qtyFinished);

      if (qtyFinished <= 0)
        throw new BadRequestException('Số lượng hoàn thành phải lớn hơn 0');
      if (qtyProducedSoFar + qtyFinished > qtyToProduce + 0.0005) {
        throw new BadRequestException(
          `Số lượng hoàn thành vượt quá kế hoạch. Còn lại ${(qtyToProduce - qtyProducedSoFar).toFixed(3)}`,
        );
      }

      // Check all materials issued before completing
      const materials = await materialRepo.find({
        where: { productionOrderId: id },
      });
      const unissuedMaterial = materials.find((m) => {
        const required = Number(m.qtyRequired || 0);
        const issued = Number(m.qtyIssued || 0);
        return required > 0 && issued + 0.0005 < required;
      });
      if (unissuedMaterial) {
        throw new BadRequestException(
          'Chưa xuất đủ nguyên vật liệu cho lệnh sản xuất, không thể nhập thành phẩm',
        );
      }

      const warehouseCode =
        dto.warehouseCode ?? order.warehouseCode ?? undefined;
      const receiptDate = new Date().toISOString();

      // Load finished good item to check tracking policy
      const finishedGoodItem = await itemRepo.findOne({
        where: { id: order.finishedGoodItemId },
        relations: ['trackingPolicy'],
      });
      const trackingPolicy = (finishedGoodItem?.trackingPolicy?.code ??
        'NONE') as 'NONE' | 'SERIAL' | 'LOT' | 'VEHICLE' | 'CUSTOM';
      const identifiers = dto.identifiers ?? [];

      if (!['NONE', 'CUSTOM'].includes(trackingPolicy)) {
        if (!Number.isInteger(qtyFinished)) {
          throw new BadRequestException(
            'Mặt hàng có tracking policy bắt buộc số lượng hoàn thành là số nguyên',
          );
        }
        if (identifiers.length !== qtyFinished) {
          throw new BadRequestException(
            `Số lượng mã định danh phải bằng số lượng hoàn thành (cần ${qtyFinished}, nhận được ${identifiers.length})`,
          );
        }
      }
      if (trackingPolicy === 'VEHICLE') {
        const seenVins = new Set<string>();
        const seenEngineNos = new Set<string>();
        const seenSerials = new Set<string>();
        const seenInternalSerials = new Set<string>();
        identifiers.forEach((identifier, index) => {
          const vinNo = identifier.vinNo?.trim();
          const engineNo = identifier.engineNo?.trim();
          const serialNo = identifier.serialNo?.trim();
          const internalSerialNo = identifier.internalSerialNo?.trim();

          if (!vinNo || !engineNo || !serialNo || !internalSerialNo) {
            const missing: string[] = [];
            if (!vinNo) missing.push('Số khung (VIN)');
            if (!engineNo) missing.push('Số máy');
            if (!serialNo) missing.push('Số Serial xe');
            if (!internalSerialNo) missing.push('Số Serial nội bộ');
            throw new BadRequestException(
              `Dòng ${index + 1} còn thiếu: ${missing.join(', ')} (Bắt buộc phải có đủ 4 trường định danh)`,
            );
          }
          const vinKey = vinNo.toUpperCase();
          const engineKey = engineNo.toUpperCase();
          const serialKey = serialNo.toUpperCase();
          const internalKey = internalSerialNo.toUpperCase();
          if (seenVins.has(vinKey)) {
            throw new BadRequestException(
              `Số khung (VIN) bị trùng trong danh sách: ${vinNo}`,
            );
          }
          if (seenEngineNos.has(engineKey)) {
            throw new BadRequestException(
              `Số máy bị trùng trong danh sách: ${engineNo}`,
            );
          }
          if (seenSerials.has(serialKey)) {
            throw new BadRequestException(
              `Số Serial xe bị trùng trong danh sách: ${serialNo}`,
            );
          }
          if (seenInternalSerials.has(internalKey)) {
            throw new BadRequestException(
              `Số Serial nội bộ bị trùng trong danh sách: ${internalSerialNo}`,
            );
          }
          seenVins.add(vinKey);
          seenEngineNos.add(engineKey);
          seenSerials.add(serialKey);
          seenInternalSerials.add(internalKey);
          identifier.vinNo = vinNo;
          identifier.engineNo = engineNo;
          identifier.serialNo = serialNo;
          identifier.internalSerialNo = internalSerialNo;
        });

        const existingVehicles = await vehicleRepo
          .createQueryBuilder('vehicle')
          .select([
            'vehicle.vinNo AS "vinNo"',
            'vehicle.engineNo AS "engineNo"',
          ])
          .where('UPPER(vehicle.vinNo) IN (:...vinKeys)', {
            vinKeys: Array.from(seenVins),
          })
          .orWhere('UPPER(vehicle.engineNo) IN (:...engineKeys)', {
            engineKeys: Array.from(seenEngineNos),
          })
          .getRawMany<{ vinNo: string | null; engineNo: string | null }>();

        const duplicatedVin = existingVehicles.find(
          (row) => row.vinNo && seenVins.has(row.vinNo.toUpperCase()),
        )?.vinNo;
        if (duplicatedVin) {
          throw new BadRequestException(`Số VIN đã tồn tại: ${duplicatedVin}`);
        }

        const duplicatedEngineNo = existingVehicles.find(
          (row) =>
            row.engineNo && seenEngineNos.has(row.engineNo.toUpperCase()),
        )?.engineNo;
        if (duplicatedEngineNo) {
          throw new BadRequestException(
            `Số máy đã tồn tại: ${duplicatedEngineNo}`,
          );
        }
      }
      if (trackingPolicy === 'SERIAL') {
        identifiers.forEach((identifier, index) => {
          if (!identifier.serialNo && !identifier.internalSerialNo) {
            throw new BadRequestException(
              `Thiếu serial number tại mã định danh ${index + 1}`,
            );
          }
        });
      }
      if (trackingPolicy === 'LOT') {
        identifiers.forEach((identifier, index) => {
          if (!identifier.lotNo) {
            throw new BadRequestException(
              `Thiếu lot number tại mã định danh ${index + 1}`,
            );
          }
        });
      }
      const today = new Date();
      const ymd = getGMT7YearMonthDayString(today);
      const grPrefix = `NK-${ymd}-`;
      const latestGr = await grRepo
        .createQueryBuilder('gr')
        .where('gr.receiptNo LIKE :prefix', { prefix: `${grPrefix}%` })
        .orderBy('LENGTH(gr.receiptNo)', 'DESC')
        .addOrderBy('gr.receiptNo', 'DESC')
        .getOne();
      const latestSeq = latestGr?.receiptNo?.slice(grPrefix.length) ?? '000';
      const grNo = `${grPrefix}${String(Number(latestSeq || '0') + 1).padStart(3, '0')}`;

      const gr = (await grRepo.save(
        grRepo.create({
          receiptNo: grNo,
          productionOrderId: id,
          receiptDate,
          status: 'POSTED',
          remarks: `Nhập thành phẩm LSX ${order.referenceNo} — ${qtyFinished} SP`,
          supplierId: null,
          purchaseOrderId: null,
        } as any),
      )) as unknown as ErpGoodsReceipt;

      // Extract attributes from BOM snapshot
      const bomAttributes = (order.outputMetadata?.bomAttributes ??
        {}) as Record<string, any>;
      const bomGlobalAttributes = (order.outputMetadata?.bomGlobalAttributes ??
        {}) as Record<string, any>;
      const bomAttributeDetails = (order.outputMetadata?.bomAttributeDetails ??
        []) as Array<any>;

      const mergedBomAttributes: Record<string, any> = {};
      for (const [k, v] of Object.entries(bomGlobalAttributes)) {
        if (v !== null && v !== undefined && v !== '') {
          mergedBomAttributes[k] = v;
        }
      }
      for (const [k, v] of Object.entries(bomAttributes)) {
        if (v !== null && v !== undefined && v !== '') {
          mergedBomAttributes[k] = v;
        }
      }
      for (const item of bomAttributeDetails) {
        if (
          item.code &&
          item.value !== null &&
          item.value !== undefined &&
          item.value !== ''
        ) {
          mergedBomAttributes[item.code] = item.value;
        }
      }

      await EntityCustomFieldsHelper.saveInTx(manager, 'GOODS_RECEIPT', gr.id, {
        ...mergedBomAttributes,
        category: 'PRODUCTION',
      });

      // Build declaredSerials array for the goods receipt line
      const declaredSerials: Array<{
        serialNo: string;
        vinNo?: string | null;
        engineNo?: string | null;
        internalSerialNo?: string | null;
        notes?: string | null;
        lotNo?: string | null;
        attributes?: Record<string, string> | null;
      }> = [];

      if (trackingPolicy === 'VEHICLE') {
        for (const identifier of identifiers) {
          const finalAttributes: Record<string, any> = {
            ...mergedBomAttributes,
            ...(identifier.attributes ?? {}),
            vinNo: identifier.vinNo?.trim() || '',
            engineNo: identifier.engineNo?.trim() || '',
            vehicleSerialNo: identifier.serialNo?.trim() || '',
            internalSerialNo: identifier.internalSerialNo?.trim() || '',
          };
          declaredSerials.push({
            serialNo: identifier.serialNo?.trim() || '',
            vinNo: identifier.vinNo?.trim() || null,
            engineNo: identifier.engineNo?.trim() || null,
            internalSerialNo: identifier.internalSerialNo?.trim() || null,
            notes: identifier.notes ?? null,
            attributes:
              Object.keys(finalAttributes).length > 0 ? finalAttributes : null,
          });
        }
      } else if (trackingPolicy === 'SERIAL') {
        for (const identifier of identifiers) {
          const finalAttributes: Record<string, any> = {
            ...mergedBomAttributes,
            ...(identifier.attributes ?? {}),
            internalSerialNo: identifier.internalSerialNo?.trim() || '',
          };
          declaredSerials.push({
            serialNo:
              identifier.serialNo?.trim() ||
              identifier.internalSerialNo?.trim() ||
              '',
            internalSerialNo: identifier.internalSerialNo?.trim() || null,
            notes: identifier.notes ?? null,
            lotNo: identifier.lotNo ?? null,
            attributes:
              Object.keys(finalAttributes).length > 0 ? finalAttributes : null,
          });
        }
      } else if (trackingPolicy === 'LOT') {
        for (const identifier of identifiers) {
          declaredSerials.push({
            serialNo: identifier.lotNo?.trim() || '',
            lotNo: identifier.lotNo?.trim() || null,
            notes: identifier.notes ?? null,
            attributes:
              Object.keys(mergedBomAttributes).length > 0
                ? mergedBomAttributes
                : null,
          });
        }
      }

      const unitCost = Number(dto.unitCost ?? 0);
      const savedGrLine = (await grLineRepo.save(
        grLineRepo.create({
          goodsReceiptId: gr.id,
          lineNo: 1,
          itemId: order.finishedGoodItemId,
          qtyReceived: qtyFinished.toFixed(3),
          unitCost: unitCost.toFixed(3),
          amount: (qtyFinished * unitCost).toFixed(3),
          purchaseOrderLineId: null,
          declaredSerials: declaredSerials.length > 0 ? declaredSerials : null,
        } as any),
      )) as unknown as ErpGoodsReceiptLine;

      const vehiclesCreatedThisBatch: any[] = [];
      if (trackingPolicy === 'VEHICLE') {
        for (const identifier of identifiers) {
          const vehicle = (await vehicleRepo.save(
            vehicleRepo.create({
              vinNo: identifier.vinNo,
              engineNo: identifier.engineNo,
              finishedGoodItemId: order.finishedGoodItemId,
              productionOrderId: order.id,
              assemblyDate: receiptDate,
              status: 'ASSEMBLED',
              notes: identifier.notes ?? null,
            } as any),
          )) as unknown as ErpVehicle;
          vehiclesCreatedThisBatch.push(vehicle);

          const finalAttributes = {
            ...mergedBomAttributes,
            ...(identifier.attributes ?? {}),
          };

          await serialRepo.save(
            serialRepo.create({
              itemId: order.finishedGoodItemId,
              serialNo:
                identifier.serialNo?.trim() ||
                identifier.engineNo?.trim() ||
                identifier.vinNo?.trim(),
              status: 'IN_STOCK',
              vinId: vehicle.id,
              receiptLineId: savedGrLine.id,
              productionOrderId: order.id,
              salesOrderLineId: null,
              goodsIssueLineId: null,
              notes: identifier.notes ?? null,
              attributes:
                Object.keys(finalAttributes).length > 0
                  ? finalAttributes
                  : null,
            } as any),
          );
        }
      }

      // === FIFO SERIAL ASSIGNMENT (Bước 4: As-Built BOM) ===
      // Sau khi tạo xong xe thành phẩm, tự động gán serial linh kiện
      // theo thứ tự FIFO cho từng xe vừa tạo.
      //
      // Chỉ chạy khi:
      //   1. trackingPolicy = VEHICLE (xe thành phẩm)
      //   2. Lệnh SX có bomId trong outputMetadata
      //   3. BOM có ít nhất 1 dòng với item policy = SERIAL hoặc CUSTOM
      if (trackingPolicy === 'VEHICLE') {
        const bomId = order.outputMetadata?.bomId as string | undefined;
        if (!bomId) {
          // Không có BOM → bỏ qua, không block việc hoàn thành SX
          console.warn(
            `[As-Built] MO ${order.referenceNo} không có bomId trong outputMetadata — bỏ qua FIFO assignment`,
          );
        } else {
          const assignmentRepo = manager.getRepository(
            ErpProductionOrderSerialAssignment,
          );
          const bomLineRepo = manager.getRepository(ErpBomLine);

          // Lấy toàn bộ BOM lines của lệnh SX này
          const bomLines = await bomLineRepo.find({ where: { bomId } });
          const serialItemIds = bomLines
            .filter((l) => l.componentItemId)
            .map((l) => l.componentItemId as string);

          // Tìm tracking policy của từng linh kiện trong BOM
          let serialPolicyItemIds: string[] = [];
          if (serialItemIds.length > 0) {
            const policyRows = await manager.query(
              `SELECT i.id
               FROM erp_inventory_items i
               JOIN erp_tracking_policies p ON p.id = i.tracking_policy_id
               WHERE i.id = ANY($1::uuid[])
                 AND p.code IN ('SERIAL', 'CUSTOM')`,
              [serialItemIds],
            );
            serialPolicyItemIds = policyRows.map((r: any) => r.id);
          }

          // Với từng xe vừa tạo trong lần hoàn thành này
          for (const vehicleCreated of vehiclesCreatedThisBatch) {
            for (const line of bomLines) {
              if (!line.componentItemId) continue;
              if (!serialPolicyItemIds.includes(line.componentItemId)) continue;

              const qty = Math.max(
                1,
                Math.round(Number(line.qtyRequired ?? 1)),
              );

              // FIFO: lấy serial IN_STOCK cũ nhất, chưa bị gán vào xe nào
              // (vin_id luôn null với SERIAL items theo thiết kế)
              const availableSerials = await serialRepo.find({
                where: { itemId: line.componentItemId, status: 'IN_STOCK' },
                order: { createdAt: 'ASC' }, // Cũ nhất trước
                take: qty,
              });

              for (const serial of availableSerials) {
                // Ghi As-Built BOM record — KHÔNG set vin_id trên serial linh kiện
                await assignmentRepo.save(
                  assignmentRepo.create({
                    productionOrderId: order.id,
                    vehicleId: vehicleCreated.id,
                    bomLineId: line.id,
                    serialId: serial.id,
                    assignedAt: new Date(),
                    assignmentSource: 'AUTO_FIFO',
                    checkpointId: null,
                    workerId: null,
                  } as any),
                );

                // Update status serial linh kiện: IN_STOCK → ASSEMBLED
                await serialRepo.update(serial.id, {
                  status: 'ASSEMBLED',
                } as any);
              }
            }
          }
        }
      }
      // === END FIFO SERIAL ASSIGNMENT ===

      if (trackingPolicy === 'SERIAL') {
        for (const identifier of identifiers) {
          const finalAttributes = {
            ...mergedBomAttributes,
            ...(identifier.attributes ?? {}),
          };
          await serialRepo.save(
            serialRepo.create({
              itemId: order.finishedGoodItemId,
              serialNo: identifier.serialNo,
              status: 'IN_STOCK',
              vinId: null,
              receiptLineId: savedGrLine.id,
              productionOrderId: order.id,
              salesOrderLineId: null,
              goodsIssueLineId: null,
              notes: identifier.notes ?? null,
              attributes:
                Object.keys(finalAttributes).length > 0
                  ? finalAttributes
                  : null,
            } as any),
          );
        }
      }

      // Inventory balance update for finished good
      const balanceWhere: any = {
        itemId: order.finishedGoodItemId,
        ...(warehouseCode ? { warehouseCode } : {}),
      };
      let fgBalance: ErpInventoryBalance | null = await balanceRepo.findOne({
        where: balanceWhere,
      });
      const currentQty = Number(fgBalance?.qtyOnHand || 0);
      const currentValue = Number(fgBalance?.inventoryValue || 0);
      const newValue = currentValue + qtyFinished * unitCost;
      const newQty = currentQty + qtyFinished;
      const newAvgCost = newQty > 0 ? newValue / newQty : 0;

      if (!fgBalance) {
        const saved = (await balanceRepo.save(
          balanceRepo.create({
            itemId: order.finishedGoodItemId,
            warehouseCode: warehouseCode ?? null,
            qtyOnHand: newQty.toFixed(3),
            qtyReserved: '0.000',
            avgUnitCost: newAvgCost.toFixed(3),
            inventoryValue: newValue.toFixed(3),
          } as any),
        )) as unknown as ErpInventoryBalance;
        fgBalance = saved;
      } else {
        fgBalance.qtyOnHand = newQty.toFixed(3);
        fgBalance.avgUnitCost = newAvgCost.toFixed(3);
        fgBalance.inventoryValue = newValue.toFixed(3);
        await balanceRepo.save(fgBalance);
      }

      await txnRepo.save(
        txnRepo.create({
          transactionType: 'RECEIPT',
          documentType: 'GOODS_RECEIPT',
          documentId: gr.id,
          itemId: order.finishedGoodItemId,
          warehouseCode: warehouseCode ?? null,
          qtyIn: qtyFinished.toFixed(3),
          qtyOut: '0.000',
          unitCost: unitCost.toFixed(3),
          transactionDate: receiptDate,
          notes: `Auto GR cho LSX ${order.referenceNo}`,
          createdBy: null,
        } as any),
      );

      // Update MO qty_produced + status
      const newQtyProduced = parseFloat(
        (qtyProducedSoFar + qtyFinished).toFixed(3),
      );
      const isFullyComplete = newQtyProduced >= qtyToProduce - 0.0005;
      order.qtyProduced = newQtyProduced.toFixed(3) as any;
      order.status = isFullyComplete ? 'COMPLETED' : 'IN_PROGRESS';
      const savedOrder = await productionRepo.save(order);

      return {
        message: isFullyComplete
          ? 'Hoàn thành sản xuất'
          : 'Ghi nhận sản phẩm thành công',
        data: {
          id: savedOrder.id,
          referenceNo: savedOrder.referenceNo,
          status: savedOrder.status,
          qtyToProduce: savedOrder.qtyToProduce,
          qtyProduced: savedOrder.qtyProduced,
          goodsReceiptId: gr.id,
          goodsReceiptNo: gr.receiptNo,
          finishedGoodItemId: order.finishedGoodItemId,
          finishedGoodItemName: finishedGoodItem?.itemName ?? null,
          qtyFinished,
        },
      };
    });
  }

  async exportXlsx(id: string): Promise<Buffer> {
    const orderRes = await this.findOne(id);
    const order = orderRes.data;

    const companyProfile = await this.companyProfileService.getProfile();

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('LenhSanXuat');

    const defaultFont = { name: 'Times New Roman', size: 11 };

    // Header setup
    sheet.getColumn('A').width = 5;
    sheet.getColumn('B').width = 30;
    sheet.getColumn('C').width = 18;
    sheet.getColumn('D').width = 10;
    sheet.getColumn('E').width = 12;
    sheet.getColumn('F').width = 12;
    sheet.getColumn('G').width = 15;
    sheet.getColumn('H').width = 18;

    // Row 1: Company
    sheet.mergeCells('A1:H1');
    sheet.getCell('A1').value = (
      companyProfile?.companyName || 'Đơn vị: ............................'
    ).toUpperCase();
    sheet.getCell('A1').font = { ...defaultFont, bold: true };
    sheet.getCell('A1').alignment = {
      vertical: 'middle',
      horizontal: 'left',
      wrapText: true,
    };
    sheet.getRow(1).height = 25;

    // Row 2: Address
    sheet.mergeCells('A2:H2');
    sheet.getCell('A2').value =
      companyProfile?.address || 'Địa chỉ: ............................';
    sheet.getCell('A2').font = defaultFont;
    sheet.getCell('A2').alignment = {
      vertical: 'top',
      horizontal: 'left',
      wrapText: true,
    };
    sheet.getRow(2).height = 35;

    // Row 3: Title
    sheet.mergeCells('A4:H4');
    sheet.getCell('A4').value = 'LỆNH SẢN XUẤT';
    sheet.getCell('A4').font = { ...defaultFont, bold: true, size: 16 };
    sheet.getCell('A4').alignment = {
      vertical: 'middle',
      horizontal: 'center',
    };

    // Row 4: Date
    const orderDate = order.createdAt ? new Date(order.createdAt) : new Date();
    sheet.mergeCells('A5:H5');
    sheet.getCell('A5').value =
      `Ngày ${format(orderDate, 'dd')} tháng ${format(orderDate, 'MM')} năm ${format(orderDate, 'yyyy')}`;
    sheet.getCell('A5').font = { ...defaultFont, italic: true };
    sheet.getCell('A5').alignment = {
      vertical: 'middle',
      horizontal: 'center',
    };

    // Info
    sheet.addRow([]);
    const infoRow1 = sheet.addRow([`- Số lệnh: ${order.referenceNo}`]);
    sheet.mergeCells(`A${infoRow1.number}:H${infoRow1.number}`);
    infoRow1.getCell('A').alignment = { wrapText: true, vertical: 'middle' };

    const infoRow2 = sheet.addRow([
      `- Thành phẩm: ${order.finishedGoodItemName || ''}`,
    ]);
    sheet.mergeCells(`A${infoRow2.number}:H${infoRow2.number}`);
    infoRow2.getCell('A').alignment = { wrapText: true, vertical: 'middle' };

    const infoRow3 = sheet.addRow([
      `- Số lượng sản xuất: ${order.qtyToProduce}      Kho: ${order.warehouseCode || '..................'}`,
    ]);
    sheet.mergeCells(`A${infoRow3.number}:H${infoRow3.number}`);
    infoRow3.getCell('A').alignment = { wrapText: true, vertical: 'middle' };

    const pStart = order.plannedStartDate
      ? format(new Date(order.plannedStartDate), 'dd/MM/yyyy')
      : '...';
    const pEnd = order.plannedEndDate
      ? format(new Date(order.plannedEndDate), 'dd/MM/yyyy')
      : '...';
    const infoRow4 = sheet.addRow([
      `- Kế hoạch: Từ ngày ${pStart} đến ngày ${pEnd}`,
    ]);
    sheet.mergeCells(`A${infoRow4.number}:H${infoRow4.number}`);
    infoRow4.getCell('A').alignment = { wrapText: true, vertical: 'middle' };

    sheet.addRow([]);

    // Table Headers
    const headerRow1 = sheet.addRow([
      'STT',
      'Tên, nhãn hiệu, quy cách...',
      'Mã số',
      'Đơn vị tính',
      'Số lượng',
      '',
      'Đơn giá',
      'Thành tiền',
    ]);
    const headerRow2 = sheet.addRow([
      '',
      '',
      '',
      '',
      'Yêu cầu',
      'Đã xuất',
      '',
      '',
    ]);
    const headerRow3 = sheet.addRow(['A', 'B', 'C', 'D', '1', '2', '3', '4']);

    sheet.mergeCells(`A${headerRow1.number}:A${headerRow2.number}`);
    sheet.mergeCells(`B${headerRow1.number}:B${headerRow2.number}`);
    sheet.mergeCells(`C${headerRow1.number}:C${headerRow2.number}`);
    sheet.mergeCells(`D${headerRow1.number}:D${headerRow2.number}`);
    sheet.mergeCells(`E${headerRow1.number}:F${headerRow1.number}`);
    sheet.mergeCells(`G${headerRow1.number}:G${headerRow2.number}`);
    sheet.mergeCells(`H${headerRow1.number}:H${headerRow2.number}`);

    [headerRow1, headerRow2, headerRow3].forEach((row) => {
      row.eachCell((cell) => {
        cell.font = { ...defaultFont, bold: row !== headerRow3 };
        cell.alignment = {
          vertical: 'middle',
          horizontal: 'center',
          wrapText: true,
        };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });

    let totalQtyReq = 0;
    let totalQtyIss = 0;
    let totalAmount = 0;

    (order.materials || []).forEach((mat, index) => {
      const m = mat as any;
      const qtyReq = Number(m.qtyRequired) || 0;
      const qtyIss = Number(m.qtyIssued) || 0;
      const cost = Number(m.unitCost) || 0;
      const amount = Number(m.amount) || 0;
      totalQtyReq += qtyReq;
      totalQtyIss += qtyIss;
      totalAmount += amount;

      const row = sheet.addRow([
        index + 1,
        m.itemName || '',
        m.itemCode || m.itemId || '',
        '',
        qtyReq,
        qtyIss,
        cost,
        amount,
      ]);
      row.eachCell((cell, colNum) => {
        cell.font = defaultFont;
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
        if (colNum === 1 || colNum === 3 || colNum === 4) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else if (colNum >= 5) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = '#,##0.00';
        } else {
          cell.alignment = {
            vertical: 'middle',
            horizontal: 'left',
            wrapText: true,
          };
        }
      });
    });

    const summaryRow = sheet.addRow([
      'Cộng',
      '',
      '',
      '',
      totalQtyReq,
      totalQtyIss,
      'x',
      totalAmount,
    ]);
    sheet.mergeCells(`A${summaryRow.number}:D${summaryRow.number}`);
    summaryRow.eachCell((cell, colNum) => {
      cell.font = { ...defaultFont, bold: true };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      if (colNum === 1 || colNum === 7) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNum === 5 || colNum === 6 || colNum === 8) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0.00';
      }
    });

    sheet.addRow([]);
    const dateRow = sheet.addRow([
      '',
      '',
      '',
      '',
      '',
      '',
      `Ngày ${format(orderDate, 'dd')} tháng ${format(orderDate, 'MM')} năm ${format(orderDate, 'yyyy')}`,
    ]);
    sheet.mergeCells(`G${dateRow.number}:H${dateRow.number}`);
    dateRow.getCell('G').font = { ...defaultFont, italic: true };
    dateRow.getCell('G').alignment = {
      vertical: 'middle',
      horizontal: 'center',
    };

    const signRow1 = sheet.addRow([
      'Người lập phiếu',
      '',
      'Thủ kho',
      '',
      'Quản đốc phân xưởng',
      '',
      'Giám đốc',
      '',
    ]);
    sheet.mergeCells(`A${signRow1.number}:B${signRow1.number}`);
    sheet.mergeCells(`C${signRow1.number}:D${signRow1.number}`);
    sheet.mergeCells(`E${signRow1.number}:F${signRow1.number}`);
    sheet.mergeCells(`G${signRow1.number}:H${signRow1.number}`);
    signRow1.eachCell((cell) => {
      cell.font = { ...defaultFont, bold: true };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center',
        wrapText: true,
      };
    });

    const signRow2 = sheet.addRow([
      '(Ký, họ tên)',
      '',
      '(Ký, họ tên)',
      '',
      '(Ký, họ tên)',
      '',
      '(Ký, họ tên)',
      '',
    ]);
    sheet.mergeCells(`A${signRow2.number}:B${signRow2.number}`);
    sheet.mergeCells(`C${signRow2.number}:D${signRow2.number}`);
    sheet.mergeCells(`E${signRow2.number}:F${signRow2.number}`);
    sheet.mergeCells(`G${signRow2.number}:H${signRow2.number}`);
    signRow2.eachCell((cell) => {
      cell.font = { ...defaultFont, italic: true, size: 10 };
      cell.alignment = {
        vertical: 'top',
        horizontal: 'center',
        wrapText: true,
      };
    });
    sheet.getRow(signRow2.number).height = 30;

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  // --- Shop Floor APIs ---
  async handleShopFloorScan(dto: any) {
    // Stub implementation cho giai đoạn 2
    // Dự kiến logic:
    // 1. Dựa vào vehicleId, componentItemId (hoặc BOM line)
    // 2. Scan barcode -> tìm inventory tracking serial
    // 3. Tạo record ErpProductionOrderSerialAssignment với source='QR_SCAN'/'MANUAL_SCAN'
    //    và update status serial -> ASSEMBLED.

    // Tạm thời ném lỗi NotImplemented
    throw new Error(
      'Tính năng Scan Shop Floor chưa được triển khai (Giai đoạn 2)',
    );
  }

  async getColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filtersStr?: string,
  ) {
    const qb = this.productionOrderRepository.createQueryBuilder('po');
    qb.where('po.isDeleted = :isDeleted', { isDeleted: false });

    let selectField = '';

    if (column === 'reference_no') selectField = 'po.referenceNo';
    else if (column === 'status') selectField = 'po.status';
    else if (column === 'planned_start_date')
      selectField = 'po.plannedStartDate';
    else if (column === 'planned_end_date') selectField = 'po.plannedEndDate';
    else if (column === 'qty_produced') selectField = 'po.qtyProduced';
    else if (column === 'finished_good_item_name') {
      qb.leftJoin(ErpInventoryItem, 'item', 'item.id = po.finishedGoodItemId');
      selectField = 'item.itemName';
    } else if (column === 'bomVersion') {
      qb.leftJoin(ErpBom, 'b', "b.id::text = (po.outputMetadata->>'bomId')");
      selectField =
        "b.bomName || ' (v' || COALESCE(b.version::text, '?') || ')'";
    } else return { items: [], total: 0 };

    qb.select(`DISTINCT ${selectField}`, 'value');
    qb.andWhere(`${selectField} IS NOT NULL`);
    qb.andWhere(`CAST(${selectField} AS TEXT) != ''`);

    if (filtersStr) {
      try {
        const filters = JSON.parse(filtersStr) as Record<string, string[]>;
        for (const [col, vals] of Object.entries(filters)) {
          if (!vals || vals.length === 0) continue;
          if (col === column) continue;

          if (col === 'status')
            qb.andWhere(`po.status IN (:...vals_${col})`, {
              [`vals_${col}`]: vals,
            });
          else if (col === 'reference_no')
            qb.andWhere(`po.referenceNo IN (:...vals_${col})`, {
              [`vals_${col}`]: vals,
            });
        }
      } catch (e) {}
    }

    if (search) {
      if (column === 'qty_produced') {
        applyNumberSearchFilter(qb, selectField, search, 'search');
      } else {
        qb.andWhere(`CAST(${selectField} AS TEXT) ILIKE :search`, {
          search: `%${search}%`,
        });
      }
    }

    qb.orderBy('value', 'ASC');

    const raw = await qb.getRawMany();
    const total = raw.length;
    const items = raw
      .slice((page - 1) * pageSize, page * pageSize)
      .map((r) => String(r.value));

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async updateProducedVehicles(id: string, dto: UpdateProducedVehiclesDto) {
    return this.dataSource.transaction(async (manager) => {
      const vehicleRepo = manager.getRepository(ErpVehicle);
      const serialRepo = manager.getRepository(ErpInventoryTrackingSerial);
      const productionRepo = manager.getRepository(ErpProductionOrder);
      const grLineRepo = manager.getRepository(ErpGoodsReceiptLine);

      const order = await productionRepo.findOne({
        where: { id, isDeleted: false },
      });
      if (!order) throw new NotFoundException('Không tìm thấy lệnh sản xuất');

      const vehicles = dto.vehicles || [];
      if (vehicles.length === 0) {
        return { message: 'Không có xe nào cần cập nhật', data: [] };
      }

      const updatedResults: Array<{
        id: string;
        vinNo: string;
        engineNo: string;
        notes: string | null;
      }> = [];

      for (const item of vehicles) {
        const vehicle = await vehicleRepo.findOne({
          where: { id: item.id, productionOrderId: id },
        });

        if (!vehicle) {
          // Check if item.id matches a tracking serial directly (for non-vehicle policy)
          const serialItem = await serialRepo.findOne({
            where: { id: item.id, productionOrderId: id },
          });
          if (!serialItem) continue;

          const currentAttrs = (serialItem.attributes || {}) as Record<
            string,
            any
          >;
          if (item.internalSerialNo !== undefined) {
            if (item.internalSerialNo.trim()) {
              currentAttrs['internalSerialNo'] = item.internalSerialNo.trim();
            } else {
              delete currentAttrs['internalSerialNo'];
            }
          }
          if (item.serialNo !== undefined && item.serialNo.trim()) {
            serialItem.serialNo = item.serialNo.trim();
          } else if (
            item.internalSerialNo !== undefined &&
            item.internalSerialNo.trim()
          ) {
            serialItem.serialNo = item.internalSerialNo.trim();
          }
          if (item.notes !== undefined) {
            serialItem.notes = item.notes?.trim() || null;
          }
          serialItem.attributes =
            Object.keys(currentAttrs).length > 0 ? currentAttrs : null;
          await serialRepo.save(serialItem);

          if (serialItem.receiptLineId) {
            const grLine = await grLineRepo.findOne({
              where: { id: serialItem.receiptLineId },
            });
            if (grLine && Array.isArray(grLine.declaredSerials)) {
              grLine.declaredSerials = grLine.declaredSerials.map((ds) => {
                if (
                  ds.serialNo === serialItem.serialNo ||
                  ds.attributes?.internalSerialNo ===
                    currentAttrs['internalSerialNo']
                ) {
                  return {
                    ...ds,
                    serialNo: serialItem.serialNo,
                    notes: serialItem.notes,
                    attributes: serialItem.attributes as any,
                  };
                }
                return ds;
              });
              await grLineRepo.save(grLine);
            }
          }

          updatedResults.push({
            id: serialItem.id,
            vinNo: '',
            engineNo: '',
            notes: serialItem.notes,
          });
          continue;
        }

        const oldVin = vehicle.vinNo;
        if (item.vinNo?.trim()) vehicle.vinNo = item.vinNo.trim();
        if (item.engineNo?.trim()) vehicle.engineNo = item.engineNo.trim();
        if (item.notes !== undefined)
          vehicle.notes = item.notes?.trim() || null;

        await vehicleRepo.save(vehicle);

        // Update corresponding serial tracking record if exists
        const serialRecord = await serialRepo.findOne({
          where: { vinId: vehicle.id },
        });
        if (serialRecord) {
          const currentAttrs = (serialRecord.attributes || {}) as Record<
            string,
            any
          >;
          if (item.serialNo !== undefined) {
            if (item.serialNo.trim()) {
              currentAttrs['vehicleSerialNo'] = item.serialNo.trim();
            } else {
              delete currentAttrs['vehicleSerialNo'];
            }
          }
          if (item.internalSerialNo !== undefined) {
            if (item.internalSerialNo.trim()) {
              currentAttrs['internalSerialNo'] = item.internalSerialNo.trim();
            } else {
              delete currentAttrs['internalSerialNo'];
            }
          }
          if (item.vinNo?.trim()) {
            currentAttrs['vinNo'] = item.vinNo.trim();
          }
          if (item.engineNo?.trim()) {
            currentAttrs['engineNo'] = item.engineNo.trim();
          }
          if (item.notes !== undefined) {
            serialRecord.notes = item.notes?.trim() || null;
          }
          serialRecord.attributes =
            Object.keys(currentAttrs).length > 0 ? currentAttrs : null;
          await serialRepo.save(serialRecord);

          // Synchronize with Goods Receipt Line declaredSerials
          if (serialRecord.receiptLineId) {
            const grLine = await grLineRepo.findOne({
              where: { id: serialRecord.receiptLineId },
            });
            if (grLine && Array.isArray(grLine.declaredSerials)) {
              grLine.declaredSerials = grLine.declaredSerials.map((ds) => {
                const attrs = ds.attributes || {};
                const matchVin =
                  attrs.vinNo &&
                  (attrs.vinNo === oldVin || attrs.vinNo === vehicle.vinNo);
                const matchSerial =
                  ds.serialNo &&
                  (ds.serialNo === serialRecord.serialNo ||
                    ds.serialNo === oldVin);
                if (matchVin || matchSerial) {
                  const nextAttrs = {
                    ...attrs,
                    ...(item.vinNo?.trim() ? { vinNo: item.vinNo.trim() } : {}),
                    ...(item.engineNo?.trim()
                      ? { engineNo: item.engineNo.trim() }
                      : {}),
                    ...(item.serialNo !== undefined
                      ? item.serialNo.trim()
                        ? { vehicleSerialNo: item.serialNo.trim() }
                        : {}
                      : {}),
                    ...(item.internalSerialNo !== undefined
                      ? item.internalSerialNo.trim()
                        ? { internalSerialNo: item.internalSerialNo.trim() }
                        : {}
                      : {}),
                  };
                  return {
                    ...ds,
                    serialNo:
                      item.serialNo?.trim() ||
                      item.vinNo?.trim() ||
                      vehicle.vinNo ||
                      ds.serialNo,
                    notes:
                      item.notes !== undefined
                        ? item.notes?.trim() || null
                        : ds.notes,
                    attributes:
                      Object.keys(nextAttrs).length > 0 ? nextAttrs : null,
                  };
                }
                return ds;
              });
              await grLineRepo.save(grLine);
            }
          }
        }

        updatedResults.push({
          id: vehicle.id,
          vinNo: vehicle.vinNo,
          engineNo: vehicle.engineNo,
          notes: vehicle.notes,
        });
      }

      return {
        message: `Cập nhật thông tin ${updatedResults.length} xe thành công`,
        data: updatedResults,
      };
    });
  }
}
