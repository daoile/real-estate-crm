/** The firm's settings: one document, the defaults where nothing is set. */
import type { CoreSettings } from '../records';
import type { CoreTemplate } from '../template';
import type { CrmDatabase } from './db';
import { crmError } from './errors';
import { corePaths } from './paths';

export const DEFAULT_SETTINGS: CoreSettings = Object.freeze({ staff: [], disabledSteps: {}, stepNames: {}, services: [], twoPersonReview: false, updatedAtIso: '' }) as CoreSettings;

export async function readSettings<C extends CoreSettings = CoreSettings>(db: CrmDatabase, cspUid: string): Promise<C> {
  const snap = await db.doc(corePaths.settings(cspUid)).get();
  return { ...DEFAULT_SETTINGS, ...(snap.exists ? (snap.data() as Partial<C>) : {}) } as C;
}

/** The settings hold together: what they name is in the template they are for, and nobody and nothing is there twice. */
export function assertSettings(next: CoreSettings, template: CoreTemplate | null): void {
  if ((next.services.length || Object.keys(next.disabledSteps).length) && !template) throw crmError('failed_precondition', 'crm_not_set_up', 'Choose a template first');
  if (template) {
    for (const s of next.services) {
      if (!template.serviceTypes.some((t) => t.id === s.serviceType)) throw crmError('invalid_argument', 'service_type_unknown', s.serviceType);
    }
    if (new Set(next.services.map((s) => s.id)).size !== next.services.length) throw crmError('invalid_argument', 'service_duplicate');
    for (const [svcId, steps] of Object.entries(next.disabledSteps)) {
      const svc = template.serviceTypes.find((t) => t.id === svcId);
      if (!svc) throw crmError('invalid_argument', 'service_type_unknown', svcId);
      for (const st of steps) if (!svc.steps.some((x) => x.id === st)) throw crmError('invalid_argument', 'step_unknown', `${svcId}.${st}`);
    }
  }
  if (new Set(next.staff.map((s) => s.uid)).size !== next.staff.length) throw crmError('invalid_argument', 'staff_duplicate');
}
