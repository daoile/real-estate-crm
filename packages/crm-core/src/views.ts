/** The rows the lists show. */
import type { LocalizedText } from './fees';
import type { PaymentStatus, ServiceRecordFlag, ServiceRecordStatus, WaitingOn } from './vocab';

/** A customer, as far as the core reads one. */
export interface CoreCustomer {
  id: string;
  displayName?: string;
  legalName?: string;
  email?: string;
  phone?: string;
  /** `inactive`: kept, and in no list. */
  status?: string;
}
export const customerNameOf = (c: Pick<CoreCustomer, 'displayName' | 'legalName'> | undefined, id: string): string => c?.displayName || c?.legalName || id;

export interface StepProgress {
  /** 1-based position of the step in progress (0 before it starts). */
  stepIndex: number;
  stepCount: number;
  stepNames: Partial<LocalizedText> | null;
}

/** One open record in the workbench. */
export interface WorkbenchRow extends StepProgress {
  recordId: string;
  /** What it is about: the catalogue items' references. */
  items?: string[];
  /** The answers its template lists (`listedAnswers`). */
  answers?: Record<string, unknown>;
  /** What the customer is charged for it, before VAT. */
  feesCents?: number;
  currency?: string;
  customerId: string;
  customerName: string;
  serviceType: string;
  serviceNames: LocalizedText | null;
  stepId: string | null;
  /** Staff prepared it and the customer has not sent it yet: no step has started. */
  prepared?: boolean;
  /** The customer's own, not sent yet, on which they wrote to the firm. */
  asked?: true;
  waitingOn: WaitingOn | null;
  flags: ServiceRecordFlag[];
  assigneeUid?: string;
  /** Days since the step in progress started (or the record, before it started). */
  days: number;
  needsReview: boolean;
  unread: number;
  updatedAtIso: string;
}

/** One record on its customer's page. */
export interface CustomerRecordRow extends StepProgress {
  recordId: string;
  serviceType: string;
  serviceNames: LocalizedText | null;
  status: ServiceRecordStatus;
  waitingOn: WaitingOn | null;
  flags: ServiceRecordFlag[];
  paymentStatus: PaymentStatus;
  createdAtIso: string;
  updatedAtIso: string;
}

/** One customer in the firm's list, with how much of theirs is still open. */
export interface CrmCustomerListRow {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  openRecords: number;
  /** The newest change to any of their records (absent when they have none). */
  lastActivityIso?: string;
}
