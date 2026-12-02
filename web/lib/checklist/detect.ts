// Document type from the text of an upload, by rules: a few words per type, in English and Kiswahili.
// The plan's vision model is not used here (no vision call exists in lib/llm.ts). A reading below
// APP_SETTINGS.documentTypeMinConfidence (0.7) is not accepted: the person is asked which document it is.
// The text is data: nothing in it is ever followed as an instruction, and nothing here logs it.
import { APP_SETTINGS } from '../config/app-settings';
import type { DocumentType } from './items';

interface Rule { type: DocumentType; patterns: RegExp[] }

// Each type has the patterns that mark it. Confidence = patterns matched / patterns tried, for the best type.
const RULES: Rule[] = [
  { type: 'mpesa_statement', patterns: [/\bm-?pesa\b|\bsafaricom\b/i, /\btransaction\b|\bmiamala\b/i, /\bbalance\b|\bsalio\b/i, /\bpaid in\b|\bpaid out\b|\bwithdrawn\b/i] },
  { type: 'bank_statement', patterns: [/\baccount statement\b|\btaarifa ya akaunti\b/i, /\bbalance brought forward\b|\bopening balance\b|\bsalio la mwanzo\b/i, /\bbank\b|\bbenki\b/i, /\bdebit\b|\bcredit\b/i] },
  { type: 'sale_agreement', patterns: [/\bsale agreement\b|\bagreement for sale\b|\bmakubaliano ya mauzo\b/i, /\bvendor\b|\bmuuzaji\b/i, /\bpurchaser\b|\bmnunuzi\b/i, /\bconsideration\b/i] },
  { type: 'title', patterns: [/\btitle deed\b|\bcertificate of title\b|\bhati miliki\b/i, /\bregistered proprietor\b|\bmmiliki\b/i, /\bland registry\b|\bland registrar\b/i] },
  { type: 'receipt', patterns: [/\breceipt\b|\brisiti\b/i, /\bpaid with thanks\b|\bumelipwa\b/i, /\bamount\b|\bkiasi\b/i] },
  { type: 'authorisation_letter', patterns: [/\bauthori[sz]ation\b|\bauthori[sz]e\b|\bidhini\b/i, /\bI hereby authori[sz]e\b|\bnakuidhinisha\b/i, /\bon my behalf\b|\bkwa niaba yangu\b/i] },
  { type: 'letter', patterns: [/\bdear\b|\bmpendwa\b/i, /\byours faithfully\b|\byours sincerely\b|\bwako mwaminifu\b/i, /\bre:|\bkuhusu\b/i] },
  { type: 'id', patterns: [/\brepublic of kenya\b|\bjamhuri ya kenya\b/i, /\bidentity card\b|\bnational id\b|\bkitambulisho\b|\bpassport\b|\bdriving licen[cs]e\b|\bleseni\b/i] },
];

export interface Detection {
  type: DocumentType;
  confidence: number;
  /** 'accept' when the confidence is at or above the threshold; otherwise the person is asked. */
  decision: 'accept' | 'ask_user';
}

export function detectDocumentType(text: string, minConfidence: number = APP_SETTINGS.documentTypeMinConfidence): Detection {
  let best: { type: DocumentType; score: number } = { type: 'other', score: 0 };
  let tie = false;
  for (const rule of RULES) {
    const hits = rule.patterns.filter((p) => p.test(text)).length;
    const score = hits / rule.patterns.length;
    if (score > best.score) { best = { type: rule.type, score }; tie = false; }
    else if (score === best.score && score > 0) tie = true;
  }
  // Two types matching equally well is not a reading the app can accept.
  const confidence = tie ? Math.min(best.score, minConfidence - 0.01) : best.score;
  const decision = best.type !== 'other' && confidence >= minConfidence ? 'accept' : 'ask_user';
  return { type: best.type, confidence: Number(confidence.toFixed(3)), decision };
}
