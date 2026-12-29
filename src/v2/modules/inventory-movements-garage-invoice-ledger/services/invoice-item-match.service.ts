import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';

import { EntityManager, In } from 'typeorm';

import { normalizeVietnamese } from '@/v2/core/platform/base';
import { GarageItem } from '@/v2/modules/items-garage/entities/garage-item.entity';
import { InvoiceItemLinkGarage } from '../entities/invoice-item-link-garage.entity';
import { ItemInvoiceAliasGarage } from '../entities/item-invoice-alias-garage.entity';

/** Dòng hóa đơn kèm thông tin cần để ghép và ghi kho hóa đơn. */
export interface InvoiceLineRow {
  id: string;
  invoiceId: string;
  direction: string;
  description: string | null;
  itemCode: string | null;
  unit: string | null;
  quantity: string | null;
  unitPrice: string | null;
  preVatAmount: string | null;
}

const ALIAS_MAX = 500;
const NAME_MAX = 255;

/** Mã mà kho hóa đơn ghi cho một liên kết: món ghi trên hóa đơn nếu là dòng thay thế, không thì mã đã ghép. */
export const stockCodeOf = (link: {
  itemCode: string | null;
  invoiceItemCode?: string | null;
}): string | null => link.invoiceItemCode ?? link.itemCode;

export const aliasOf = (description: string | null | undefined): string =>
  normalizeVietnamese(description ?? '').slice(0, ALIAS_MAX);

const unitKey = (unit: string | null | undefined): string =>
  (unit ?? '').trim().toLowerCase();

/** Đơn giá trước thuế của dòng: lấy đơn giá, thiếu thì chia thành tiền trước thuế cho số lượng. */
export function lineUnitCost(
  line: Pick<InvoiceLineRow, 'unitPrice' | 'quantity' | 'preVatAmount'>,
): number {
  const price = Number(line.unitPrice);
  if (Number.isFinite(price) && price > 0) return price;
  const qty = Number(line.quantity);
  const amount = Number(line.preVatAmount);
  return qty > 0 && Number.isFinite(amount) && amount > 0
    ? Math.round((amount / qty) * 100) / 100
    : 0;
}

/**
 * Ghép dòng hóa đơn với mã hàng garage. Tự ghép theo hai cách, theo thứ tự: mã trên hóa đơn trùng mã danh mục,
 * rồi tên hàng (đã chuẩn hóa) kèm đơn vị trùng một tên đã học. Không ghép theo tên danh mục và không tự tạo mã.
 * Ghép tay thì nhớ tên của dòng để các hóa đơn sau tự ghép.
 */
@Injectable()
export class InvoiceItemMatchService {
  /** Dòng có số lượng dương của các hóa đơn, chưa có liên kết. */
  async findUnlinkedLines(
    m: EntityManager,
    invoiceIds: string[],
  ): Promise<InvoiceLineRow[]> {
    if (invoiceIds.length === 0) return [];
    return (await m.query(
      `SELECT ii."id", ii."invoice_id" AS "invoiceId", inv."direction",
              ii."description", ii."item_code" AS "itemCode", ii."unit",
              ii."quantity", ii."unit_price" AS "unitPrice",
              ii."pre_vat_amount" AS "preVatAmount"
         FROM "finance_invoice_items" ii
         JOIN "finance_invoices" inv ON inv."id" = ii."invoice_id"
         LEFT JOIN "invoice_item_links_garage" l ON l."invoice_item_id" = ii."id"
        WHERE ii."invoice_id" = ANY($1::uuid[])
          AND l."id" IS NULL
          AND COALESCE(ii."quantity", 0) > 0`,
      [invoiceIds],
    )) as InvoiceLineRow[];
  }

  /** Mọi dòng hiện có của một hóa đơn, để đối chiếu với liên kết đã lưu. */
  async findInvoiceLines(
    m: EntityManager,
    invoiceId: string,
  ): Promise<InvoiceLineRow[]> {
    return (await m.query(
      `SELECT ii."id", ii."invoice_id" AS "invoiceId", inv."direction",
              ii."description", ii."item_code" AS "itemCode", ii."unit",
              ii."quantity", ii."unit_price" AS "unitPrice",
              ii."pre_vat_amount" AS "preVatAmount"
         FROM "finance_invoice_items" ii
         JOIN "finance_invoices" inv ON inv."id" = ii."invoice_id"
        WHERE ii."invoice_id" = $1`,
      [invoiceId],
    )) as InvoiceLineRow[];
  }

  async findLine(m: EntityManager, itemId: string): Promise<InvoiceLineRow> {
    const rows = (await m.query(
      `SELECT ii."id", ii."invoice_id" AS "invoiceId", inv."direction",
              ii."description", ii."item_code" AS "itemCode", ii."unit",
              ii."quantity", ii."unit_price" AS "unitPrice",
              ii."pre_vat_amount" AS "preVatAmount"
         FROM "finance_invoice_items" ii
         JOIN "finance_invoices" inv ON inv."id" = ii."invoice_id"
        WHERE ii."id" = $1 AND inv."is_deleted" = false`,
      [itemId],
    )) as InvoiceLineRow[];
    if (!rows[0]) throw new NotFoundException('Không tìm thấy dòng hóa đơn.');
    return rows[0];
  }

