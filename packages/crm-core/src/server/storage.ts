/** Where files are kept: bytes by path, in a bucket the host names. */
export interface CrmStorage {
  readonly buckets: { default: string };
  download(path: string, options?: { bucket?: string }): Promise<Buffer>;
  delete(path: string, options?: { bucket?: string }): Promise<void>;
  move(srcPath: string, destPath: string, options?: { srcBucket?: string; destBucket?: string }): Promise<unknown>;
}

/** A read address for a stored file, open until a time. */
export type SignFile = (f: { bucket: string; storagePath: string; fileName: string }, expiresAt: Date) => Promise<string>;
