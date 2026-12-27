import type { EntityManager } from 'typeorm';
import { FixedAssetEvent } from '../entities/fixed-asset-event.entity';
import type { AssetEventType } from '../fixed-assets.constants';

export interface AssetEventInput {
  assetId: string;
  eventType: AssetEventType;
  eventDate: string;
  actorId: string | null;
  note?: string | null;
  extraData?: Record<string, unknown>;
}

export async function recordAssetEvents(
  m: EntityManager,
  events: AssetEventInput[],
): Promise<void> {
  if (!events.length) return;
  await m.insert(
    FixedAssetEvent,
    events.map((e) => ({
      ...e,
      note: e.note?.trim() || null,
      extraData: (e.extraData ?? {}) as object,
    })),
  );
}
