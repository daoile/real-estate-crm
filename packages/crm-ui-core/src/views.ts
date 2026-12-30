/**
 * What the office asks for and is answered: one view a page, one command a press. A host whose views carry more (a trade's
 * own parts, a money side) hands in an adapter of its own views; the hooks give them back as they came.
 */
import type {
  CatalogueItem, CatalogueItemStatus, CataloguePhotoType, CatalogueText, CatalogueValue, AppointmentStatus, ContactWay, CoreClientDocument, CoreServiceType, CrmAssignableRole, CrmCustomerListRow,
  CrmDocumentLink, CrmEnquiry, CrmPermission, CrmSeat, CrmServiceOffer, CrmStaffLabel, CrmWorkbenchFilter, CustomerRecordRow, EnquiryLostReason, EnquiryStage, FeeLineKind, LocalizedText, WorkbenchRow,
} from '@snapledger/crm-core';
import type { AppointmentsPage, CatalogueItemPage, EnquiryRow, FollowUpPage, RecordPage, TeamPage } from '@snapledger/crm-core';

export type { EnquiryRow };

export interface OfficeViewer {
  seat: CrmSeat;
  actorUid: string;
  permissions: readonly CrmPermission[];
  /** The tools the firm's trade opens (`client_portal` …); absent: all of them. */
  tools?: readonly string[];
}
export interface WorkbenchView { configured: boolean; rows: WorkbenchRow[]; staff: CrmStaffLabel[]; viewer: OfficeViewer }
export interface RecordView extends RecordPage { viewer: OfficeViewer }
export interface CustomerView {
  configured: boolean;
  customer: { id: string; name: string };
  records: CustomerRecordRow[];
  documents: CoreClientDocument[];
  offers: CrmServiceOffer[];
  /** What the template calls the papers behind the files. */
  papers?: Array<{ id: string; names: LocalizedText }>;
  serviceTypes: Array<{ id: string; names: LocalizedText }>;
  viewer: OfficeViewer;
}
export interface CustomersView { customers: CrmCustomerListRow[]; viewer: OfficeViewer }
export type FollowUpView = FollowUpPage & { currency: string };
export interface EnquiriesView { enquiries: EnquiryRow[]; followUp?: FollowUpView; viewer: OfficeViewer }
export interface CatalogueView { catalogues: CatalogueItemPage['catalogue'][]; items: CatalogueItemPage['item'][]; staff: CrmStaffLabel[]; viewer: OfficeViewer }
export interface CatalogueItemView extends CatalogueItemPage { viewer: OfficeViewer }
export interface AppointmentsView extends AppointmentsPage { viewer: OfficeViewer }
export interface TeamView extends TeamPage { viewer: OfficeViewer }
export interface NewRecordField { id: string; kind: string; names: LocalizedText; count?: number }
export interface NewRecordView {
  customers: Array<{ id: string; name: string; email?: string; phone?: string }>;
  offers: CrmServiceOffer[];
  serviceTypes: Array<{ id: string; names: LocalizedText }>;
  /** What staff may fill in as they open one, by service type. */
  prefillFields: Record<string, NewRecordField[]>;
  staff: CrmStaffLabel[];
  /** "From an enquiry": what it already says. */
  enquiry?: CrmEnquiry;
  viewer: OfficeViewer;
}
export type ServiceView = Pick<CoreServiceType, 'names' | 'steps'>;

/** A file to put up: the bytes and what they are. */
export interface OfficeUpload { customerId: string; recordId?: string; personId?: string; docType: string; fileName: string; contentType: string; bytes: Uint8Array }
export interface DocumentItemInput { name: string; note?: string; personId?: string; docType?: string }
export interface AppointmentInput { appointmentId?: string; startIso: string; minutes: number; staffUid: string; customerId?: string; recordId?: string; enquiryId?: string; personName?: string; itemRef?: string; note?: string }
export interface ItemInput { catalogueId: string; title: CatalogueText; description?: CatalogueText; priceCents: number; values: Record<string, CatalogueValue>; assigneeUid?: string }
/** One line of a quote. */
export interface QuoteLine { kind: FeeLineKind; label: string; labels?: { ar?: string; fr?: string; zh?: string }; amountCents: number }

/** The languages a message to somebody may be written in. */
export type OfficeLocale = 'en' | 'ar' | 'fr' | 'zh' | 'ru' | 'es' | 'de' | 'it' | 'pt' | 'nl' | 'pl' | 'tr' | 'sr' | 'id' | 'th' | 'ja' | 'ko';

