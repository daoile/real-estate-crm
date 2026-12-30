/** What each page of the office is answered with. */
import type { CatalogueText, CrmAppointment, CrmCatalogueRow, TemplateCatalogue } from './catalogue';
import type { LocalizedText } from './fees';
import type { EnquiryAttention, TemplateFollowUp } from './followUp';
import type { CoreClientDocument, CoreSettings, CrmEnquiry, CrmRecord, CrmStaffLabel, DocumentRequest, ServiceRecordEvent, ServiceRecordMessage } from './records';
import type { CrmTeamInvite, CrmTeamMember, CrmTeamRequest } from './team';
import type { CoreServiceType } from './template';
import type { ServiceRecordStatus } from './vocab';

export interface RecordPage<R extends CrmRecord = CrmRecord, S extends CoreServiceType = CoreServiceType, E extends ServiceRecordEvent = ServiceRecordEvent, F extends CoreClientDocument = CoreClientDocument> {
  record: R;
  customer: { id: string; name: string };
  service: S;
  /** What the firm calls its steps. */
  stepNames: CoreSettings['stepNames'][string];
  events: E[];
  messages: ServiceRecordMessage[];
  unread: number;
  documentRequests: DocumentRequest[];
  documents: F[];
  staff: CrmStaffLabel[];
}

/** An item's page for staff: who asked about it, what came of it, who comes to see it. */
export interface CatalogueItemPage {
  catalogue: TemplateCatalogue;
  item: CrmCatalogueRow;
  enquiries: CrmEnquiry[];
  records: Array<{ recordId: string; customerId: string; customerName: string; serviceNames: LocalizedText | null; stepNames: Partial<LocalizedText> | null; status: ServiceRecordStatus; assigneeUid?: string }>;
  appointments: CrmAppointment[];
  staff: CrmStaffLabel[];
}

export interface AppointmentsPage {
  appointments: CrmAppointment[];
  /** The titles of the items they are about. */
  items: Record<string, CatalogueText>;
  staff: CrmStaffLabel[];
  /** The firm's own zone and day: a new appointment is typed in it. */
  timeZone: string;
  today: string;
}

export interface FollowUpPage {
  stages: TemplateFollowUp['stages'];
  /** This person sees everybody's (and may hand out anybody's). */
  seesAll: boolean;
  today: string;
  answerWithinMinutes: number;
  /** Who may have one. */
  team: CrmStaffLabel[];
}

export type EnquiryRow = CrmEnquiry & { attention?: EnquiryAttention };

/** The team and who waits to join it. */
export interface TeamPage {
  /** The firm's own account first, then the team. */
  members: CrmTeamMember[];
  /** Waiting for the owner (pending), newest first; the last declined ones after. */
  requests: CrmTeamRequest[];
  /** Invitations not yet used or cancelled (an expired one stays, to resend). */
  invites: Array<Omit<CrmTeamInvite, 'tokenSha256'> & { expired: boolean }>;
  seatLimit: number;
  siteUrl?: string;
}
