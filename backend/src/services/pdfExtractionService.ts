import { createRequire } from 'module';
import path from 'path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import { AnswerOption, ExtractionStatus, QuestionType } from '../models/Question.js';
import { detectCorruptedDevanagari, normalizeDevanagariText } from '../utils/unicode.js';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
const CMAP_URL = path.join(pdfjsRoot, 'cmaps') + path.sep;
const STANDARD_FONT_DATA_URL = path.join(pdfjsRoot, 'standard_fonts') + path.sep;

export interface SourceCropBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface ExtractedQuestionCandidate {
  questionNumber: number;
  section: string;
  questionText: string;
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctAnswer: AnswerOption | null;
  acceptedAnswers: AnswerOption[];
  isBonus: boolean;
  isExcluded: boolean;
  explanation: string;
  language: 'en' | 'hi' | 'bilingual';
  questionType: QuestionType;
  displayOrder: number;
  extraction: {
    confidence: number;
    answerConfidence: number;
    status: ExtractionStatus;
    flags: string[];
    sourcePage: number;
    sourceCrop?: SourceCropBox;
  };
}

export interface ExtractionReport {
  questions: ExtractedQuestionCandidate[];
  summary: {
    totalPages: number;
    extractedQuestions: number;
    parsedOptionsCount: number;
    missingOptionsCount: number;
    missingAnswersCount: number;
    ocrRequiredCount: number;
    missingDiagramsCount: number;
    duplicateWarnings: string[];
    numberingWarnings: string[];
    missingQuestionNumbers: number[];
    verifiedCount: number;
    needsReviewCount: number;
    flaggedCount: number;
    excludedCount: number;
    verifiedByAdmin: boolean;
    answerKeyVerified: boolean;
  };
  extractedTextSnippet: string;
}

interface PositionedItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PageTextLine {
  y: number;
  minX: number;
  maxX: number;
  topY: number;
  bottomY: number;
  text: string;
}

function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

function detectLanguage(text: string): 'en' | 'hi' | 'bilingual' {
  const hindiMatches = text.match(/[\u0900-\u097F]/g)?.length || 0;
  const latinMatches = text.match(/[a-zA-Z]/g)?.length || 0;
  if (hindiMatches > 5 && latinMatches > 10) return 'bilingual';
  if (hindiMatches > 5) return 'hi';
  return 'en';
}

