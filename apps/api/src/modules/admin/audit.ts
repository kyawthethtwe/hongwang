import type { AuditAction } from '@hongwang/shared';
import type { DbOrTx } from '../../database/database.module';
import { adminAuditLog } from '../../database/schema';

export interface AuditEntry {
  action: AuditAction;
  targetType: 'listing' | 'user' | 'thread' | 'review';
  targetId: string;
  targetLabel: string;
  before?: unknown;
  after?: unknown;
  note?: string | null;
}

/** Records an admin action; call it inside the action's own transaction. */
export async function recordAudit(tx: DbOrTx, adminId: string, e: AuditEntry): Promise<void> {
  await tx.insert(adminAuditLog).values({ adminId, ...e, before: e.before ?? null, after: e.after ?? null, note: e.note ?? null });
}
