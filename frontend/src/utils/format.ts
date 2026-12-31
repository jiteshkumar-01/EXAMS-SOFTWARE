export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatDateTime(iso?: string | Date): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatDate(iso?: string | Date): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

const DEV_CONSONANT = '[\u0915-\u0939\u0958-\u095F]\u093C?';
const DEV_CLUSTER = `${DEV_CONSONANT}(?:\u094D${DEV_CONSONANT})*`;
const REORDERED_I_PREFIX =
  '(^|[\\s(\\[\\]"\'“‘’—–\\-.,;:!?।॥\u0904-\u0914\u093E-\u094C\u094F\u0962-\u0963\u0901-\u0903])';
const REORDERED_I_REGEX = new RegExp(`${REORDERED_I_PREFIX}\u093F[ \\t]*(${DEV_CLUSTER})`, 'g');

export function normalizeDevanagariText(text?: string | null): string {
  if (!text) return '';
  let out = String(text);

  // Repair UTF-8-as-Latin1 mojibake if detected
  if (/(?:à¤|à¥|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])/.test(out)) {
    if (!/[\u0900-\u097F]/.test(out)) {
      try {
        const bytes = Uint8Array.from(out, (ch) => ch.charCodeAt(0) & 0xff);
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (/[\u0900-\u097F]/.test(decoded) && !decoded.includes('\uFFFD')) {
          out = decoded;
        }
      } catch {
        // Keep original if not valid UTF-8 sequence
      }
    } else {
      out = out.replace(/(?:(?:à¤.|à¥.|Ã[\u0080-\u00BF]|Â[\u0080-\u00BF])+)/g, (seg) => {
        try {
          const bytes = Uint8Array.from(seg, (ch) => ch.charCodeAt(0) & 0xff);
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          if (!decoded.includes('\uFFFD')) return decoded;
        } catch {
          // Keep original
        }
        return seg;
      });
    }
  }

  // Decode accidental HTML entities without stripping math symbols
  if (out.includes('&')) {
    out = out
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

  return out
    .replace(/[\uFFFD\uFEFF\u00AD\u200B]/g, '')
    .normalize('NFC')
    .replace(/([\u0900-\u097F])[ \t]+([\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]+)/g, '$1$2')
    .replace(/\u094D[ \t]+([\u0915-\u0939\u0958-\u095F])/g, '\u094D$1')
    .replace(REORDERED_I_REGEX, '$1$2\u093F');
}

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
  if (/(?:^|\s)[\u093E-\u094F\u0901-\u0903\u0951-\u0957\u0962-\u0963]/.test(normalized)) {
    reasons.push('MISPLACED_DEVANAGARI_MATRA');
  }
  if (/\u094D\u094D|\u094D[\u093E-\u094C]|[\u093E-\u094C][\u093E-\u094C]/.test(normalized)) {
    reasons.push('BROKEN_DEVANAGARI_MATRA_SEQUENCE');
  }
  return { corrupted: reasons.length > 0, reasons };
}
