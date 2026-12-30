/**
 * The CRM's words, each declared once. In stored names `csp` means the firm that runs this CRM.
 */

/** A record's life: opened, worked on, completed or cancelled. Never back. */
export const SERVICE_RECORD_STATUSES = ['open', 'in_progress', 'completed', 'cancelled'] as const;
export type ServiceRecordStatus = (typeof SERVICE_RECORD_STATUSES)[number];

/** One step of a record. Steps only move forward; sending something back is a flag with a reason. */
export const SERVICE_STEP_STATES = ['pending', 'active', 'done', 'skipped'] as const;
export type ServiceStepState = (typeof SERVICE_STEP_STATES)[number];

/** Whose move it is: the firm's, the customer's, or a third party's. */
export const WAITING_ON = ['staff', 'customer', 'authority'] as const;
export type WaitingOn = (typeof WAITING_ON)[number];

export const SERVICE_RECORD_FLAGS = ['documents_requested', 'rejected'] as const;
export type ServiceRecordFlag = (typeof SERVICE_RECORD_FLAGS)[number];

/** One paper asked for: awaited, uploaded, submitted with the whole request, then approved or sent back. */
export const DOCUMENT_REQUEST_ITEM_STATES = ['awaiting', 'ready_to_submit', 'submitted', 'approved', 'rejected', 'closed'] as const;
export type DocumentRequestItemState = (typeof DOCUMENT_REQUEST_ITEM_STATES)[number];

export const DOCUMENT_REQUEST_STATUSES = ['open', 'submitted', 'completed', 'cancelled'] as const;
export type DocumentRequestStatus = (typeof DOCUMENT_REQUEST_STATUSES)[number];

/** Where a record's fees stand: from its fee lines and what came in. */
export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** The firm's own fee, a fee passed on to an authority, or anything else. */
export const FEE_LINE_KINDS = ['service_fee', 'government_fee', 'other'] as const;
export type FeeLineKind = (typeof FEE_LINE_KINDS)[number];

export const CLIENT_DOCUMENT_UPLOADERS = ['customer', 'staff'] as const;
export type ClientDocumentUploader = (typeof CLIENT_DOCUMENT_UPLOADERS)[number];

/** `system`: a line the CRM writes itself. */
export const RECORD_MESSAGE_AUTHORS = ['customer', 'staff', 'system'] as const;
export type RecordMessageAuthor = (typeof RECORD_MESSAGE_AUTHORS)[number];

/** What the core writes on a record's timeline. A trade and the money side add their own kinds. */
export const CORE_RECORD_EVENT_KINDS = [
  'created', 'submitted_to_csp', 'assigned', 'step_started', 'step_done', 'step_skipped', 'review_approved', 'review_rejected',
  'documents_requested', 'documents_submitted', 'document_item_reviewed', 'document_uploaded', 'documents_cancelled',
  'signed', 'customer_confirmed', 'customer_chose', 'answers_updated', 'completed', 'cancelled', 'fees_quoted', 'customer_invited',
  'fees_edited', 'signing_listed', 'signing_marked',
] as const;
export type CoreRecordEventKind = (typeof CORE_RECORD_EVENT_KINDS)[number];

// ── Who may do what ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The owner, a member of the team, an operator with full access but the settings, a support session. */
export const CRM_SEATS = ['owner', 'staff', 'operator', 'support'] as const;
export type CrmSeat = (typeof CRM_SEATS)[number];

export const CRM_PERMISSIONS = ['crm.view', 'crm.edit', 'crm.review', 'crm.submit', 'crm.payments', 'crm.settings'] as const;
export type CrmPermission = (typeof CRM_PERMISSIONS)[number];

export const CRM_STAFF_ROLES = ['owner', 'manager', 'case_officer', 'finance', 'viewer'] as const;
export type CrmStaffRole = (typeof CRM_STAFF_ROLES)[number];
/** The roles an owner gives; the owner's own is never given. */
export const CRM_ASSIGNABLE_ROLES = ['manager', 'case_officer', 'finance', 'viewer'] as const;
export type CrmAssignableRole = (typeof CRM_ASSIGNABLE_ROLES)[number];
/** The one table of what a role may do. */
export const CRM_STAFF_ROLE_PERMISSIONS: Readonly<Record<CrmStaffRole, readonly CrmPermission[]>> = Object.freeze({
  owner: CRM_PERMISSIONS,
  manager: Object.freeze(['crm.view', 'crm.edit', 'crm.review', 'crm.submit', 'crm.payments'] as const),
  case_officer: Object.freeze(['crm.view', 'crm.edit', 'crm.submit'] as const),
  finance: Object.freeze(['crm.view', 'crm.payments'] as const),
  viewer: Object.freeze(['crm.view'] as const),
});
export function permissionsOfRole(role: CrmStaffRole): readonly CrmPermission[] {
  return CRM_STAFF_ROLE_PERMISSIONS[role];
}

