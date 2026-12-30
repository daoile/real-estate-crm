/** What the CRM keeps. A trade and the money side extend these with fields of their own; the core never reads those. */
import type { FeeLine, LocalizedText, CrmServiceOffer } from './fees';
import type {
  ClientDocumentUploader, ContactWay, CrmAssignableRole, CrmEnquirySource, CrmEnquiryState, CrmPermission, DocumentRequestItemState, DocumentRequestStatus, EnquiryChangeKind, EnquiryLostReason, EnquiryOwnerBy, EnquiryStage, PaymentStatus,
  RecordMessageAuthor, ServiceRecordFlag, ServiceRecordStatus, ServiceStepState, WaitingOn,
} from './vocab';
import { permissionsOfRole } from './vocab';

export type Answers = Record<string, unknown>;

/** One document one person signs outside the CRM. */
export interface StepSigning {
  id: string;
  personId?: string;
  personName: string;
  documentName: string;
  signedAtIso?: string;
}
export const MAX_STEP_SIGNINGS = 60;

export interface ServiceRecordStep {
  stepId: string;
  state: ServiceStepState;
  waitingOn: WaitingOn;
  requiresReview: boolean;
  /** Who approved, in order; under two-person review the second is never the first. */
  approvals: string[];
  reviewersRequired: 1 | 2;
  startedAtIso?: string;
  doneAtIso?: string;
  /** The customer's pick on a step that offers a choice. */
  choice?: string;
  /** The customer said they did what is done elsewhere. */
  confirmedAtIso?: string;
  /** Who signs what there, when staff listed it: confirmed exactly while every line is signed. */
  signings?: StepSigning[];
}

/** One piece of work for one customer: a sale, a letting, an application, an order. */
export interface CrmRecord {
  id: string;
  customerId: string;
  serviceType: string;
  /** The template version it started on, for its whole life. */
  templateId: string;
  templateVersion: string;
  status: ServiceRecordStatus;
  flags: ServiceRecordFlag[];
  steps: ServiceRecordStep[];
  /** Null once completed or cancelled. */
  currentStepId: string | null;
  waitingOn: WaitingOn | null;
  assigneeUid?: string;
  /** Answers to the template's questions, by field id. */
  answers: Answers;
  /** The catalogue items it is about (their references). */
  items?: string[];
  /** The answers filled in from what the firm already knew (field ids): the customer checks them. */
  carried?: string[];
  feeLines: FeeLine[];
  /** The offer it was opened on. */
  offerId?: string;
  paidCents: number;
  paymentStatus: PaymentStatus;
  currency: string;
  rejection?: { reason: string; atIso: string; byUid: string; stepId: string };
  /** The document requests still in play. */
  openDocumentRequests: Array<{ id: string; status: DocumentRequestStatus }>;
  /** The customer's login that started it. */
  portalUid?: string;
  /** False while it is the customer's own draft. */
  submittedToCsp: boolean;
  /** Staff prepared it for the customer, who completes and sends it. */
  preparedByUid?: string;
  createdAtIso: string;
  updatedAtIso: string;
  /** Goes up with every write; a write carrying an old one is refused. */
  revision: number;
}

export interface ServiceRecordEvent<K extends string = string> {
  id: string;
  recordId: string;
  customerId: string;
  kind: K;
  /** The login that caused it, or the name of the system that did. */
  by: string;
  atIso: string;
  stepId?: string;
  detail?: Record<string, unknown>;
}

export interface ServiceRecordMessage {
  id: string;
  recordId: string;
  customerId: string;
  author: RecordMessageAuthor;
  byUid: string;
  text: string;
  atIso: string;
}

export interface DocumentRequestItem {
  id: string;
  name: string;
  note?: string;
  state: DocumentRequestItemState;
  /** The files given for it, the latest last. */
  documentIds: string[];
  rejectionReason?: string;
  personId?: string;
  /** Which of the step's papers it is (the template's id): a file answering it is that paper, of that person. */
  docType?: string;
}
export interface DocumentRequest {
  id: string;
  recordId: string;
  customerId: string;
  note?: string;
  items: DocumentRequestItem[];
  status: DocumentRequestStatus;
  dueIso?: string;
  createdByUid: string;
  createdAtIso: string;
  submittedAtIso?: string;
}

/** A client's file: whose it is, what it is, where it sits. */
export interface CoreClientDocument {
  id: string;
  customerId: string;
  recordId?: string;
  personId?: string;
  /** Whose it was when it was uploaded. */
  personName?: string;
  /** Which paper of the template it is, or a free label. */
  docType: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  storagePath: string;
  bucket?: string;
  uploadedBy: ClientDocumentUploader;
  uploadedByUid: string;
  createdAtIso: string;
  /** Someone at the firm looked at it and found it right. */
  accepted?: { byUid: string; atIso: string };
}

