/**
 * Following an enquiry up: one person on the team answers for it, says what came of it in one click, and is reminded. The
 * rules a firm starts from are its template's; without them an enquiry is what it always was, and nobody is chased.
 */
import type { LocalizedText } from './fees';
import type { CrmEnquiry } from './records';
import type { EnquiryStage } from './vocab';

export interface WorkingHours {
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** HH:MM, the firm's own clock. */
  from: string;
  to: string;
}
export interface TemplateFollowUp {
  /** What the trade calls the stages between the first word and the deal; a stage without a name is not offered. */
  stages: { meeting?: LocalizedText; quoted?: LocalizedText };
  /** Who gets a new enquiry nobody knows yet: the item's person first, each in turn, or nobody (a manager gives it out). */
  assign: 'item_then_turn' | 'turn' | 'nobody';
  /** Sales people see their own and what nobody has; whoever may review sees all. */
  ownOnly: boolean;
  /** How long a person who asked may wait, in working minutes. */
  answerWithinMinutes: number;
  hours: WorkingHours;
}

export const ENQUIRY_NOTE_MAX = 1000;
/** Changes kept on one enquiry; the oldest leave first. */
export const ENQUIRY_HISTORY_MAX = 200;

/** Where it stands. What became a record is won and what was closed is lost, whoever wrote it. */
export function enquiryStageOf(e: Pick<CrmEnquiry, 'state' | 'stage'>): EnquiryStage {
  return e.state === 'converted' ? 'won' : e.state === 'closed' ? 'lost' : e.stage ?? 'new';
}

/** Minutes a zone is ahead of UTC at a moment. */
function zoneOffsetMinutes(timeZone: string, at: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(at)).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000) / 60_000);
}
const minuteOfDay = (hhmm: string): number => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0); };
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/** The working minutes between two moments, on the firm's own clock. */
export function workingMinutesBetween(hours: WorkingHours, timeZone: string, fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  const from = fromMs + zoneOffsetMinutes(timeZone, fromMs) * MINUTE;
  const to = toMs + zoneOffsetMinutes(timeZone, toMs) * MINUTE;
  const open = minuteOfDay(hours.from) * MINUTE;
  const close = minuteOfDay(hours.to) * MINUTE;
  let sum = 0;
  // Nobody is reminded of a year ago by the minute: a fortnight is enough to call it late.
  for (let day = Math.floor(from / DAY) * DAY, n = 0; day <= to && n < 15; day += DAY, n += 1) {
    if (!hours.days.includes(new Date(day).getUTCDay())) continue;
    sum += Math.max(0, Math.min(to, day + close) - Math.max(from, day + open));
  }
  return Math.floor(sum / MINUTE);
}
export function isWorkingTime(hours: WorkingHours, timeZone: string, at: number): boolean {
  const local = at + zoneOffsetMinutes(timeZone, at) * MINUTE;
  const day = Math.floor(local / DAY) * DAY;
  return hours.days.includes(new Date(day).getUTCDay()) && local - day >= minuteOfDay(hours.from) * MINUTE && local - day < minuteOfDay(hours.to) * MINUTE;
}

/** What an open enquiry asks of its person now: they wait for a first answer (`late`: longer than the firm allows), or the day to call again has come. */
export type EnquiryAttention = 'waiting' | 'late' | 'due' | 'overdue';
export function enquiryAttention(e: Pick<CrmEnquiry, 'state' | 'waitingSinceIso' | 'nextContactYmd'>, rules: Pick<TemplateFollowUp, 'answerWithinMinutes' | 'hours'> & { timeZone: string }, today: string, nowMs: number): EnquiryAttention | null {
  if (e.state !== 'open') return null;
  if (e.waitingSinceIso) return workingMinutesBetween(rules.hours, rules.timeZone, Date.parse(e.waitingSinceIso), nowMs) >= rules.answerWithinMinutes ? 'late' : 'waiting';
  if (!e.nextContactYmd || e.nextContactYmd > today) return null;
  return e.nextContactYmd === today ? 'due' : 'overdue';
}