function normalizeForHeaderFooter(text: string): string {
  return text
    .replace(/\bPage\s*\d+(?:\s*of\s*\d+)?\b/gi, 'PAGE_NUM')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isMarginMetadataLine(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (/^Page\s*\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(t)) return true;
  if (/^Candidate\s*:/i.test(t)) return true;
  if (/Do not mark answers on this paper/i.test(t)) return true;
  if (/use the OMR sheet/i.test(t)) return true;
  if (/^Date:\s*\d+/i.test(t) && /\b\d+\s*Qs\b/i.test(t)) return true;
  return false;
}

export function detectMetadataContamination(text: string): boolean {
  const patterns = [
    /Candidate\s*:/i,
    /Do not mark answers on this paper/i,
    /use the OMR sheet/i,
    /\bPage\s+\d+\s*(?:of\s*\d+)?\b/i,
    /\b\d+\s*Qs\s*\|\s*\d+\s*min\b/i
  ];
  return patterns.some((p) => p.test(text));
}

const SECTION_ALIASES: Array<{ canonical: string; patterns: RegExp[] }> = [
  {
    canonical: 'General Intelligence & Reasoning',
    patterns: [
      /\bgeneral\s+intelligence\s*(?:&|and)?\s*reasoning\b/i,
      /\bgeneral\s+intelligence\b/i,
      /\blogical\s+reasoning\b/i,
      /\breasoning\b/i,
      /सामान्य\s*बुद्धिमत्ता\s*(?:एवं|और|तथा)?\s*तर्कशक्ति/,
      /तर्कशक्ति/
    ]
  },
  {
    canonical: 'General Knowledge & General Awareness',
    patterns: [
      /\bgeneral\s+knowledge\s*(?:&|and)?\s*general\s+awareness\b/i,
      /\bgeneral\s+awareness\b/i,
      /\bgeneral\s+knowledge\b/i,
      /\bg\.?\s*k\.?\s*(?:&|and)\s*g\.?\s*a\.?\b/i,
      /सामान्य\s*ज्ञान\s*(?:एवं|और|तथा)?\s*सामान्य\s*जागरूकता/,
      /सामान्य\s*ज्ञान/
    ]
  },
  {
    canonical: 'Elementary Mathematics',
    patterns: [
      /\belementary\s+math(?:ematics|s)?\b/i,
      /\bquantitative\s+aptitude\b/i,
      /\bmathematics\b/i,
      /प्रारंभिक\s*गणित/,
      /गणित/
    ]
  },
  {
    canonical: 'Hindi',
    patterns: [
      /\bgeneral\s+hindi\b/i,
      /\bhindi\s+comprehension\b/i,
      /\bhindi\s+language\b/i,
      /\bhindi\b/i,
      /सामान्य\s*हिन्दी/,
      /सामान्य\s*हिंदी/,
      /हिन्दी/,
      /हिंदी/
    ]
  }
];

function canonicalizeSectionName(raw: string): string {
  const cleaned = raw
    .replace(/^(?:section|part|subject|भाग|खंड)\s*[-–:\s]*[A-Z0-9IVXअ-द]*\s*[-–:\s]*/i, '')
    .replace(/\|.*$/, '')
    .replace(/\((?:Q\.?\s*\d+[^)]*|\d+\s*Qs?[^)]*)\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const target = cleaned || raw.trim();
  for (const entry of SECTION_ALIASES) {
    if (entry.patterns.some((p) => p.test(target) || p.test(raw))) {
      return entry.canonical;
    }
  }
  return target;
}

function isSectionHeader(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 120) return null;
  if (/^section-wise\b/i.test(trimmed)) return null;
  if (/^\d{1,3}\s*[.)]/.test(trimmed) || /^(?:Q\.?\s*|Question\s+|प्रश्न\s*)\d+/i.test(trimmed)) {
    return null;
  }

  // Match "SECTION: GENERAL AWARENESS | Q1–40 | 40 marks" or "Part A: General Intelligence & Reasoning"
  const pipeSection = /^(?:section|part|subject|भाग|खंड)\s*(?:[A-D0-9IVXअ-द]+)?\s*[:\-–]\s*([^|]+)(?:\|.*)?$/i.exec(trimmed);
  if (pipeSection) {
    return canonicalizeSectionName(pipeSection[1]);
  }

  const sectionRegex =
    /^(?:section|part|भाग|खंड)\s*[-–:]?\s*([A-Z0-9IVX]+)?(?:\s*[-–:]\s*(.+))?$/i;
  const m = sectionRegex.exec(trimmed);
  if (m && (m[1] || m[2])) {
    return canonicalizeSectionName(m[2] ? m[2] : trimmed);
  }

  // Direct match against known SSC GD and general exam section headings (standalone line)
  const withoutParens = trimmed
    .replace(/\((?:Q\.?\s*\d+[^)]*|\d+\s*Qs?[^)]*|[^)]*marks[^)]*)\)/gi, '')
    .replace(/[:\-–]\s*$/, '')
    .trim();

  for (const entry of SECTION_ALIASES) {
    for (const p of entry.patterns) {
      const m2 = p.exec(withoutParens);
      if (m2 && m2[0].length >= withoutParens.length * 0.65) {
        return entry.canonical;
      }
    }
  }

  const otherKnownSubjects = [
    'english comprehension',
    'english language',
    'general science',
    'physics',
    'chemistry',
    'computer science'
  ];
  const lower = withoutParens.toLowerCase();
  if (otherKnownSubjects.some((s) => lower === s || lower.startsWith(`${s} (`) || lower.startsWith(`${s}:`))) {
    return withoutParens;
  }
  return null;
}

function splitTrailingSectionHeading(line: string): { cleanLine: string; nextSection: string | null } {
  const trailingPatterns = [
    /\s+((?:PART|SECTION|SUBJECT)\s*[A-D0-9IVX]*\s*[:\-–]?\s*(?:GENERAL\s+INTELLIGENCE\s*(?:&|AND)?\s*REASONING|GENERAL\s+KNOWLEDGE\s*(?:&|AND)?\s*GENERAL\s+AWARENESS|ELEMENTARY\s+MATHEMATICS|GENERAL\s+HINDI|HINDI|ENGLISH\s+COMPREHENSION))$/i,
    /\s+(GENERAL\s+INTELLIGENCE\s*(?:&|AND)?\s*REASONING|GENERAL\s+KNOWLEDGE\s*(?:&|AND)?\s*GENERAL\s+AWARENESS|ELEMENTARY\s+MATHEMATICS|GENERAL\s+HINDI|सामान्य\s*बुद्धिमत्ता\s*(?:एवं|और)?\s*तर्कशक्ति|सामान्य\s*ज्ञान\s*(?:एवं|और)?\s*सामान्य\s*जागरूकता|प्रारंभिक\s*गणित|सामान्य\s*हिन्दी)$/i
  ];
  for (const p of trailingPatterns) {
    const m = p.exec(line);
    if (m && m.index > 0) {
      return {
        cleanLine: line.slice(0, m.index).trim(),
        nextSection: canonicalizeSectionName(m[1])
      };
    }
  }
  return { cleanLine: line, nextSection: null };
}

