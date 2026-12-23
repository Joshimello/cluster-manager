import { eq } from 'drizzle-orm';
import { defaultHomeStorageWarningGib, parseHomeStorageWarningGib } from '$lib/home-storage';
import { recordAudit } from '$lib/server/audit';
import { getDatabase } from '$lib/server/db';
import { platformMetadata } from '$lib/server/db/schema';
import type { ReservationDatabase, ReservationTransaction } from '$lib/server/reservations/policy';

const homeStorageWarningKey = 'home_storage_warning_gib';

export async function loadHomeStorageWarningGib(
  database: ReservationDatabase | ReservationTransaction = getDatabase()
): Promise<number> {
  const [row] = await database
    .select({ value: platformMetadata.value })
    .from(platformMetadata)
    .where(eq(platformMetadata.key, homeStorageWarningKey));
  return parseHomeStorageWarningGib(row?.value) ?? defaultHomeStorageWarningGib;
}

export async function saveHomeStorageWarningGib(actorId: string, gib: number): Promise<void> {
  await getDatabase().transaction(async (transaction) => {
    const previous = await loadHomeStorageWarningGib(transaction);
    await transaction
      .insert(platformMetadata)
      .values({ key: homeStorageWarningKey, value: String(gib) })
      .onConflictDoUpdate({ target: platformMetadata.key, set: { value: String(gib) } });
    await recordAudit((query) => transaction.execute(query), {
      actorUserId: actorId,
      action: 'platform.settings_updated',
      targetType: 'platform_settings',
      targetId: null,
      metadata: { homeStorageWarningGib: gib, previousHomeStorageWarningGib: previous }
    });
  });
}
