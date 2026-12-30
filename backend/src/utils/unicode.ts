export function repairUtf8Mojibake(text: string): string {
  if (!text) return '';
  // Only attempt repair when classic UTF-8-as-Latin1 mojibake markers are present
  // (e.g. "à¤", "à¥", "Ã", "Â") and no valid Devanagari characters exist yet.
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasMojibakeMarker = /(?:à¤|à¥|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/.test(text);
  if (hasDevanagari || !hasMojibakeMarker) {
    return text;
  }

  try {
    const bytes = Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/[\u0900-\u097F]/.test(decoded) && !decoded.includes('\uFFFD')) {
      return decoded;
    }
  } catch {
    // Not valid UTF-8 byte sequence; keep original
  }
  return text;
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

export function normalizeDevanagariText(text?: string | null): string {
  if (!text) return '';
  let out = repairUtf8Mojibake(String(text));
  out = decodeCommonHtmlEntities(out);
  out = out
    .replace(/[\uFFFD\uFEFF\u00AD\u200B]/g, '')
    .normalize('NFC')
    // Remove accidental whitespace between Devanagari characters and combining marks/matras/virama
    .replace(
      /([\u0900-\u097F])[ \t]+([\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]+)/g,
      '$1$2'
    )
    // Remove accidental space after virama (halant) before a Devanagari consonant
    .replace(/\u094D[ \t]+([\u0915-\u0939\u0958-\u095F])/g, '\u094D$1')
    // Fix visually reordered chhoti-i matra (ि) at start of word
    .replace(/(^|\s)\u093F\s*([\u0915-\u0939\u0958-\u095F])/g, '$1$2\u093F')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return out;
}

export function detectCorruptedDevanagari(text: string): { corrupted: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const normalized = text.normalize('NFC');

  if (/\uFFFD/.test(normalized) || /[\uE000-\uF8FF]/.test(normalized)) {
    reasons.push('BROKEN_UNICODE_GLYPHS');
  }

  // Isolated Devanagari combining matra or virama after whitespace or at start
  if (/(?:^|\s)[\u093E-\u094F\u0901-\u0903]/.test(normalized)) {
    reasons.push('MISPLACED_DEVANAGARI_MATRA');
  }

  // Legacy non-Unicode Hindi font (KrutiDev / Chanakya) heuristic
  const devanagariCount = (normalized.match(/[\u0900-\u097F]/g) || []).length;
  const legacyArtifacts = (normalized.match(/[~^`{}\[\]|\\]/g) || []).length;
  if (devanagariCount === 0 && legacyArtifacts >= 4) {
    reasons.push('LEGACY_FONT_ENCODING');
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
