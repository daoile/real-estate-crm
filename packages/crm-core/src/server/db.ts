/**
 * The database the core talks to: documents by path, simple queries, one transaction. A document database fits as it is; a table
 * of (path, JSON) in Postgres does too. Reads in a transaction come before its writes.
 */
export interface CrmDocSnapshot<T = any> { exists: boolean; id: string; data(): T | undefined }
export interface CrmDocRef {
  id: string;
  path: string;
  get<T = any>(): Promise<CrmDocSnapshot<T>>;
  set(data: any, opts?: { merge?: boolean }): Promise<void>;
  /** Refuses a document that is already there. */
  create(data: any): Promise<void>;
  update(data: any): Promise<void>;
  delete(): Promise<void>;
}
export interface CrmQuery<T = any> {
  where(field: string, op: string, value: unknown): CrmQuery<T>;
  orderBy(field: string, dir?: 'asc' | 'desc'): CrmQuery<T>;
  limit(n: number): CrmQuery<T>;
  get(): Promise<{ docs: CrmDocSnapshot<T>[]; empty: boolean; size: number }>;
}
export interface CrmTransaction {
  get<T = any>(ref: CrmDocRef): Promise<CrmDocSnapshot<T>>;
  set(ref: CrmDocRef, data: any, opts?: { merge?: boolean }): void;
  update(ref: CrmDocRef, data: any): void;
  delete(ref: CrmDocRef): void;
}
export interface CrmDatabase {
  doc(path: string): CrmDocRef;
  collection<T = any>(path: string): CrmQuery<T>;
  runTransaction<T>(fn: (tx: CrmTransaction) => Promise<T>): Promise<T>;
}
