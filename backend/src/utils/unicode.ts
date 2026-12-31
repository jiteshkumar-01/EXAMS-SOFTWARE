export function repairUtf8Mojibake(text: string): string {
  if (!text) return '';
  const hasMojibakeMarker = /(?:à¤|à¥|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/.test(text);
  if (!hasMojibakeMarker) {
    return text;
  }

  // First try full-string decode if no valid Devanagari exists yet
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  if (!hasDevanagari) {
    try {
      const bytes = Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/[\u0900-\u097F]/.test(decoded) && !decoded.includes('\uFFFD')) {
        return decoded;
      }
    } catch {
      // Fall through to segment repair
    }
  }

  // Segment-level repair for mixed strings
  return text.replace(/(?:(?:à¤.|à¥.|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])+)/g, (seg) => {
    try {
      const bytes = Uint8Array.from(seg, (ch) => ch.charCodeAt(0) & 0xff);
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!decoded.includes('\uFFFD')) {
        return decoded;
      }
    } catch {
      // Keep original segment
    }
    return seg;
  });
}

export function decodeCommonHtmlEntities(text: string): string {
  if (!text || !text.includes('&')) return text;
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

const DEV_CONSONANT = '[\u0915-\u0939\u0958-\u095F]\u093C?';
const DEV_CLUSTER = `${DEV_CONSONANT}(?:\u094D${DEV_CONSONANT})*`;
const REORDERED_I_PREFIX =
  '(^|[\\s(\\[\\]"\'“‘’—–\\-.,;:!?।॥\u0904-\u0914\u093E-\u094C\u094F\u0962-\u0963\u0901-\u0903])';
const REORDERED_I_REGEX = new RegExp(`${REORDERED_I_PREFIX}\u093F[ \\t]*(${DEV_CLUSTER})`, 'g');

export function normalizeDevanagariText(text?: string | null): string {
  if (!text) return '';
  let out = repairUtf8Mojibake(String(text));
  out = decodeCommonHtmlEntities(out);
  out = out
    .replace(/[\uFFFD\uFEFF\u00AD\u200B]/g, '')
    .normalize('NFC')
    // Remove accidental whitespace between Devanagari characters and combining marks/matras/virama/nukta
    .replace(
      /([\u0900-\u097F])[ \t]+([\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]+)/g,
      '$1$2'
    )
    // Remove accidental space after virama (halant) before a Devanagari consonant
    .replace(/\u094D[ \t]+([\u0915-\u0939\u0958-\u095F])/g, '\u094D$1')
    // Fix visually reordered chhoti-i matra (ि) before a consonant or conjunct cluster
    .replace(REORDERED_I_REGEX, '$1$2\u093F')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return out;
}

const KRUTIDEV_WORDS_REGEX =
  /\b(?:iz'u|fuEu|Hkkjr|vkSj|gSa|fdlh|dks|ugha|vkfn|dkj\.k|mÙkj|izdkj|fuEufyf\[kr|lgh|xYr|okD;|'kCn|dk;Z|le;|fo"k;|i;kZ;okph|foykse|eqgkojk)\b/;

export function detectCorruptedDevanagari(text: string): { corrupted: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!text) return { corrupted: false, reasons };

  const normalized = text.normalize('NFC');

  if (/\uFFFD/.test(normalized) || /[\uE000-\uF8FF]/.test(normalized)) {
    reasons.push('BROKEN_UNICODE_GLYPHS');
  }

  if (/(?:à¤|à¥|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/.test(normalized)) {
    reasons.push('UTF8_MOJIBAKE');
  }

  // Isolated Devanagari combining matra, virama, or anusvara/visarga after whitespace or at start
  if (/(?:^|\s)[\u093E-\u094F\u0901-\u0903\u0951-\u0957\u0962-\u0963]/.test(normalized)) {
    reasons.push('MISPLACED_DEVANAGARI_MATRA');
  }

  // Invalid Devanagari combining sequences (double virama, virama + vowel matra, or consecutive vowel matras)
  if (/\u094D\u094D|\u094D[\u093E-\u094C]|[\u093E-\u094C][\u093E-\u094C]/.test(normalized)) {
    reasons.push('BROKEN_DEVANAGARI_MATRA_SEQUENCE');
  }

  // Legacy non-Unicode Hindi font (KrutiDev / Chanakya) heuristics
  const devanagariCount = (normalized.match(/[\u0900-\u097F]/g) || []).length;
  const legacyArtifacts = (normalized.match(/[~^`{}\[\]|\\]/g) || []).length;
  if (devanagariCount === 0 && legacyArtifacts >= 4) {
    reasons.push('LEGACY_FONT_ENCODING');
  } else if (devanagariCount === 0 && KRUTIDEV_WORDS_REGEX.test(normalized)) {
    reasons.push('LEGACY_FONT_ENCODING');
  } else if (devanagariCount === 0) {
    // Detect multiple KrutiDev-like tokens containing ';' or mixed internal punctuation inside words
    const krutiTokens = normalized.match(/[a-zA-Z]{1,6}[;'][a-zA-Z]{1,6}/g) || [];
    if (krutiTokens.length >= 3) {
      reasons.push('LEGACY_FONT_ENCODING');
    }
  }

  return { corrupted: reasons.length > 0, reasons };
}

export function validateQuestionUnicode(text: string): { valid: boolean; reason?: string } {
  if (!text) return { valid: true };
  if (/[\uE000-\uF8FF]/.test(text)) {
    return {
      valid: false,
      reason:
        'Text contains private-use legacy font glyphs (e.g. KrutiDev/Chanakya). Please paste valid UTF-8 Unicode Hindi text.'
    };
  }
  const { corrupted, reasons } = detectCorruptedDevanagari(text);
  if (corrupted && reasons.includes('LEGACY_FONT_ENCODING')) {
    return {
      valid: false,
      reason:
        'Text appears to use legacy non-Unicode Hindi font encoding. Please convert to standard UTF-8 Devanagari Unicode.'
    };
  }
  return { valid: true };
}
