import type Database from 'better-sqlite3';
import { createServiceItemsStore } from './serviceItemsStore';
import { clampPart, partText, samePart, splitSentences, type QuotePart } from '../shared/message/sentences';
import type { QuoteScheduleItem } from '../shared/types';

export type { QuoteScheduleItem };

export interface MessagesScheduleRepo {
  list(): QuoteScheduleItem[];
  /** File a paragraph, a part of it, or a run of whole paragraphs through endOrd.
   * Only notes that return to a quote later can repeat an identical row. */
  add(msgId: string, ord: number, part?: QuotePart | null, opts?: { repeat?: boolean; endOrd?: number }): QuoteScheduleItem[];
  remove(id: string): QuoteScheduleItem[];
  /** One transaction for a whole batch — a shift-click range delete is one round trip,
   * mirroring scheduleRepo.removeMany. */
  removeMany(ids: string[]): QuoteScheduleItem[];
}

interface RefJson { msgId: string; ord: number; endOrd?: number; part?: QuotePart }
interface JoinRow { label: string; tape_no: string; title: string; text: string }

export function createMessagesScheduleRepo(db: Database.Database): MessagesScheduleRepo {
  const store = createServiceItemsStore(db, 'quote');

  const selectJoin = db.prepare(`
    SELECT p.label AS label, m.tape_no AS tape_no, m.title AS title, p.text AS text
    FROM paragraphs p JOIN messages m ON m.id = p.message_id
    WHERE p.message_id = ? AND p.ord = ?
  `);

  const selectLabel = db.prepare('SELECT label FROM paragraphs WHERE message_id = ? AND ord = ?');
  const endLabel = (msgId: string, endOrd: number): string | undefined =>
    (selectLabel.get(msgId, endOrd) as { label: string } | undefined)?.label;

  const list = (): QuoteScheduleItem[] =>
    store.listRows().flatMap((row) => {
      const ref = JSON.parse(row.ref_json) as RefJson;
      const j = selectJoin.get(ref.msgId, ref.ord) as JoinRow | undefined;
      const last = ref.endOrd === undefined ? undefined : endLabel(ref.msgId, ref.endOrd);
      // A re-import can remove either endpoint. Never silently shorten a planned range.
      if (!j || (ref.endOrd !== undefined && last === undefined)) return [];
      // Clamped against the paragraph as it reads now, so a part stored before a re-import
      // changed the sentence count can never point past the end.
      const part = ref.part ? clampPart(ref.part, splitSentences(j.text).length) : null;
      return [{
        id: row.id, msgId: ref.msgId, ord: ref.ord, tapeNo: j.tape_no, title: j.title,
        label: last === undefined ? j.label : `${j.label}–${last}`,
        text: partText(j.text, part),
        ...(ref.endOrd !== undefined ? { endOrd: ref.endOrd } : {}),
        ...(part ? { part } : {})
      }];
    });

  return {
    list,
    add(msgId, ord, part, opts) {
      const endOrd = opts?.endOrd === ord ? undefined : opts?.endOrd;
      if (!Number.isInteger(ord) || ord < 0) return list();
      const para = selectJoin.get(msgId, ord) as JoinRow | undefined;
      if (!para) return list();
      if (endOrd !== undefined && (part || !Number.isInteger(endOrd) || endOrd < ord || endLabel(msgId, endOrd) === undefined)) {
        return list();
      }
      // The part crosses IPC, so take only two whole numbers from it and nothing else.
      // Clamped against the paragraph, like the rows it is compared with, so an out-of-range
      // part can never file a second copy of a row that is already there.
      const sentenceCount = splitSentences(para.text).length;
      const wanted =
        part && Number.isInteger(part.from) && Number.isInteger(part.to) && part.from >= 0 && part.to >= part.from
          ? clampPart({ from: part.from, to: part.to }, sentenceCount)
          : null;
      store.addRow(JSON.stringify({ msgId, ord, endOrd, part: wanted ?? undefined }), (existingRefJson) => {
        if (opts?.repeat) return false;
        const ref = JSON.parse(existingRefJson) as RefJson;
        return ref.msgId === msgId && ref.ord === ord && ref.endOrd === endOrd &&
          samePart(clampPart(ref.part, sentenceCount), wanted);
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
