/** Where the core keeps things: everything of a firm under the firm. */
export const corePaths = {
  customers: (csp: string) => `users/${csp}/customers`,
  customer: (csp: string, cid: string) => `users/${csp}/customers/${cid}`,
  records: (csp: string) => `users/${csp}/serviceRecords`,
  record: (csp: string, rid: string) => `users/${csp}/serviceRecords/${rid}`,
  events: (csp: string) => `users/${csp}/serviceRecordEvents`,
  event: (csp: string, eid: string) => `users/${csp}/serviceRecordEvents/${eid}`,
  messages: (csp: string) => `users/${csp}/serviceRecordMessages`,
  message: (csp: string, mid: string) => `users/${csp}/serviceRecordMessages/${mid}`,
  reads: (csp: string, readerKey: string) => `users/${csp}/crmReads/${readerKey}`,
  documentRequests: (csp: string) => `users/${csp}/documentRequests`,
  documentRequest: (csp: string, qid: string) => `users/${csp}/documentRequests/${qid}`,
  documents: (csp: string) => `users/${csp}/clientDocuments`,
  document: (csp: string, did: string) => `users/${csp}/clientDocuments/${did}`,
  upload: (csp: string, fileId: string) => `users/${csp}/crmUploads/${fileId}`,
  settings: (csp: string) => `users/${csp}/crmSettings/main`,
  teamRequests: (csp: string) => `users/${csp}/crmTeamRequests`,
  teamRequest: (csp: string, loginUid: string) => `users/${csp}/crmTeamRequests/${loginUid}`,
  teamInvites: (csp: string) => `users/${csp}/crmTeamInvites`,
  teamInvite: (csp: string, id: string) => `users/${csp}/crmTeamInvites/${id}`,
  teamEvents: (csp: string) => `users/${csp}/crmTeamEvents`,
  teamEvent: (csp: string, id: string) => `users/${csp}/crmTeamEvents/${id}`,
  enquiries: (csp: string) => `users/${csp}/crmEnquiries`,
  enquiry: (csp: string, id: string) => `users/${csp}/crmEnquiries/${id}`,
  catalogueItems: (csp: string) => `users/${csp}/catalogueItems`,
  catalogueItem: (csp: string, ref: string) => `users/${csp}/catalogueItems/${ref}`,
  appointments: (csp: string) => `users/${csp}/crmAppointments`,
  appointment: (csp: string, id: string) => `users/${csp}/crmAppointments/${id}`,
  templates: 'industryTemplates',
  template: (registryId: string) => `industryTemplates/${registryId}`,
} as const;

/** A client's files: written once to a path the server chose, read by the server only. */
export const crmFilePrefix = (csp: string, customerId: string) => `crmFiles/${csp}/${customerId}/`;
export function crmFilePath(csp: string, customerId: string, fileId: string, fileName: string): string {
  return `${crmFilePrefix(csp, customerId)}${fileId}/${safeFileName(fileName)}`;
}
export const cataloguePhotoPath = (csp: string, ref: string, photoId: string) => `crmFiles/${csp}/catalogue/${ref}/${photoId}`;
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '_').replace(/^\.+/, '').slice(0, 120);
  return cleaned || 'file';
}

/** A customer's own uploads land in their inbox first (they are not the firm); registering a file moves it in. */
export const crmInboxUploadPath = (customerLogin: string, fileId: string, fileName: string) => `crmInbox/${customerLogin}/${fileId}/${safeFileName(fileName)}`;
