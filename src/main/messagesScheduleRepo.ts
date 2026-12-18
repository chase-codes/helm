import type Database from 'better-sqlite3';
import { createServiceItemsStore } from './serviceItemsStore';
import { clampPart, partText, samePart, splitSentences, type QuotePart } from '../shared/message/sentences';
import type { QuoteScheduleItem } from '../shared/types';

export type { QuoteScheduleItem };

export interface MessagesScheduleRepo {
  list(): QuoteScheduleItem[];
  /** `part` files only some of the paragraph's sentences. The same paragraph can be filed
   * more than once with different parts; an identical (paragraph, part) pair is not. */
  /** `repeat` files a quote that is already there a second time: notes that come back to
   * a quote later mean it twice. */
  add(msgId: string, ord: number, part?: QuotePart | null, opts?: { repeat?: boolean }): QuoteScheduleItem[];
  remove(id: string): QuoteScheduleItem[];
  /** One transaction for a whole batch — a shift-click range delete is one round trip,
   * mirroring scheduleRepo.removeMany. */
  removeMany(ids: string[]): QuoteScheduleItem[];
}

interface RefJson { msgId: string; ord: number; part?: QuotePart }
interface JoinRow { label: string; tape_no: string; title: string; text: string }

export function createMessagesScheduleRepo(db: Database.Database): MessagesScheduleRepo {
  const store = createServiceItemsStore(db, 'quote');

  const selectJoin = db.prepare(`
    SELECT p.label AS label, m.tape_no AS tape_no, m.title AS title, p.text AS text
    FROM paragraphs p JOIN messages m ON m.id = p.message_id
    WHERE p.message_id = ? AND p.ord = ?
  `);

  const list = (): QuoteScheduleItem[] =>
    store.listRows().flatMap((row) => {
      const ref = JSON.parse(row.ref_json) as RefJson;
      const j = selectJoin.get(ref.msgId, ref.ord) as JoinRow | undefined;
      if (!j) return [];
      // Clamped against the paragraph as it reads now, so a part stored before a re-import
      // changed the sentence count can never point past the end.
      const part = ref.part ? clampPart(ref.part, splitSentences(j.text).length) : null;
      return [{ id: row.id, msgId: ref.msgId, ord: ref.ord, label: j.label, tapeNo: j.tape_no, title: j.title, text: partText(j.text, part), ...(part ? { part } : {}) }];
    });

  const refKey = (msgId: string, ord: number, part: QuotePart | null | undefined): string =>
    `${msgId}:${ord}:${part ? `${part.from}-${part.to}` : ''}`;

  return {
    list,
    add(msgId, ord, part, opts) {
      // Dedupe against the *visible* list, not raw rows — preserves the
      // drop-missing behavior: a stored quote whose paragraph no longer exists
      // never blocks an add.
      const visible = new Set(list().map((x) => refKey(x.msgId, x.ord, x.part)));
      // The part crosses IPC, so take only two whole numbers from it and nothing else.
      // Clamped against the paragraph, like the rows it is compared with, so an out-of-range
      // part can never file a second copy of a row that is already there.
      const para = selectJoin.get(msgId, ord) as JoinRow | undefined;
      const wanted =
        para && part && Number.isInteger(part.from) && Number.isInteger(part.to) && part.from >= 0 && part.to >= part.from
          ? clampPart({ from: part.from, to: part.to }, splitSentences(para.text).length)
          : null;
      store.addRow(JSON.stringify(wanted ? { msgId, ord, part: wanted } : { msgId, ord }), (existingRefJson) => {
        if (opts?.repeat) return false;
        const ref = JSON.parse(existingRefJson) as RefJson;
        return ref.msgId === msgId && ref.ord === ord && samePart(ref.part, wanted) && visible.has(refKey(msgId, ord, wanted));
      });
      return list();
    },
    remove(id) {
      store.remove(id);
      return list();
    },
    removeMany(ids) {
      store.removeMany(ids);
      return list();
    },
  };
}