export type OfficeCommand =
  | { command: 'createRecord'; customerId: string; serviceType: string; offerId?: string; assigneeUid?: string; idempotencyKey?: string }
  | { command: 'openRecord'; customerId?: string; newCustomer?: { name: string; email: string; phone?: string; companyName?: string }; serviceType: string; offerId?: string; answers?: Record<string, unknown>; feeLines?: QuoteLine[]; assigneeUid?: string; enquiryId?: string; idempotencyKey?: string }
  | { command: 'updateAnswers'; recordId: string; answers: Record<string, unknown>; revision?: number }
  | { command: 'completeStep' | 'skipStep'; recordId: string; stepId: string; revision?: number }
  | { command: 'reviewStep'; recordId: string; stepId: string; decision: 'approve' | 'reject'; reason?: string; revision?: number }
  | { command: 'chooseOption'; recordId: string; stepId: string; choiceId: string }
  | { command: 'confirmExternal'; recordId: string; stepId: string }
  | { command: 'assign'; recordId: string; assigneeUid: string | null }
  | { command: 'linkItems'; recordId: string; items: string[] }
  | { command: 'cancelRecord'; recordId: string; reason?: string; revision?: number }
  | { command: 'requestDocuments'; recordId: string; items: DocumentItemInput[]; note?: string; dueIso?: string; idempotencyKey?: string }
  | { command: 'reviewDocumentItem'; requestId: string; itemId: string; decision: 'approved' | 'rejected'; reason?: string }
  | { command: 'closeDocumentItem'; requestId: string; itemId: string }
  | { command: 'cancelDocumentRequest'; requestId: string }
  | { command: 'postMessage'; recordId: string; text: string; idempotencyKey?: string }
  | { command: 'markRead'; recordId: string }
  | { command: 'enquiryReply'; enquiryId: string; text: string }
  | { command: 'enquiryClose'; enquiryId: string }
  | { command: 'enquiryFollowUp'; enquiryId: string; contacted?: ContactWay; stage?: EnquiryStage; lostReason?: EnquiryLostReason; nextContactYmd?: string; quoteCents?: number; note?: string }
  | { command: 'enquiryAssign'; enquiryId: string; ownerUid: string | null }
  | { command: 'enquiriesHandOver'; fromUid: string; toUid: string }
  | { command: 'enquiryAdd'; name: string; phone?: string; email?: string; message?: string }
  | ({ command: 'catalogueSave'; ref?: string; revision?: number } & ItemInput)
  | { command: 'catalogueSetStatus'; ref: string; status: CatalogueItemStatus }
  | { command: 'cataloguePhotos'; ref: string; photoIds: string[] }
  | ({ command: 'appointmentSave' } & AppointmentInput)
  | { command: 'appointmentSetStatus'; appointmentId: string; status: AppointmentStatus }
  | { command: 'teamApprove' | 'teamSetRole'; loginUid: string; role: CrmAssignableRole }
  | { command: 'teamDecline' | 'teamRemove'; loginUid: string }
  | { command: 'teamInvite'; email: string; role: CrmAssignableRole; locale?: OfficeLocale }
  | { command: 'teamInviteResend' | 'teamInviteCancel'; inviteId: string };

/** The calls the office makes; whose server answers them is the host's. */
export interface OfficeAdapter {
  workbench(filter?: CrmWorkbenchFilter): Promise<WorkbenchView>;
  record(recordId: string): Promise<RecordView>;
  customer(customerId: string): Promise<CustomerView>;
  customers?(): Promise<CustomersView>;
  enquiries?(): Promise<EnquiriesView>;
  newApplication?(enquiryId?: string): Promise<NewRecordView>;
  catalogue?(): Promise<CatalogueView>;
  catalogueItem?(ref: string): Promise<CatalogueItemView>;
  appointments?(about?: { recordId?: string; fromIso?: string; toIso?: string }): Promise<AppointmentsView>;
  team?(): Promise<TeamView>;
  documentLink(documentId: string): Promise<CrmDocumentLink>;
  /** A photo of an item, already made small by the screen. */
  uploadCataloguePhoto?(ref: string, photo: { contentType: CataloguePhotoType; bytes: Uint8Array }): Promise<CatalogueItem>;
  upload?(file: OfficeUpload): Promise<CoreClientDocument>;
  command<T = unknown>(command: OfficeCommand): Promise<T>;
}
