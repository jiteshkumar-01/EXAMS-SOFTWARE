import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDevanagariFontPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts/NotoSansDevanagari.ttf'),
    path.resolve(process.cwd(), 'assets/fonts/NotoSansDevanagari.ttf'),
    path.resolve(process.cwd(), 'backend/assets/fonts/NotoSansDevanagari.ttf'),
    'C:\\Windows\\Fonts\\Nirmala.ttc'
  ];
  for (const p of candidates) {
    if (fsSync.existsSync(p)) return p;
  }
  return null;
}

interface TemplateQuestion {
  num: number;
  text: string;
  options: { A: string; B: string; C: string; D: string };
  isHindi?: boolean;
}

interface TemplateSection {
  heading: string;
  subtitle: string;
  questions: TemplateQuestion[];
}

const SSC_GD_TEMPLATE_SECTIONS: TemplateSection[] = [
  {
    heading: 'SECTION: GENERAL INTELLIGENCE & REASONING',
    subtitle: 'Part A | Q.1 - Q.2 | Reasoning & Analytical Ability',
    questions: [
      {
        num: 1,
        text: 'Select the option that is related to the third word in the same way as the second word is related to the first word: Doctor : Hospital :: Teacher : ?',
        options: { A: 'Court', B: 'School', C: 'Factory', D: 'Station' }
      },
      {
        num: 2,
        text: 'Find the missing number in the series: 4, 9, 16, 25, 36, ?',
        options: { A: '42', B: '47', C: '49', D: '52' }
      }
    ]
  },
  {
    heading: 'SECTION: GENERAL KNOWLEDGE & GENERAL AWARENESS',
    subtitle: 'Part B | Q.3 - Q.4 | History, Polity, Geography & Current Affairs',
    questions: [
      {
        num: 3,
        text: 'Which of the following leaders belonged to the Lal-Bal-Pal trio of the Indian National Movement?',
        options: {
          A: 'Lala Lajpat Rai, Bal Gangadhar Tilak, Bipin Chandra Pal',
          B: 'Motilal Nehru, Chittaranjan Das, Subhas Chandra Bose',
          C: 'Dadabhai Naoroji, Gopal Krishna Gokhale, Surendranath Banerjee',
          D: 'Bhagat Singh, Sukhdev Thapar, Rajguru'
        }
      },
      {
        num: 4,
        text: 'Who was the Chairman of the Drafting Committee of the Constitution of India?',
        options: {
          A: 'Dr. Rajendra Prasad',
          B: 'Dr. B. R. Ambedkar',
          C: 'Jawaharlal Nehru',
          D: 'Sardar Vallabhbhai Patel'
        }
      }
    ]
  },
  {
    heading: 'SECTION: ELEMENTARY MATHEMATICS',
    subtitle: 'Part C | Q.5 - Q.6 | Arithmetic, Percentage & Ratio',
    questions: [
      {
        num: 5,
        text: 'If the cost price of an article is Rs. 400 and it is sold at a profit of 25%, what is the selling price?',
        options: { A: 'Rs. 450', B: 'Rs. 480', C: 'Rs. 500', D: 'Rs. 525' }
      },
      {
        num: 6,
        text: 'A train 150 metres long crosses a pole in 15 seconds. What is the speed of the train in km/h?',
        options: { A: '30 km/h', B: '36 km/h', C: '40 km/h', D: '45 km/h' }
      }
    ]
  },
  {
    heading: 'SECTION: HINDI',
    subtitle: 'Part D | Q.7 - Q.8 | सामान्य हिन्दी व्याकरण एवं बोधगम्यता',
    questions: [
      {
        num: 7,
        isHindi: true,
        text: 'निम्नलिखित में से "सूर्य" शब्द का सही पर्यायवाची शब्द कौन-सा है?',
        options: { A: 'शशि', B: 'दिवाकर', C: 'राकेश', D: 'मयंक' }
      },
      {
        num: 8,
        isHindi: true,
        text: 'वह प्रतिदिन विद्यालय जाता है। इस वाक्य में "प्रतिदिन" किस प्रकार का क्रिया-विशेषण है?',
        options: {
          A: 'स्थानवाचक क्रिया-विशेषण',
          B: 'कालवाचक क्रिया-विशेषण',
          C: 'रीतिवाचक क्रिया-विशेषण',
          D: 'परिमाणवाचक क्रिया-विशेषण'
        }
      }
    ]
  }
];

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if ((current + ' ' + w).length <= maxChars) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export async function generateSscGdTemplatePdf(): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  pdfDoc.setTitle('SSC GD Mock Test Standard Template');
  pdfDoc.setSubject('SSC GD Four-Section Bilingual Question Paper Template');
  pdfDoc.setCreator('MockTest Pro Template Generator');

  const helv = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helvBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const fontPath = resolveDevanagariFontPath();
  let devFont = helv;
  if (fontPath) {
    const fontBytes = await fs.readFile(fontPath);
    devFont = await pdfDoc.embedFont(fontBytes, { subset: false });
  }

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 48;
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 52;

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - 52;
    }
  };

  // Document Header
  page.drawText('SSC GD CONSTABLE MOCK TEST - STANDARD TEMPLATE', {
    x: marginX,
    y,
    size: 14,
    font: helvBold,
    color: rgb(0.1, 0.1, 0.1)
  });
  y -= 18;
  page.drawText(
    'Instructions: Use this exact heading & Q./Option format for 100% accurate PDF extraction.',
    {
      x: marginX,
      y,
      size: 9.5,
      font: helv,
      color: rgb(0.35, 0.35, 0.35)
    }
  );
  y -= 24;

  for (const sec of SSC_GD_TEMPLATE_SECTIONS) {
    ensureSpace(64);
    page.drawRectangle({
      x: marginX - 4,
      y: y - 4,
      width: pageWidth - marginX * 2 + 8,
      height: 20,
      color: rgb(0.94, 0.95, 0.98)
    });
    page.drawText(sec.heading, {
      x: marginX,
      y: y + 1,
      size: 11,
      font: helvBold,
      color: rgb(0.12, 0.25, 0.55)
    });
    y -= 22;

    const subHasDevanagari = /[\u0900-\u097F]/.test(sec.subtitle);
    page.drawText(sec.subtitle, {
      x: marginX,
      y,
      size: 9,
      font: subHasDevanagari ? devFont : helv,
      color: rgb(0.4, 0.4, 0.4)
    });
    y -= 18;

    for (const q of sec.questions) {
      const qFont = q.isHindi || /[\u0900-\u097F]/.test(q.text) ? devFont : helv;
      const qLines = wrapLines(`Q.${q.num} ${q.text}`, 78);
      ensureSpace(qLines.length * 16 + 74);

      for (const line of qLines) {
        page.drawText(line, {
          x: marginX,
          y,
          size: 10.5,
          font: qFont,
          color: rgb(0.08, 0.08, 0.08)
        });
        y -= 16;
      }

      for (const optKey of ['A', 'B', 'C', 'D'] as const) {
        const optText = `(${optKey}) ${q.options[optKey]}`;
        const optFont = q.isHindi || /[\u0900-\u097F]/.test(optText) ? devFont : helv;
        const optLines = wrapLines(optText, 74);
        for (const ol of optLines) {
          page.drawText(ol, {
            x: marginX + 14,
            y,
            size: 10,
            font: optFont,
            color: rgb(0.2, 0.2, 0.2)
          });
          y -= 15;
        }
      }
      y -= 10;
    }
    y -= 8;
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