function isSummaryOrSyllabusLine(line: string): boolean {
  // e.g. "1–40: General Awareness | Q41–70: Reasoning | Q71–100: Mathematics"
  if (/Q\d+[–\-]\d+/i.test(line) && line.includes('|')) return true;
  if (/^\d+\s*[–\-]\s*\d+\s*:/.test(line)) return true;
  return false;
}

function parseInlineOptions(line: string): Partial<Record<AnswerOption, string>> | null {
  const hiMap: Record<string, AnswerOption> = { अ: 'A', ब: 'B', स: 'C', द: 'D' };
  const pattern =
    /(?:^|\s)(?:\(([A-Da-dअ-द])\)|([A-Da-dअ-द])[.)])\s+(.+?)(?=(?:\s+(?:\([A-Da-dअ-द]\)|[A-Da-dअ-द][.)])\s+)|$)/g;
  const found: Partial<Record<AnswerOption, string>> = {};
  let count = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    const rawKey = match[1] || match[2];
    const letter = (hiMap[rawKey] || rawKey.toUpperCase()) as AnswerOption;
    const val = match[3].trim();
    if (['A', 'B', 'C', 'D'].includes(letter) && val) {
      found[letter] = val;
      count++;
    }
  }

  return count >= 2 ? found : null;
}

function matchSingleOptionStart(line: string): { letter: AnswerOption; text: string } | null {
  const m = /^(?:\(([A-Da-d])\)|([A-Da-d])[.)])\s+(.+)$/.exec(line.trim());
  if (m) {
    return {
      letter: (m[1] || m[2]).toUpperCase() as AnswerOption,
      text: m[3].trim()
    };
  }
  const hiMap: Record<string, AnswerOption> = { अ: 'A', ब: 'B', स: 'C', द: 'D' };
  const hm = /^(?:\(([अ-द])\)|([अ-द])[.)])\s+(.+)$/.exec(line.trim());
  if (hm) {
    const key = hm[1] || hm[2];
    if (hiMap[key]) {
      return { letter: hiMap[key], text: hm[3].trim() };
    }
  }
  return null;
}

function matchQuestionStart(line: string): { num: number; text: string } | null {
  const trimmed = normalizeDevanagariDigits(line.trim());
  if (isSummaryOrSyllabusLine(trimmed)) return null;

  const qm =
    /^(?:Q\.?\s*|Question\s+|प्रश्न\s*|प्र\.?\s*)(\d{1,3})\s*[.):\-–]?\s*(.*)$/i.exec(trimmed);
  if (qm) {
    const n = Number(qm[1]);
    if (n >= 1 && n <= 300) {
      return { num: n, text: qm[2].trim() };
    }
  }
  const numDot = /^(\d{1,3})\s*[.)]\s*(.*)$/.exec(trimmed);
  if (numDot) {
    const n = Number(numDot[1]);
    const rest = numDot[2].trim();
    // Avoid matching standalone page numbers or decimals unless there's text or it's clearly a numbered stem
    if (n >= 1 && n <= 300 && (rest.length > 0 || /^\d{1,3}[.)]$/.test(trimmed))) {
      return { num: n, text: rest };
    }
  }
  return null;
}

function matchInlineAnswer(line: string): AnswerOption | null {
  const m = /^(?:Ans(?:wer)?|Correct\s*Answer|उत्तर)\s*[:.\-–]?\s*\(?([A-Da-d])\)?/i.exec(
    line.trim()
  );
  if (m) {
    return m[1].toUpperCase() as AnswerOption;
  }
  return null;
}