  /** Mã hàng suy ra được của từng dòng (theo id): mã trên hóa đơn trùng danh mục, rồi tên đã học kèm đơn vị. */
  async knownCodes(
    m: EntityManager,
    lines: Pick<InvoiceLineRow, 'id' | 'itemCode' | 'description' | 'unit'>[],
  ): Promise<Map<string, string>> {
    const codes = [
      ...new Set(
        lines
          .map((l) => (l.itemCode ?? '').trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
    const byCode = new Map<string, string>();
    if (codes.length > 0) {
      const items = (await m.query(
        `SELECT "item_code" AS "itemCode" FROM "items_garage"
          WHERE "is_deleted" = false AND "is_active" = true
            AND UPPER("item_code") = ANY($1::varchar[])`,
        [codes],
      )) as { itemCode: string }[];
      for (const item of items)
        byCode.set(item.itemCode.toUpperCase(), item.itemCode);
    }

    const aliases = [
      ...new Set(lines.map((l) => aliasOf(l.description)).filter(Boolean)),
    ];
    const byAlias = new Map<string, string>();
    if (aliases.length > 0) {
      const rows = await m.find(ItemInvoiceAliasGarage, {
        where: { aliasNormalized: In(aliases), isDeleted: false },
      });
      for (const row of rows) {
        byAlias.set(
          `${row.aliasNormalized}|${unitKey(row.unit)}`,
          row.itemCode,
        );
      }
    }

    const known = new Map<string, string>();
    for (const line of lines) {
      const code =
        byCode.get((line.itemCode ?? '').trim().toUpperCase()) ??
        byAlias.get(`${aliasOf(line.description)}|${unitKey(line.unit)}`);
      if (code) known.set(line.id, code);
    }
    return known;
  }

  /** Tạo liên kết `MATCHED` cho các dòng tự ghép được. Trả số dòng vừa ghép. */
  async autoMatch(m: EntityManager, invoiceIds: string[]): Promise<number> {
    const lines = await this.findUnlinkedLines(m, invoiceIds);
    if (lines.length === 0) return 0;
    const known = await this.knownCodes(m, lines);
    const links = lines.flatMap((line) => {
      const code = known.get(line.id);
      if (!code) return [];
      return [
        m.create(InvoiceItemLinkGarage, {
          invoiceId: line.invoiceId,
          invoiceItemId: line.id,
          direction: line.direction,
          itemCode: code,
          qty: String(line.quantity),
          unitCost: String(lineUnitCost(line)),
          status: 'MATCHED',
          matchedBy: 'AUTO',
        }),
      ];
    });
    if (links.length === 0) return 0;
    // Dòng vừa được lượt khác ghép (ghép tay cùng lúc) thì bỏ qua, không làm hỏng cả lô
    const inserted = await m
      .createQueryBuilder()
      .insert()
      .into(InvoiceItemLinkGarage)
      .values(links)
      .orIgnore()
      .returning('id')
      .execute();
    return Array.isArray(inserted.raw) ? inserted.raw.length : links.length;
  }

  /**
   * Hóa đơn sửa tay thì dòng bị tạo lại với id mới: liên kết đã ghi sổ mất dòng, còn dòng mới vừa được tự ghép.
   * Nếu dòng mới cùng mã hàng, cùng số lượng (hóa đơn mua thì cùng đơn giá) thì chuyển liên kết cũ sang dòng
   * mới và bỏ liên kết vừa tự ghép, để sổ không phải đảo rồi ghi lại. Trả danh sách liên kết còn lại.
   */
  async rebindOrphans(
    m: EntityManager,
    links: InvoiceItemLinkGarage[],
    lineIds: Set<string>,
  ): Promise<InvoiceItemLinkGarage[]> {
    const fresh = links.filter(
      (l) =>
        l.status === 'MATCHED' &&
        l.matchedBy === 'AUTO' &&
        !l.postingId &&
        lineIds.has(l.invoiceItemId),
    );
    const same = (a: unknown, b: unknown) =>
      Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.0005;
    const dropped = new Set<InvoiceItemLinkGarage>();
    for (const orphan of links) {
      if (orphan.status !== 'POSTED' || lineIds.has(orphan.invoiceItemId))
        continue;
      const at = fresh.findIndex(
        (f) =>
          stockCodeOf(f) === stockCodeOf(orphan) &&
          same(f.qty, orphan.qty) &&
          (orphan.direction !== 'IN' || same(f.unitCost, orphan.unitCost)),
      );
      if (at < 0) continue;
      const [twin] = fresh.splice(at, 1);
      await m.delete(InvoiceItemLinkGarage, { id: twin.id });
      orphan.invoiceItemId = twin.invoiceItemId;
      await m.save(InvoiceItemLinkGarage, orphan);
      dropped.add(twin);
    }
    return links.filter((l) => !dropped.has(l));
  }

  /** Mã hàng đang dùng trong danh mục, theo đúng chữ hoa thường của danh mục. Không có thì 400. */
  async requireItem(m: EntityManager, itemCode: string): Promise<GarageItem> {
    const code = itemCode.trim();
    const item = await m
      .getRepository(GarageItem)
      .createQueryBuilder('e')
      .where('e.isDeleted = false AND e.isActive = true')
      .andWhere('UPPER(e.itemCode) = :code', { code: code.toUpperCase() })
      .getOne();
    if (!item) {
      throw new BadRequestException(
        `Mã hàng ${code} không có trong danh mục garage.`,
      );
    }
    return item;
  }

  /**
   * Món ghi trên hóa đơn của một dòng thay thế, để kho hóa đơn theo dõi riêng (không vào kho thật).
   * Có `code` thì phải là món chỉ có trên hóa đơn. Không có thì dùng lại món cùng tên và đơn vị, chưa có thì
   * tạo mới, lấy loại hàng, nhóm và tài khoản theo hàng thực `real`.
   */
  async resolveInvoiceItem(
    m: EntityManager,
    line: InvoiceLineRow,
    real: GarageItem,
    code?: string,
  ): Promise<GarageItem> {
    if (real.isInvoiceOnly) {
      throw new BadRequestException(
        `Mã ${real.itemCode} là món chỉ có trên hóa đơn; chọn mã hàng thực đã nhập kho.`,
      );
    }
    if (code?.trim()) {
      const item = await this.requireItem(m, code);
      if (!item.isInvoiceOnly) {
        throw new BadRequestException(
          `Mã ${item.itemCode} là hàng trong kho thật; món trên hóa đơn phải là món chỉ có trên hóa đơn.`,
        );
      }
      return item;
    }
    const itemName = (line.description ?? '').replace(/\s+/g, ' ').trim();
    if (!itemName) {
      throw new BadRequestException(
        'Dòng hóa đơn không có tên hàng nên không tạo được món trên hóa đơn.',
      );
    }
    const nameNormalized = normalizeVietnamese(itemName).slice(0, NAME_MAX);
    const repo = m.getRepository(GarageItem);
    const found = (
      await repo.find({
        where: {
          nameNormalized,
          isInvoiceOnly: true,
          isDeleted: false,
          isActive: true,
        },
      })
    ).find((item) => unitKey(item.unit) === unitKey(line.unit));
    if (found) return found;
    return repo.save(
      repo.create({
        itemCode: `HD-${randomBytes(4).toString('hex').toUpperCase()}`,
        itemName: itemName.slice(0, NAME_MAX),
        nameNormalized,
        unit: line.unit?.trim() || real.unit,
        itemType: real.itemType,
        itemGroup: real.itemGroup,
        inventoryAccountId: real.inventoryAccountId,
        revenueAccountId: real.revenueAccountId,
        cogsAccountId: real.cogsAccountId,
        isInvoiceOnly: true,
        source: 'MANUAL',
        isActive: true,
        isDeleted: false,
        extraData: {},
      }),
    );
  }

  /** Mã món ghi trên hóa đơn của một dòng thay thế, theo yêu cầu ghép tay. */
  async invoiceItemCode(
    m: EntityManager,
    line: InvoiceLineRow,
    real: GarageItem,
    dto: { invoiceItemCode?: string },
  ): Promise<string> {
    const item = await this.resolveInvoiceItem(
      m,
      line,
      real,
      dto.invoiceItemCode,
    );
    return item.itemCode;
  }

  /** Nhớ tên hàng trên hóa đơn cho mã vừa ghép tay; tên đã học cho mã khác thì chuyển sang mã mới. */
  async learnAlias(
    m: EntityManager,
    line: InvoiceLineRow,
    itemCode: string,
    actorId: string | null,
  ): Promise<void> {
    const alias = aliasOf(line.description);
    if (!alias) return;
    const unit = line.unit?.trim() || null;
    const existing = (
      await m.find(ItemInvoiceAliasGarage, {
        where: { aliasNormalized: alias, isDeleted: false },
      })
    ).find((row) => unitKey(row.unit) === unitKey(unit));
    if (existing) {
      if (existing.itemCode !== itemCode) {
        await m.update(
          ItemInvoiceAliasGarage,
          { id: existing.id },
          { itemCode },
        );
      }
      return;
    }
    // Hai lượt ghép tay cùng tên chạy song song: lượt sau gặp unique index thì coi như tên đã được học
    await m
      .createQueryBuilder()
      .insert()
      .into(ItemInvoiceAliasGarage)
      .values({ itemCode, aliasNormalized: alias, unit, createdBy: actorId })
      .orIgnore()
      .execute();
  }
}
