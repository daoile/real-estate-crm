/**
 * The template registry: `{id}@{version}` holds a checked template as canonical JSON (exactly what was checked) and its
 * SHA-256. A version is written once: the same content again changes nothing, different content under a version already
 * published is refused — a record keeps the version it started on and must read the same steps for its whole life.
 */
import { createHash } from 'node:crypto';
import { canonicalJson, compareSemver, templateRegistryId, type CoreTemplate } from '../template';
import type { CrmDatabase } from './db';
import { crmError } from './errors';
import { corePaths } from './paths';

export interface StoredTemplate {
  registryId: string;
  id: string;
  version: string;
  templateJson: string;
  sha256: string;
  publishedAtIso: string;
  publishedBy: string;
}
export type PublishOutcome = { registryId: string; sha256: string; result: 'published' | 'unchanged' };

/** Publish a template the host has checked. `also`: what else the host keeps on the row, to find it by. */
export async function publishTemplateCore(db: CrmDatabase, t: Pick<CoreTemplate, 'id' | 'version'>, ctx: { nowIso: string; publishedBy: string }, also: Record<string, string> = {}): Promise<PublishOutcome> {
  const registryId = templateRegistryId(t.id, t.version);
  const json = canonicalJson(t);
  const sha256 = createHash('sha256').update(json, 'utf8').digest('hex');
  const ref = db.doc(corePaths.template(registryId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      if ((snap.data() as StoredTemplate).sha256 === sha256) return { registryId, sha256, result: 'unchanged' as const };
      throw crmError('conflict', 'template_version_conflict', `${registryId} is already published with different content — publish a new version`);
    }
    const row: StoredTemplate = { ...also, registryId, id: t.id, version: t.version, templateJson: json, sha256, publishedAtIso: ctx.nowIso, publishedBy: ctx.publishedBy };
    tx.set(ref, row);
    return { registryId, sha256, result: 'published' as const };
  });
}

/** Read a published version; it never changes, so it is kept — per database (a test's own one is its own world). */
export function templateLoader<T extends CoreTemplate>(parse: (json: unknown) => T): (db: CrmDatabase, id: string, version: string) => Promise<T> {
  const caches = new WeakMap<CrmDatabase, Map<string, T>>();
  return async (db, id, version) => {
    const registryId = templateRegistryId(id, version);
    let cache = caches.get(db);
    if (!cache) { cache = new Map(); caches.set(db, cache); }
    const hit = cache.get(registryId);
    if (hit) return hit;
    const snap = await db.doc(corePaths.template(registryId)).get();
    if (!snap.exists) throw crmError('not_found', 'template_missing', `${registryId} is not published`);
    const t = parse(JSON.parse((snap.data() as StoredTemplate).templateJson));
    cache.set(registryId, t);
    return t;
  };
}

/** The published versions of a template, newest first. */
export async function listTemplateVersionsCore(db: CrmDatabase, id: string): Promise<Array<Pick<StoredTemplate, 'version' | 'publishedAtIso' | 'sha256'>>> {
  const snap = await db.collection(corePaths.templates).where('id', '==', id).get();
  return snap.docs
    .map((d) => d.data() as StoredTemplate)
    .map(({ version, publishedAtIso, sha256 }) => ({ version, publishedAtIso, sha256 }))
    .sort((a, b) => compareSemver(b.version, a.version));
}