function groupItemsIntoLines(subset: PositionedItem[]): PageTextLine[] {
  const rowBuckets: Array<{ y: number; items: PositionedItem[] }> = [];
  for (const item of subset) {
    const existing = rowBuckets.find((g) => Math.abs(g.y - item.y) <= 4);
    if (existing) {
      existing.items.push(item);
    } else {
      rowBuckets.push({ y: item.y, items: [item] });
    }
  }
  rowBuckets.sort((a, b) => b.y - a.y);

  const combiningOrMatraStart = /^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]/;
  const endsWithVirama = /\u094D$/;
  const hasDevanagari = /[\u0900-\u097F]/;

  return rowBuckets
    .map((bucket) => {
      bucket.items.sort((a, b) => a.x - b.x);
      let lineText = '';
      let prevItem: PositionedItem | null = null;
      let minX = Infinity;
      let maxX = -Infinity;
      let topY = -Infinity;
      let bottomY = Infinity;

      for (const it of bucket.items) {
        const piece = it.str.normalize('NFC');
        if (!piece) continue;
        minX = Math.min(minX, it.x);
        maxX = Math.max(maxX, it.x + Math.max(it.width, piece.length * 4));
        const h = Math.max(it.height || 11, 8);
        topY = Math.max(topY, it.y + h);
        bottomY = Math.min(bottomY, it.y - 2);

        if (!prevItem) {
          lineText = piece;
        } else {
          const gap = it.x - (prevItem.x + prevItem.width);
          const joinTight =
            combiningOrMatraStart.test(piece) ||
            endsWithVirama.test(lineText) ||
            (gap < 1.5 && (hasDevanagari.test(lineText) || hasDevanagari.test(piece)));
          lineText += joinTight ? piece : ` ${piece}`;
        }
        prevItem = it;
      }
      return {
        y: bucket.y,
        minX: minX === Infinity ? 0 : minX,
        maxX: maxX === -Infinity ? 0 : maxX,
        topY: topY === -Infinity ? bucket.y + 11 : topY,
        bottomY: bottomY === Infinity ? bucket.y - 2 : bottomY,
        text: normalizeDevanagariText(lineText.replace(/\s+/g, ' ').trim())
      };
    })
    .filter((g) => Boolean(g.text));
}

export { detectCorruptedDevanagari };

