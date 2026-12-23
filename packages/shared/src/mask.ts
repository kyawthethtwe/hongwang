import { findPhoneNumbersInText } from 'libphonenumber-js';
import { LinkifyIt } from 'linkify-it';

/** '@hongwang/shared/mask': hides contact details until a booking is confirmed (own entry). */
export const HIDDEN = '[hidden]';

export interface MaskResult {
  text: string;
  masked: boolean;
}

// Also links without http://, plus a few common TLDs.
const linkify = new LinkifyIt({ fuzzyLink: true }).tlds(['app', 'dev', 'link', 'page', 'site', 'online', 'store'], true);

const THAI_DIGITS = /[๐-๙]/g;
const toAsciiDigits = (s: string) => s.replace(THAI_DIGITS, (d) => String(d.charCodeAt(0) - 0x0e50));

const HANDLE = String.raw`@?([A-Za-z0-9][A-Za-z0-9._-]{2,})`;
/** Needs "id", ":" or "@" after the keyword, so "in line with" stays. */
const LATIN_KEYWORD = new RegExp(
  String.raw`\b(?:line|ig|insta(?:gram)?|fb|facebook|whats\s?app|wechat|telegram|tg)\b` +
    // "LINE: x", "LINE me: x", "line id is x", "line me x"
    String.raw`(?:(?:\s+(?:me|my|id|is|at|on|here))*\s*[:：=]|\s+(?:id|me)\b(?:\s+is)?)\s*` +
    HANDLE,
  'giu',
);
const AT_KEYWORD = /\b(?:line|ig|insta(?:gram)?|fb|facebook|whats\s?app|wechat|telegram|tg)\s*@([A-Za-z0-9][A-Za-z0-9._-]{2,})/giu;
/** Thai keyword, a few Thai words ("ไลน์มาที่ ..."), then a Latin handle. */
const THAI_KEYWORD = new RegExp(
  String.raw`(?:ไลน์|ไอดี|ไอจี|อินสตา|เฟสบุ๊ค|เฟซบุ๊ก|เฟส|วอทส์แอป|วอทส์แอพ)[฀-๿\s]{0,15}?\s*(?:id\s*)?[:：=]?\s*` + HANDLE,
  'gu',
);
const BARE_HANDLE = /(?<![\w@.])@([A-Za-z0-9][A-Za-z0-9._-]{2,})/gu;
/** Digits split by spaces, dots or dashes ("0 8 1 2 3 4 5 6 7 8"). */
const SPACED_DIGITS = /\+?\d(?:[\s.\-()]*\d){8,}/g;

type Range = [start: number, end: number];

/** The handle's range: the last group, at the end of the match. */
function tailGroup(m: RegExpExecArray): Range {
  const group = m[1]!;
  const end = m.index + m[0].length;
  const start = end - group.length;
  // Hide the "@" of "@ploy" too.
  return [m[0][start - m.index - 1] === '@' ? start - 1 : start, end];
}

function contactRanges(text: string): Range[] {
  const s = toAsciiDigits(text);
  const ranges: Range[] = [];
  for (const m of linkify.match(s) ?? []) ranges.push([m.index, m.lastIndex]);
  for (const f of findPhoneNumbersInText(s, 'TH')) {
    // Thai numbers start with 0, foreign ones with +; the rest are dates or counts.
    if (/^[+0]/.test(s.slice(f.startsAt, f.endsAt).replace(/[\s(]/g, ''))) ranges.push([f.startsAt, f.endsAt]);
  }
  for (const m of s.matchAll(SPACED_DIGITS)) {
    const digits = m[0].replace(/\D/g, '');
    if (/^[+0]/.test(m[0]) && digits.length >= 9 && digits.length <= 13) ranges.push([m.index, m.index + m[0].length]);
  }
  for (const re of [LATIN_KEYWORD, AT_KEYWORD, THAI_KEYWORD, BARE_HANDLE]) {
    for (const m of s.matchAll(re)) ranges.push(tailGroup(m));
  }
  return ranges;
}

/** Merges overlapping ranges into one [hidden]. */
function merge(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** maskContacts('Call 081 234 5678') → { text: 'Call [hidden]', masked: true } */
/** Where contact details are, as [start, end) ranges (for highlighting in moderation). */
export const findContacts = (text: string): { start: number; end: number }[] =>
  merge(contactRanges(text)).map(([start, end]) => ({ start, end }));

export function maskContacts(text: string): MaskResult {
  const ranges = merge(contactRanges(text));
  if (!ranges.length) return { text, masked: false };
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    out += text.slice(at, start) + HIDDEN;
    at = end;
  }
  return { text: out + text.slice(at), masked: true };
}