/** What a client file may be: a PDF, a photo or a Word document, up to 25 MB. The file picker and the server read this one list. */
export const CRM_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const CRM_UPLOAD_TYPES: readonly string[] = Object.freeze([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

/** `documentLink`'s answer: a link that opens the file for a few minutes. */
export interface CrmDocumentLink {
  url: string;
  fileName: string;
  contentType: string;
  expiresAtIso: string;
}

/** One line of an enquiry's own history. */
export interface EnquiryChange {
  atIso: string;
  /** Absent: it came by itself. */
  byUid?: string;
  kind: EnquiryChangeKind;
  way?: ContactWay;
  stage?: EnquiryStage;
  lostReason?: EnquiryLostReason;
  nextContactYmd?: string;
  quoteCents?: number;
  fromUid?: string;
  toUid?: string;
  note?: string;
}
/** What the same person asked again while it was open. */
export interface EnquiryAsk { atIso: string; source: CrmEnquirySource; message: string; interests?: string[]; items?: string[]; page?: string }

export interface CrmEnquiry {
  id: string;
  source: CrmEnquirySource;
  state: CrmEnquiryState;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  /** What they ticked on the website's form. */
  interests?: string[];
  /** The catalogue items it asks about. */
  items?: string[];
  /** What the visitor set on the website, by the service's field ids. */
  answers?: Record<string, string | number | boolean>;
  message: string;
  page?: string;
  locale?: string;
  /** Handed over from a chat: its summary and where it came from. */
  frontDesk?: { summary: string; conversationId?: string; channel?: string; contact?: string };
  replies: Array<{ id: string; text: string; byUid: string; atIso: string }>;
  /** What it became. */
  recordId?: string;
  customerId?: string;
  closedByUid?: string;
  // Kept where the firm follows enquiries up (its template's `followUp`).
  /** Who answers for it; absent: nobody yet. */
  ownerUid?: string;
  ownerBy?: EnquiryOwnerBy;
  stage?: EnquiryStage;
  /** They asked, and nobody has spoken to them since. */
  waitingSinceIso?: string;
  firstContactAtIso?: string;
  /** The day to call again, on the firm's calendar. */
  nextContactYmd?: string;
  /** What was offered, minor units of the firm's currency. */
  quoteCents?: number;
  lostReason?: EnquiryLostReason;
  /** The person behind it: `tel:+…`, `mail:…`. */
  contactKeys?: string[];
  asks?: EnquiryAsk[];
  history?: EnquiryChange[];
  /** Who was reminded of which wait or day: 1 its person, 2 whoever manages. */
  reminded?: { key: string; level: 1 | 2; onYmd?: string };
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CoreStaffEntry {
  uid: string;
  label?: string;
  email?: string;
  /** Absent only on a seat given before there were roles: it keeps the permissions it was ticked. */
  role?: CrmAssignableRole;
  permissions: CrmPermission[];
  sinceIso?: string;
}
export function staffEntryPermissions(entry: Pick<CoreStaffEntry, 'role' | 'permissions'>): readonly CrmPermission[] {
  return entry.role ? permissionsOfRole(entry.role) : entry.permissions;
}

/** A name for a uid the CRM shows (an assignee, a reviewer): the owner, or the label the owner gave a staff seat. */
export interface CrmStaffLabel {
  uid: string;
  label: string;
  /** May review (the assign and review pickers offer only these for review steps). */
  canReview: boolean;
}
/** The names the CRM shows for uids: the owner, then each staff seat the owner granted (by its label). */
export function staffLabelsOf(cspUid: string, settings: Pick<CoreSettings, 'staff'>): CrmStaffLabel[] {
  const out: CrmStaffLabel[] = [{ uid: cspUid, label: '', canReview: true }];
  for (const s of settings.staff) {
    if (s.uid === cspUid) continue;
    out.push({ uid: s.uid, label: s.label ?? s.email ?? '', canReview: staffEntryPermissions(s).includes('crm.review') });
  }
  return out;
}

/** The firm's settings, as far as the core reads them. */
export interface CoreSettings {
  template?: { id: string; version: string };
  staff: CoreStaffEntry[];
  /** Steps the firm switched off, by service. */
  disabledSteps: Record<string, string[]>;
  /** What the firm calls its steps, by service and step. */
  stepNames: Record<string, Record<string, Partial<LocalizedText>>>;
  services: CrmServiceOffer[];
  twoPersonReview: boolean;
  /** Who is e-mailed about a new enquiry; nobody listed: the owner. */
  enquiries?: { alertEmails: string[] };
  updatedAtIso: string;
}
