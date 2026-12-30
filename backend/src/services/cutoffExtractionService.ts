import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { normalizeDevanagariText } from '../utils/unicode.js';

export interface ExtractedCutoffRow {
  category: string;
  values: Record<string, string>;
}

export interface ExtractedCutoffTable {
  tableTitle: string;
  years: string[];
  rows: ExtractedCutoffRow[];
}

export interface CutoffExtractionResult {
  tables: ExtractedCutoffTable[];
  yearRange: string;
  extractionStatus: 'verified' | 'needs_review';
  isScannedOrSparse: boolean;
  rawTextSnippet: string;
}

interface PdfCell {
  str: string;
  x: number;
  y: number;
  width: number;
  centerX: number;
}

interface PdfRow {
  y: number;
  cells: PdfCell[];
  fullText: string;
}

const YEAR_REGEX = /\b(201[5-9]|202[0-9]|203[0-5])\b/g;
const VALUE_TOKEN_REGEX = /^(?:\d+(?:\.\d+)?|N\/A|NA|-|--|—|\*)$/i;

function groupCellsIntoRows(cells: PdfCell[]): PdfRow[] {
  const buckets: Array<{ y: number; cells: PdfCell[] }> = [];
  for (const c of cells) {
    const bucket = buckets.find((b) => Math.abs(b.y - c.y) <= 4);
    if (bucket) {
      bucket.cells.push(c);
    } else {
      buckets.push({ y: c.y, cells: [c] });
    }
  }
  buckets.sort((a, b) => b.y - a.y);

  return buckets.map((b) => {
    b.cells.sort((a, c) => a.x - c.x);
    const fullText = normalizeDevanagariText(b.cells.map((c) => c.str).join(' '));
    return { y: b.y, cells: b.cells, fullText };
  });
}

function detectSectionTitle(line: string): string | null {
  const clean = line.trim();
  if (!clean || clean.length > 90) return null;
  if (
    /^(?:male|female|all\s*india|state[\s-]*wise|force[\s-]*wise|pet[\s/]*pst|written|final\s*cutoff|general\s*area|border\s*area|naxal\s*area)/i.test(
      clean
    )
  ) {
    return clean;
  }
  return null;
}

function extractYearColumns(row: PdfRow): Array<{ year: string; centerX: number }> {
  const cols: Array<{ year: string; centerX: number }> = [];
  for (const cell of row.cells) {
    const matches = Array.from(cell.str.matchAll(YEAR_REGEX));
    if (matches.length === 1) {
      cols.push({ year: matches[0][1], centerX: cell.centerX });
    } else if (matches.length > 1) {
      // Multiple years inside one text item (e.g. "2022   2023   2024")
      const step = cell.width / matches.length;
      matches.forEach((m, idx) => {
        cols.push({
          year: m[1],
          centerX: cell.x + step * (idx + 0.5)
        });
      });
    }
  }
  // Deduplicate keeping order
  const seen = new Set<string>();
  return cols.filter((c) => {
    if (seen.has(c.year)) return false;
    seen.add(c.year);
    return true;
  });
}

function isLikelyHeaderOrNoise(text: string): boolean {
  const lower = text.toLowerCase();
  if (/^(?:page\s*\d+|source:|note:|www\.|http)/i.test(lower)) return true;
  if (/^(?:category|cat\.?|reservation)\s+/i.test(lower) && YEAR_REGEX.test(lower)) return true;
  return false;
}