// ── The catalogue, appointments, enquiries ──────────────────────────────────────────────────────────────────────────

/** Written, on the website, taken by someone (off the website), or closed for good. */
export const CATALOGUE_ITEM_STATUSES = ['draft', 'published', 'reserved', 'closed'] as const;
export type CatalogueItemStatus = (typeof CATALOGUE_ITEM_STATUSES)[number];
/** What a catalogue may keep about an item. `money` is integer minor units of the item's currency. */
export const CATALOGUE_FIELD_KINDS = ['text', 'textarea', 'number', 'date', 'select', 'multiselect', 'yesno', 'money'] as const;
export type CatalogueFieldKind = (typeof CATALOGUE_FIELD_KINDS)[number];
export const APPOINTMENT_STATUSES = ['booked', 'done', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
/** A reference as people say it: MR-101. It is the item's id, so no two items of a firm share one. */
export const CATALOGUE_REF_RE = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
/** How many items an enquiry or a record may name. */
export const LINKED_ITEMS_MAX = 5;

/** `staff`: a call or a visit somebody on the team wrote down. */
export const CRM_ENQUIRY_SOURCES = ['website', 'front_desk', 'staff'] as const;
export type CrmEnquirySource = (typeof CRM_ENQUIRY_SOURCES)[number];
export const CRM_ENQUIRY_STATES = ['open', 'converted', 'closed'] as const;
export type CrmEnquiryState = (typeof CRM_ENQUIRY_STATES)[number];
/** Where an enquiry stands with the person who has it. A trade names `meeting` and `quoted` its own way, or leaves them out. */
export const ENQUIRY_STAGES = ['new', 'talking', 'meeting', 'quoted', 'won', 'lost'] as const;
export type EnquiryStage = (typeof ENQUIRY_STAGES)[number];
export const ENQUIRY_LOST_REASONS = ['price', 'chose_other', 'no_answer', 'not_now'] as const;
export type EnquiryLostReason = (typeof ENQUIRY_LOST_REASONS)[number];
export const CONTACT_WAYS = ['whatsapp', 'call', 'email', 'met'] as const;
export type ContactWay = (typeof CONTACT_WAYS)[number];
/** Why it is theirs: the item is theirs, they knew the person, it was their turn, or somebody on the team said so. */
export const ENQUIRY_OWNER_BYS = ['item', 'returning', 'turn', 'staff'] as const;
export type EnquiryOwnerBy = (typeof ENQUIRY_OWNER_BYS)[number];
export const ENQUIRY_CHANGE_KINDS = ['received', 'asked_again', 'given', 'followed_up', 'replied', 'meeting_booked', 'closed', 'won'] as const;
export type EnquiryChangeKind = (typeof ENQUIRY_CHANGE_KINDS)[number];
/** Why somebody is reminded: `owner`: yours to answer; `manager`: somebody has not answered; `item`: your item, a colleague's customer. */
export const FOLLOW_UP_ALERT_KINDS = ['owner', 'manager', 'item'] as const;
export type FollowUpAlertKind = (typeof FOLLOW_UP_ALERT_KINDS)[number];

// ── The only moves there are ────────────────────────────────────────────────────────────────────────────────────────

export const SERVICE_RECORD_STATUS_TRANSITIONS: Readonly<Record<ServiceRecordStatus, readonly ServiceRecordStatus[]>> = Object.freeze({
  open: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
});
export const SERVICE_STEP_TRANSITIONS: Readonly<Record<ServiceStepState, readonly ServiceStepState[]>> = Object.freeze({
  pending: ['active', 'skipped'],
  active: ['done', 'skipped'],
  done: [],
  skipped: [],
});
export const DOCUMENT_REQUEST_ITEM_TRANSITIONS: Readonly<Record<DocumentRequestItemState, readonly DocumentRequestItemState[]>> = Object.freeze({
  awaiting: ['ready_to_submit', 'closed'],
  ready_to_submit: ['awaiting', 'submitted', 'closed'],
  submitted: ['approved', 'rejected'],
  rejected: ['ready_to_submit', 'closed'],
  approved: [],
  closed: [],
});
export function canMoveRecord(from: ServiceRecordStatus, to: ServiceRecordStatus): boolean {
  return SERVICE_RECORD_STATUS_TRANSITIONS[from].includes(to);
}
export function canMoveStep(from: ServiceStepState, to: ServiceStepState): boolean {
  return SERVICE_STEP_TRANSITIONS[from].includes(to);
}
export function canMoveDocumentItem(from: DocumentRequestItemState, to: DocumentRequestItemState): boolean {
  return DOCUMENT_REQUEST_ITEM_TRANSITIONS[from].includes(to);
}

export const isOneOf = <T extends string>(list: readonly T[]) => (v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
export const isServiceRecordStatus = isOneOf(SERVICE_RECORD_STATUSES);
export const isServiceStepState = isOneOf(SERVICE_STEP_STATES);
export const isWaitingOn = isOneOf(WAITING_ON);
export const isDocumentRequestItemState = isOneOf(DOCUMENT_REQUEST_ITEM_STATES);
export const isCrmPermission = isOneOf(CRM_PERMISSIONS);
export const isFeeLineKind = isOneOf(FEE_LINE_KINDS);
export const isCrmStaffRole = isOneOf(CRM_STAFF_ROLES);
export const isCrmAssignableRole = isOneOf(CRM_ASSIGNABLE_ROLES);

/** From what is due and what came in, in minor units. */
export function paymentStatusOf(dueCents: number, paidCents: number): PaymentStatus {
  if (paidCents <= 0) return 'unpaid';
  return paidCents >= dueCents ? 'paid' : 'partial';
}

/** A request is completed once every paper is approved or closed. */
export function documentRequestStatusOf(items: ReadonlyArray<{ state: DocumentRequestItemState }>, cancelled = false): DocumentRequestStatus {
  if (cancelled) return 'cancelled';
  if (items.length > 0 && items.every((i) => i.state === 'approved' || i.state === 'closed')) return 'completed';
  if (items.some((i) => i.state === 'awaiting' || i.state === 'ready_to_submit' || i.state === 'rejected')) return 'open';
  return 'submitted';
}

/** A page of the form: once, once per person, or the preview and signature. */
export const WIZARD_STEP_KINDS = ['form', 'per_person', 'review_sign'] as const;
export type WizardStepKind = (typeof WIZARD_STEP_KINDS)[number];

/** A computed field's arithmetic (a total from its parts). Declared, never code. */
export const COMPUTED_FIELD_OPS = ['divide', 'multiply', 'sum'] as const;
export type ComputedFieldOp = (typeof COMPUTED_FIELD_OPS)[number];

// ── The team ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A person's request to join a firm's team, made on the firm's website after sign-up. */
export const CRM_TEAM_REQUEST_STATES = ['pending', 'approved', 'declined'] as const;
export type CrmTeamRequestState = (typeof CRM_TEAM_REQUEST_STATES)[number];
/** How the request came: asked on the website, an owner's invitation (the role decided), a demo site (no owner). */
export const CRM_TEAM_REQUEST_VIAS = ['site', 'invitation', 'demo'] as const;
export type CrmTeamRequestVia = (typeof CRM_TEAM_REQUEST_VIAS)[number];
/** Every change to the team, kept : who, when, what role. */
export const CRM_TEAM_EVENT_KINDS = [
  'requested', 'approved', 'declined', 'role_changed', 'removed', 'invited', 'invite_resent', 'invite_cancelled', 'invite_used',
] as const;
export type CrmTeamEventKind = (typeof CRM_TEAM_EVENT_KINDS)[number];
export const CRM_TEAM_INVITE_DAYS = 7;
/** People a firm's team may hold, the owner not counted. */
export const CRM_TEAM_SEAT_LIMIT = 50;

// ── The lists ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** All that is open; mine; waiting for a review; waiting on the customer; waiting on an authority. */
export const CRM_WORKBENCH_FILTERS = ['all', 'mine', 'review', 'customer', 'authority'] as const;
export type CrmWorkbenchFilter = (typeof CRM_WORKBENCH_FILTERS)[number];