export async function extractQuestionsFromPdfBuffer(buffer: Buffer): Promise<ExtractionReport> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
    useSystemFonts: true,
    disableFontFace: true
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;

  interface RawPageData {
    page: number;
    width: number;
    height: number;
    items: PositionedItem[];
    marginLines: PageTextLine[];
    hasImages: boolean;
  }

  const rawPages: RawPageData[] = [];
  const marginFrequency = new Map<string, Set<number>>();

  // Pass 1: Collect items & detect repeated header/footer patterns in top/bottom 55pt margins
  for (let p = 1; p <= totalPages; p++) {
    const page = await pdfDoc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    let hasImages = false;
    try {
      const ops = await page.getOperatorList();
      const OPS = pdfjsLib.OPS;
      hasImages = ops.fnArray.some(
        (fn: number) =>
          fn === OPS.paintImageXObject ||
          fn === OPS.paintInlineImageXObject ||
          fn === OPS.paintImageMaskXObject
      );
    } catch {
      hasImages = false;
    }

    const items: PositionedItem[] = (
      textContent.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>
    )
      .filter((it) => (it.str || '').trim().length > 0)
      .map((it) => ({
        str: (it.str || '').trim().normalize('NFC'),
        x: it.transform ? it.transform[4] : 0,
        y: it.transform ? Math.round(it.transform[5]) : 0,
        width: it.width ?? 0,
        height: it.height ?? (it.transform ? Math.abs(it.transform[3]) : 11)
      }));

    const marginItems = items.filter((it) => it.y > vp.height - 36 || it.y < 36);
    const marginLines = groupItemsIntoLines(marginItems);
    for (const ml of marginLines) {
      if (matchQuestionStart(ml.text) || matchSingleOptionStart(ml.text) || isSectionHeader(ml.text)) {
        continue;
      }
      const norm = normalizeForHeaderFooter(ml.text);
      if (!norm) continue;
      const pagesSet = marginFrequency.get(norm) || new Set<number>();
      pagesSet.add(p);
      marginFrequency.set(norm, pagesSet);
    }

    rawPages.push({
      page: p,
      width: vp.width,
      height: vp.height,
      items,
      marginLines,
      hasImages
    });
  }

  // Determine which margin lines are repeated headers/footers across pages
  const repeatedMarginNorms = new Set<string>();
  for (const [norm, pagesSet] of marginFrequency.entries()) {
    if (pagesSet.size >= 2 || (totalPages === 1 && norm.includes('page_num'))) {
      repeatedMarginNorms.add(norm);
    }
  }

  const pageLines: Array<{
    page: number;
    width: number;
    height: number;
    lines: PageTextLine[];
    hasImages: boolean;
    sparseText: boolean;
  }> = [];
  let fullSnippet = '';

  // Pass 2: Filter out header/footer margin items and reconstruct reading order (1-col or 2-col)
  for (const rp of rawPages) {
    const bodyItems = rp.items.filter((it) => {
      const inMargin = it.y > rp.height - 36 || it.y < 36;
      if (!inMargin) return true;

      // Check if this margin item belongs to a repeated header/footer line or explicit margin metadata
      const matchingLine = rp.marginLines.find((ml) => Math.abs(ml.y - it.y) <= 4);
      if (matchingLine) {
        if (
          matchQuestionStart(matchingLine.text) ||
          matchSingleOptionStart(matchingLine.text) ||
          isSectionHeader(matchingLine.text)
        ) {
          return true;
        }
        const norm = normalizeForHeaderFooter(matchingLine.text);
        if (repeatedMarginNorms.has(norm) || isMarginMetadataLine(matchingLine.text)) {
          return false;
        }
      }
      return !isMarginMetadataLine(it.str);
    });

    const midX = rp.width / 2 - 5;
    const leftItems = bodyItems.filter((it) => it.x < midX);
    const rightItems = bodyItems.filter((it) => it.x >= midX);
    const leftGrouped = groupItemsIntoLines(leftItems);
    const rightGrouped = groupItemsIntoLines(rightItems);
    const leftQCount = leftGrouped.filter((l) => Boolean(matchQuestionStart(l.text))).length;
    const rightQCount = rightGrouped.filter((l) => Boolean(matchQuestionStart(l.text))).length;
    const hasTwoColumns =
      leftItems.length >= 6 &&
      rightItems.length >= 6 &&
      leftQCount >= 1 &&
      rightQCount >= 1;

    const lines = hasTwoColumns
      ? [...leftGrouped, ...rightGrouped]
      : groupItemsIntoLines(bodyItems);

    const pageText = lines.map((l) => l.text).join('\n');
    const nonWsLen = pageText.replace(/\s+/g, '').length;
    const sparseText = nonWsLen < 35;

    if (fullSnippet.length < 1500) {
      fullSnippet += (fullSnippet ? '\n' : '') + pageText.slice(0, 500);
    }

    pageLines.push({
      page: rp.page,
      width: rp.width,
      height: rp.height,
      lines,
      hasImages: rp.hasImages,
      sparseText
    });
  }

  const questions: ExtractedQuestionCandidate[] = [];
  let currentSection = 'General';
  let current: ExtractedQuestionCandidate | null = null;
  let currentBoxes: Array<{ page: number; width: number; height: number; line: PageTextLine }> = [];
  let activeOption: AnswerOption | null = null;
  let ocrRequiredCount = 0;

  const finalizeCurrent = () => {
    if (!current) return;
    const opts = current.options;
    const filledKeys = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => Boolean(opts[k]?.trim()));
    const filledCount = filledKeys.length;

    // Compute bounding box crop on sourcePage
    const pageBoxes = currentBoxes.filter((b) => b.page === current!.extraction.sourcePage);
    if (pageBoxes.length > 0) {
      const pw = pageBoxes[0].width || 595;
      const ph = pageBoxes[0].height || 842;
      const padX = 12;
      const padY = 10;
      const minX = Math.max(0, Math.min(...pageBoxes.map((b) => b.line.minX)) - padX);
      const maxX = Math.min(pw, Math.max(...pageBoxes.map((b) => b.line.maxX)) + padX);
      const maxTopY = Math.min(ph, Math.max(...pageBoxes.map((b) => b.line.topY)) + padY);
      const minBottomY = Math.max(0, Math.min(...pageBoxes.map((b) => b.line.bottomY)) - padY);

      const normX = Math.max(0, Math.min(0.95, minX / pw));
      const normY = Math.max(0, Math.min(0.95, (ph - maxTopY) / ph));
      const normW = Math.max(0.15, Math.min(1 - normX, (maxX - minX) / pw));
      const normH = Math.max(0.04, Math.min(1 - normY, (maxTopY - minBottomY) / ph));
      const spansMultiplePages = currentBoxes.some((b) => b.page !== current!.extraction.sourcePage);

      current.extraction.sourceCrop = {
        page: current.extraction.sourcePage,
        x: Number(normX.toFixed(4)),
        y: Number(normY.toFixed(4)),
        width: Number(normW.toFixed(4)),
        height: Number(normH.toFixed(4)),
        confidence: spansMultiplePages ? 0.65 : 0.92
      };
    }

    current.questionText = normalizeDevanagariText(current.questionText);
    current.options = {
      A: normalizeDevanagariText(current.options.A),
      B: normalizeDevanagariText(current.options.B),
      C: normalizeDevanagariText(current.options.C),
      D: normalizeDevanagariText(current.options.D)
    };

    const combined = `${current.questionText} ${current.options.A} ${current.options.B} ${current.options.C} ${current.options.D}`.normalize('NFC');
    current.language = detectLanguage(combined);

    let confidence = current.extraction.flags.includes('IMAGE_DETECTED_ON_PAGE') ? 0.8 : 0.95;

    if (filledCount < 4) {
      if (!current.extraction.flags.includes('MISSING_OPTIONS')) {
        current.extraction.flags.push('MISSING_OPTIONS');
      }
      confidence = Math.min(confidence, 0.45);
    } else {
      // Check for duplicate options (e.g. A === B)
      const normOpts = filledKeys.map((k) => current!.options[k].trim().toLowerCase());
      if (new Set(normOpts).size < 4) {
        current.extraction.flags.push('DUPLICATE_OPTIONS');
        confidence = Math.min(confidence, 0.72);
      }
    }

    if (!current.questionText || current.questionText.length < 5) {
      if (!current.extraction.flags.includes('INCOMPLETE_QUESTION_TEXT')) {
        current.extraction.flags.push('INCOMPLETE_QUESTION_TEXT');
      }
      confidence = Math.min(confidence, 0.35);
    }

    if (detectMetadataContamination(combined)) {
      if (!current.extraction.flags.includes('SUSPICIOUS_METADATA')) {
        current.extraction.flags.push('SUSPICIOUS_METADATA');
      }
      confidence = Math.min(confidence, 0.65);
    }

    const corruption = detectCorruptedDevanagari(combined);
    if (corruption.corrupted) {
      for (const r of corruption.reasons) {
        if (!current.extraction.flags.includes(r)) current.extraction.flags.push(r);
      }
      if (!current.extraction.flags.includes('HINDI_TEXT_CORRUPTED')) {
        current.extraction.flags.push('HINDI_TEXT_CORRUPTED');
      }
      confidence = Math.min(confidence, 0.35);
    }

    current.extraction.confidence = Number(confidence.toFixed(2));

    // Confidence-based verification (independent of answer key):
    // High confidence (>= 0.85, zero flags) -> verified
    // Low confidence (< 0.55 or critical flags) -> ocr_required / flagged
    // Medium confidence -> needs_review
    if (
      current.extraction.flags.includes('HINDI_TEXT_CORRUPTED') ||
      current.extraction.flags.includes('OCR_VERIFICATION_REQUIRED')
    ) {
      current.extraction.status = 'ocr_required';
    } else if (
      confidence < 0.55 ||
      current.extraction.flags.includes('INCOMPLETE_QUESTION_TEXT') ||
      current.extraction.flags.includes('MISSING_OPTIONS')
    ) {
      current.extraction.status = 'flagged';
    } else if (confidence >= 0.85 && current.extraction.flags.length === 0) {
      current.extraction.status = 'verified';
    } else {
      current.extraction.status = 'needs_review';
    }

    questions.push(current);
    current = null;
    currentBoxes = [];
    activeOption = null;
  };

  for (const pageObj of pageLines) {
    if (pageObj.sparseText) {
      ocrRequiredCount++;
      finalizeCurrent();
      questions.push({
        questionNumber: questions.length + 1,
        section: currentSection,
        questionText: `[Scanned Page ${pageObj.page}] Requires OCR verification or manual entry.`,
        options: { A: '', B: '', C: '', D: '' },
        correctAnswer: null,
        acceptedAnswers: [],
        isBonus: false,
        isExcluded: false,
        explanation: '',
        language: 'en',
        questionType: pageObj.hasImages ? 'image_mcq' : 'mcq',
        displayOrder: questions.length + 1,
        extraction: {
          confidence: 0.2,
          answerConfidence: 0,
          status: 'ocr_required',
          flags: ['OCR_VERIFICATION_REQUIRED', 'MISSING_OPTIONS'],
          sourcePage: pageObj.page
        }
      });
      continue;
    }

    for (const lineObj of pageObj.lines) {
      const line = lineObj.text;
      const sectionHit = isSectionHeader(line);
      if (sectionHit) {
        finalizeCurrent();
        currentSection = sectionHit;
        continue;
      }

      if (isSummaryOrSyllabusLine(line)) continue;

      const ansHit = matchInlineAnswer(line);
      if (ansHit && current) {
        current.correctAnswer = ansHit;
        continue;
      }

      const qHit = matchQuestionStart(line);
      const isLikelyWrappedNumberInStem =
        qHit &&
        current &&
        !/^(?:Q\.?\s*|Question\s+|प्रश्न\s*|प्र\.?\s*)/i.test(line.trim()) &&
        !activeOption &&
        !current.options.A &&
        qHit.num < current.questionNumber &&
        qHit.num !== current.questionNumber + 1 &&
        qHit.num !== 1;

      if (qHit && !isLikelyWrappedNumberInStem) {
        finalizeCurrent();
        const { cleanLine: cleanQText, nextSection: trailingSec } = splitTrailingSectionHeading(qHit.text);
        const flags: string[] = [];
        if (pageObj.hasImages) {
          flags.push('IMAGE_DETECTED_ON_PAGE');
        }
        current = {
          questionNumber: qHit.num,
          section: currentSection,
          questionText: cleanQText,
          options: { A: '', B: '', C: '', D: '' },
          correctAnswer: null,
          acceptedAnswers: [],
          isBonus: false,
          isExcluded: false,
          explanation: '',
          language: 'en',
          questionType: pageObj.hasImages ? 'image_mcq' : 'mcq',
          displayOrder: questions.length + 1,
          extraction: {
            confidence: pageObj.hasImages ? 0.8 : 0.95,
            answerConfidence: 0,
            status: 'verified',
            flags,
            sourcePage: pageObj.page
          }
        };
        currentBoxes = [{ page: pageObj.page, width: pageObj.width, height: pageObj.height, line: lineObj }];
        activeOption = null;
        if (trailingSec) {
          currentSection = trailingSec;
        }
        continue;
      }

      if (!current) continue;

      currentBoxes.push({ page: pageObj.page, width: pageObj.width, height: pageObj.height, line: lineObj });

      const inlineOpts = parseInlineOptions(line);
      if (inlineOpts) {
        for (const k of ['A', 'B', 'C', 'D'] as AnswerOption[]) {
          if (inlineOpts[k]) current.options[k] = inlineOpts[k]!;
        }
        activeOption = null;
        continue;
      }

      const optHit = matchSingleOptionStart(line);
      if (optHit) {
        current.options[optHit.letter] = optHit.text;
        activeOption = optHit.letter;
        continue;
      }

      // Check for trailing section heading appended to a question/option line
      const { cleanLine, nextSection } = splitTrailingSectionHeading(line);

      // Continuation of previous option or question stem
      if (cleanLine) {
        if (activeOption) {
          current.options[activeOption] = `${current.options[activeOption]} ${cleanLine}`.trim();
        } else {
          current.questionText = `${current.questionText} ${cleanLine}`.trim();
        }
      }

      if (nextSection) {
        finalizeCurrent();
        currentSection = nextSection;
      }
    }
  }

  finalizeCurrent();

  // Duplicate detection, section validation & numbering checks
  const seen = new Map<string, number>();
  const duplicateWarnings: string[] = [];
  const distinctSections = new Set(questions.map((q) => q.section).filter((s) => s !== 'General'));
  const hasHindiSection = distinctSections.has('Hindi');

  for (const q of questions) {
    const norm = q.questionText.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]/g, '').slice(0, 80);
    if (norm.length > 15) {
      if (seen.has(norm)) {
        const prevNum = seen.get(norm)!;
        duplicateWarnings.push(`Q.${q.questionNumber} may duplicate Q.${prevNum}`);
        if (!q.extraction.flags.includes('POSSIBLE_DUPLICATE')) {
          q.extraction.flags.push('POSSIBLE_DUPLICATE');
        }
        q.extraction.confidence = Math.min(q.extraction.confidence, 0.65);
        if (q.extraction.status === 'verified') q.extraction.status = 'needs_review';
      } else {
        seen.set(norm, q.questionNumber);
      }
    }

    // Section validation: flag General when test has named sections, or Hindi-script question in non-Hindi section
    if (q.section === 'General' && distinctSections.size > 0) {
      if (!q.extraction.flags.includes('SECTION_UNCERTAIN')) {
        q.extraction.flags.push('SECTION_UNCERTAIN');
      }
      q.extraction.confidence = Math.min(q.extraction.confidence, 0.75);
      if (q.extraction.status === 'verified') q.extraction.status = 'needs_review';
    } else if (
      hasHindiSection &&
      q.language === 'hi' &&
      q.section !== 'Hindi' &&
      ['General Intelligence & Reasoning', 'General Knowledge & General Awareness', 'Elementary Mathematics'].includes(
        q.section
      )
    ) {
      if (!q.extraction.flags.includes('SECTION_MISMATCH')) {
        q.extraction.flags.push('SECTION_MISMATCH');
      }
      q.extraction.confidence = Math.min(q.extraction.confidence, 0.72);
      if (q.extraction.status === 'verified') q.extraction.status = 'needs_review';
    }
  }

  let parsedOptionsCount = 0;
  let missingOptionsCount = 0;
  let missingAnswersCount = 0;
  let missingDiagramsCount = 0;
  let verifiedCount = 0;
  let needsReviewCount = 0;
  let flaggedCount = 0;
  const numberingWarnings: string[] = [];
  const seenNumbers = new Map<number, number>();

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const count = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => Boolean(q.options[k])).length;
    parsedOptionsCount += count;
    if (count < 4) missingOptionsCount++;
    if (!q.correctAnswer && (!q.acceptedAnswers || q.acceptedAnswers.length === 0) && !q.isBonus) {
      missingAnswersCount++;
    }
    if (q.extraction.flags.includes('IMAGE_DETECTED_ON_PAGE')) missingDiagramsCount++;

    if (seenNumbers.has(q.questionNumber)) {
      numberingWarnings.push(`Duplicate question number Q.${q.questionNumber}`);
      if (!q.extraction.flags.includes('DUPLICATE_QUESTION_NUMBER')) {
        q.extraction.flags.push('DUPLICATE_QUESTION_NUMBER');
      }
      q.extraction.confidence = Math.min(q.extraction.confidence, 0.45);
      q.extraction.status = 'flagged';
    } else {
      seenNumbers.set(q.questionNumber, i);
    }

    if (q.extraction.status === 'verified') verifiedCount++;
    else if (q.extraction.status === 'needs_review') needsReviewCount++;
    else flaggedCount++;
  }

  // Detect missing question numbers (e.g., 1..80)
  const missingQuestionNumbers: number[] = [];
  if (questions.length >= 3) {
    const maxQ = Math.max(...questions.map((q) => q.questionNumber));
    const upperBound = Math.min(maxQ, 300);
    for (let n = 1; n <= upperBound; n++) {
      if (!seenNumbers.has(n)) {
        missingQuestionNumbers.push(n);
      }
    }
    if (missingQuestionNumbers.length > 0 && missingQuestionNumbers.length <= 20) {
      numberingWarnings.push(
        `Missing question number(s): ${missingQuestionNumbers.map((n) => `Q.${n}`).join(', ')}`
      );
    } else if (missingQuestionNumbers.length > 20) {
      numberingWarnings.push(`${missingQuestionNumbers.length} question numbers are missing between 1 and ${upperBound}`);
    }
  }

  await loadingTask.destroy();

  return {
    questions,
    summary: {
      totalPages,
      extractedQuestions: questions.length,
      parsedOptionsCount,
      missingOptionsCount,
      missingAnswersCount,
      ocrRequiredCount,
      missingDiagramsCount,
      duplicateWarnings,
      numberingWarnings,
      missingQuestionNumbers,
      verifiedCount,
      needsReviewCount,
      flaggedCount,
      excludedCount: 0,
      verifiedByAdmin: questions.length > 0 && needsReviewCount === 0 && flaggedCount === 0,
      answerKeyVerified: false
    },
    extractedTextSnippet: fullSnippet.slice(0, 1500)
  };
}