export async function extractCutoffTablesFromPdfBuffer(
  buffer: Buffer
): Promise<CutoffExtractionResult> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;

  const tables: ExtractedCutoffTable[] = [];
  let totalTextChars = 0;
  let rawTextSnippet = '';

  let activeYears: Array<{ year: string; centerX: number }> = [];
  let activeTableTitle = 'All India Final Cutoff';
  let activeRows: ExtractedCutoffRow[] = [];

  const flushTable = () => {
    if (activeYears.length >= 1 && activeRows.length > 0) {
      tables.push({
        tableTitle: activeTableTitle,
        years: activeYears.map((y) => y.year),
        rows: activeRows
      });
    }
    activeRows = [];
  };

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();

    const cells: PdfCell[] = (
      textContent.items as Array<{ str?: string; transform?: number[]; width?: number }>
    )
      .filter((it) => (it.str || '').trim().length > 0)
      .map((it) => {
        const str = (it.str || '').trim().normalize('NFC');
        const x = it.transform ? it.transform[4] : 0;
        const y = it.transform ? Math.round(it.transform[5]) : 0;
        const width = it.width ?? str.length * 5;
        return {
          str,
          x,
          y,
          width,
          centerX: x + width / 2
        };
      });

    const rows = groupCellsIntoRows(cells);
    for (const row of rows) {
      totalTextChars += row.fullText.replace(/\s+/g, '').length;
      if (rawTextSnippet.length < 1500) {
        rawTextSnippet += (rawTextSnippet ? '\n' : '') + row.fullText;
      }

      // Check if this row is a year header row (at least 2 distinct years)
      const yearCols = extractYearColumns(row);
      if (yearCols.length >= 2) {
        flushTable();
        activeYears = yearCols;
        continue;
      }

      // Check if this row is a section sub-heading (e.g. "Male", "Female")
      const secTitle = detectSectionTitle(row.fullText);
      if (secTitle && !VALUE_TOKEN_REGEX.test(row.cells[row.cells.length - 1]?.str || '')) {
        if (activeRows.length > 0) {
          flushTable();
        }
        activeTableTitle = secTitle;
        continue;
      }

      if (activeYears.length === 0 || isLikelyHeaderOrNoise(row.fullText)) {
        continue;
      }

      // Split row into category label (left of first year column) & value tokens
      const firstYearLeftBoundary = activeYears[0].centerX - 35;
      const labelCells: PdfCell[] = [];
      const valueCells: PdfCell[] = [];

      for (const cell of row.cells) {
        // Check if single text item contains both category and space-separated values
        const tokens = cell.str.split(/\s+/).filter(Boolean);
        if (
          tokens.length >= 2 &&
          row.cells.length === 1 &&
          VALUE_TOKEN_REGEX.test(tokens[tokens.length - 1])
        ) {
          // Single-string row fallback: e.g. "UR 142.50 144.20 146.00"
          const firstValIdx = tokens.findIndex((t) => VALUE_TOKEN_REGEX.test(t));
          if (firstValIdx > 0) {
            const cat = tokens.slice(0, firstValIdx).join(' ');
            const vals = tokens.slice(firstValIdx);
            const mapped: Record<string, string> = {};
            activeYears.forEach((yc, idx) => {
              const raw = vals[idx];
              mapped[yc.year] = raw && raw !== '-' && raw !== '--' && raw !== '—' ? raw : 'N/A';
            });
            activeRows.push({ category: cat, values: mapped });
          }
          continue;
        }

        if (cell.centerX < firstYearLeftBoundary && !VALUE_TOKEN_REGEX.test(cell.str)) {
          labelCells.push(cell);
        } else {
          valueCells.push(cell);
        }
      }

      if (labelCells.length > 0 && valueCells.length > 0) {
        const category = normalizeDevanagariText(labelCells.map((c) => c.str).join(' '));
        if (!category || category.length > 80) continue;

        const values: Record<string, string> = {};
        for (const yc of activeYears) {
          values[yc.year] = 'N/A';
        }

        for (const vc of valueCells) {
          // If a single cell has multiple space-separated values, distribute left-to-right
          const subTokens = vc.str.split(/\s+/).filter(Boolean);
          if (subTokens.length > 1 && subTokens.every((t) => VALUE_TOKEN_REGEX.test(t))) {
            const startIdx = activeYears.reduce((bestIdx, yc, idx) => {
              return Math.abs(yc.centerX - vc.x) < Math.abs(activeYears[bestIdx].centerX - vc.x)
                ? idx
                : bestIdx;
            }, 0);
            subTokens.forEach((tok, offset) => {
              const target = activeYears[startIdx + offset];
              if (target) {
                values[target.year] =
                  tok === '-' || tok === '--' || tok === '—' ? 'N/A' : tok;
              }
            });
            continue;
          }

          // Map single value cell to nearest year column
          let nearestYear = activeYears[0].year;
          let minDist = Infinity;
          for (const yc of activeYears) {
            const dist = Math.abs(yc.centerX - vc.centerX);
            if (dist < minDist) {
              minDist = dist;
              nearestYear = yc.year;
            }
          }
          const cleanVal = vc.str.trim();
          if (VALUE_TOKEN_REGEX.test(cleanVal)) {
            values[nearestYear] =
              cleanVal === '-' || cleanVal === '--' || cleanVal === '—' ? 'N/A' : cleanVal;
          }
        }

        activeRows.push({ category, values });
      }
    }
  }

  flushTable();

  const allYears = Array.from(
    new Set(tables.flatMap((t) => t.years))
  ).sort((a, b) => Number(a) - Number(b));

  const yearRange =
    allYears.length >= 2
      ? `${allYears[0]} - ${allYears[allYears.length - 1]}`
      : allYears.length === 1
      ? allYears[0]
      : '';

  const isScannedOrSparse = totalTextChars < 30;
  const extractionStatus =
    tables.length > 0 && !isScannedOrSparse ? 'needs_review' : 'needs_review';

  return {
    tables,
    yearRange,
    extractionStatus,
    isScannedOrSparse,
    rawTextSnippet: rawTextSnippet.slice(0, 1500)
  };
}
