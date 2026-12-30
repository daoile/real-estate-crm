// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { CrmDatabase } from '@snapledger/crm-core/server';
import { databases } from './world';

for (const { name, open } of databases) {
  describe(`documents, ${name}`, () => {
    let db: CrmDatabase; let close: () => Promise<void>;
    before(async () => { ({ db, close } = await open()); });
    after(() => close());
    const ids = (r: { docs: Array<{ id: string }> }) => r.docs.map((d) => d.id);

    it('a document is written, merged, changed at one place and taken away', async () => {
      const a = db.doc('things/a');
      assert.equal((await a.get()).exists, false);
      await a.set({ n: 1, map: { x: 1, y: [1, 2] }, gone: undefined });
      await a.set({ map: { y: [3], z: null } }, { merge: true });
      assert.deepEqual((await a.get()).data(), { n: 1, map: { x: 1, y: [3], z: null } });
      await a.update({ 'map.x': 5, n: 2 });
      assert.deepEqual((await a.get()).data(), { n: 2, map: { x: 5, y: [3], z: null } });
      await assert.rejects(a.create({ n: 9 }), { code: 'conflict' });
      await assert.rejects(db.doc('things/none').update({ n: 1 }), { code: 'not_found' });
      await a.delete();
      assert.equal((await a.get()).exists, false);
    });
    it('a query finds, orders and stops', async () => {
      const rows: Record<string, object> = {
        a: { kind: 'x', n: 2, at: '2026-01-02', tags: ['red', 'big'], in: { who: 'me' } }, b: { kind: 'x', n: 10, at: '2026-01-10', tags: ['blue'] },
        c: { kind: 'y', n: 3, at: '2025-12-31', tags: [] }, d: { kind: null, n: 'many' }, Z: { kind: 'x', at: 'É' },
      };
      for (const [id, d] of Object.entries(rows)) await db.doc(`list/${id}`).set({ ...d });
      await db.doc('list/a/inner/a').set({ kind: 'x' });
      const q = db.collection('list');
      assert.deepEqual(ids(await q.get()), ['Z', 'a', 'b', 'c', 'd'], 'by id, the inner list apart');
      assert.deepEqual(ids(await q.where('kind', '==', 'x').where('n', '>', 2).get()), ['b'], 'a number against numbers only');
      assert.deepEqual(ids(await q.where('kind', '==', null).get()), ['d'], 'null is not "missing"');
      assert.deepEqual(ids(await q.where('kind', 'in', ['y', 'z']).get()), ['c']);
      assert.deepEqual(ids(await q.where('in.who', '==', 'me').get()), ['a']);
      assert.deepEqual(ids(await q.where('tags', 'array-contains', 'red').get()), ['a']);
      assert.deepEqual(ids(await q.where('tags', 'array-contains-any', ['red', 'blue']).get()), ['a', 'b']);
      assert.deepEqual(ids(await q.where('at', '>=', '2026-01-01').where('at', '<', '2026-02-01').get()), ['a', 'b']);
      assert.deepEqual(ids(await q.orderBy('at', 'desc').limit(3).get()), ['Z', 'b', 'a'], 'text by its letters, not by a language');
      assert.deepEqual(ids(await db.collection('nothing').get()), []);
    });
    it('changes to one document at the same time all count, one that fails leaves nothing', async () => {
      const at = db.doc('count/one');
      await Promise.all(Array.from({ length: 25 }, () => db.runTransaction(async (tx) => { const n = (await tx.get<{ n: number }>(at)).data()?.n ?? 0; tx.set(at, { n: n + 1 }); })));
      assert.deepEqual((await at.get()).data(), { n: 25 }, 'the first one too, when the document was not there');
      await assert.rejects(db.runTransaction(async (tx) => { await tx.get(at); tx.set(at, { n: 0 }); tx.update(db.doc('count/none'), { n: 1 }); }), { code: 'not_found' });
      assert.deepEqual((await at.get()).data(), { n: 25 });
    });
    it('two documents changed in the opposite order at the same time: neither waits for ever', async () => {
      const [a, b] = [db.doc('pair/a'), db.doc('pair/b')];
      await a.set({ n: 0 }); await b.set({ n: 0 });
      const both = (x: typeof a, y: typeof a) => db.runTransaction(async (tx) => { const p = (await tx.get<{ n: number }>(x)).data()!.n; const q = (await tx.get<{ n: number }>(y)).data()!.n; tx.set(x, { n: p + 1 }); tx.set(y, { n: q + 1 }); });
      await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? both(a, b) : both(b, a))));
      assert.deepEqual([(await a.get()).data(), (await b.get()).data()], [{ n: 10 }, { n: 10 }]);
    });
  });
}