export interface ParsedAnswerEntry {
  answer: AnswerOption;
  confidence: number;
  explanation?: string;
}

export async function parseAnswerKeyFromPdfOrText(input: Buffer | string): Promise<Map<number, AnswerOption>> {
  const detailed = await parseAnswerKeyDetailed(input);
  const simple = new Map<number, AnswerOption>();
  for (const [k, v] of detailed.entries()) {
    simple.set(k, v.answer);
  }
  return simple;
}

export async function parseAnswerKeyDetailed(
  input: Buffer | string
): Promise<Map<number, ParsedAnswerEntry>> {
  let text = '';
  if (typeof input === 'string') {
    text = input;
  } else {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(input),
      cMapUrl: CMAP_URL,
      cMapPacked: true,
      standardFontDataUrl: STANDARD_FONT_DATA_URL,
      useSystemFonts: true,
      disableFontFace: true
    });
    const doc = await loadingTask.promise;
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      text += '\n' + (tc.items as Array<{ str?: string }>).map((i) => i.str || '').join(' ');
    }
    await loadingTask.destroy();
  }

  const normalizedText = normalizeDevanagariDigits(text);
  const hiMap: Record<string, AnswerOption> = { अ: 'A', ब: 'B', स: 'C', द: 'D' };
  const map = new Map<number, ParsedAnswerEntry>();

  const regex =
    /(?:Q\.?\s*|Question\s*|प्रश्न\s*)?(\d{1,3})\s*[.):\-–]\s*\(?([A-Da-dअ-द])\)?(?:\s*(?:Exp(?:lanation)?|Sol(?:ution)?|व्याख्या)\s*[:\-–]\s*([^\n]+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(normalizedText)) !== null) {
    const num = Number(m[1]);
    const rawAns = m[2];
    const ans = (hiMap[rawAns] || rawAns.toUpperCase()) as AnswerOption;
    if (num >= 1 && num <= 500 && ['A', 'B', 'C', 'D'].includes(ans)) {
      map.set(num, {
        answer: ans,
        confidence: 0.95,
        explanation: m[3]?.trim() || undefined
      });
    }
  }
  return map;
}

export async function runHindiOcrOnImageBuffer(
  imageBuffer: Buffer,
  lang = 'hin+eng'
): Promise<{ text: string; confidence: number }> {
  const worker = await createWorker(lang);
  try {
    const result = await worker.recognize(imageBuffer);
    const text = normalizeDevanagariText((result.data.text || '').trim());
    const confidence = Math.max(0, Math.min(1, (result.data.confidence || 0) / 100));
    return { text, confidence };
  } finally {
    await worker.terminate();
  }
}
