/** The core's one error: `code` says what kind it is, `reason` is the machine detail a screen translates. */
export const CRM_ERROR_CODES = ['invalid_argument', 'unauthenticated', 'forbidden', 'not_found', 'conflict', 'failed_precondition', 'rate_limited', 'unsupported_sdk', 'internal'] as const;
export type CrmErrorCode = (typeof CRM_ERROR_CODES)[number];

export class CrmError extends Error {
  readonly code: CrmErrorCode;
  readonly reason: string;
  constructor(code: CrmErrorCode, reason: string, message?: string) {
    super(message ?? reason);
    this.name = 'CrmError';
    this.code = code;
    this.reason = reason;
  }
}
export const crmError = (code: CrmErrorCode, reason: string, message?: string) => new CrmError(code, reason, message);
