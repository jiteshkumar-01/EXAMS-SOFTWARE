import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ensureDefaultCategories, ensureInitialAdmin } from '../src/utils/auth.js';
import { AdminAuditLog } from '../src/models/AdminAuditLog.js';
import { Question } from '../src/models/Question.js';
import { Session } from '../src/models/Session.js';
import { StudentTestLock } from '../src/models/StudentTestLock.js';
import { Test } from '../src/models/Test.js';
import { TestAttempt } from '../src/models/TestAttempt.js';
import { User } from '../src/models/User.js';
import { ViolationLog } from '../src/models/ViolationLog.js';
import { extractQuestionsFromPdfBuffer } from '../src/services/pdfExtractionService.js';
import { ensurePdfStorageDir } from '../src/services/pdfService.js';
import { validateQuestionUnicode } from '../src/utils/unicode.js';

const TEST_DB_URI =
  process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/mock_exam_ssc_gd_80q_test';

async function build12Page80QuestionSscGdPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('SSC GD Mock Test 1');

  const engFont = await doc.embedFont(StandardFonts.Helvetica);
  const fontPath = path.resolve(process.cwd(), 'assets/fonts/NotoSansDevanagari.ttf');
  const devFontBytes = await fs.readFile(fontPath);
  const hiFont = await doc.embedFont(devFontBytes, { subset: false });

  const sectionHeaders: Record<number, string> = {
    1: 'SECTION: GENERAL INTELLIGENCE & REASONING',
    21: 'SECTION: GENERAL KNOWLEDGE & GENERAL AWARENESS',
    41: 'SECTION: ELEMENTARY MATHEMATICS',
    61: 'SECTION: HINDI'
  };

  // 12 pages: ~7 questions on pages 1-8, 5 Hindi questions per page on pages 9-12
  const pageRanges: Array<[number, number]> = [
    [1, 7],
    [8, 14],
    [15, 20],
    [21, 27],
    [28, 34],
    [35, 40],
    [41, 50],
    [51, 60],
    [61, 65],
    [66, 70],
    [71, 75],
    [76, 80]
  ];

  for (let pIdx = 0; pIdx < pageRanges.length; pIdx++) {
    const [startQ, endQ] = pageRanges[pIdx];
    const page = doc.addPage([595, 842]);
    let y = 800;

    // Header
    page.drawText(`SSC GD Mock Test 1 | Page ${pIdx + 1} of 12`, {
      x: 42,
      y: 822,
      size: 8,
      font: engFont
    });

    for (let qNum = startQ; qNum <= endQ; qNum++) {
      if (sectionHeaders[qNum]) {
        page.drawText(sectionHeaders[qNum], { x: 42, y, size: 11, font: engFont });
        y -= 18;
      }

      if (qNum <= 60) {
        page.drawText(`Q.${qNum} Sample English question number ${qNum} for SSC GD exam?`, {
          x: 42,
          y,
          size: 10,
          font: engFont
        });
        y -= 14;
        page.drawText(
          `(A) Alpha ${qNum}   (B) Beta ${qNum}   (C) Gamma ${qNum}   (D) Delta ${qNum}`,
          { x: 50, y, size: 9.5, font: engFont }
        );
        y -= 24;
      } else {
        page.drawText(`${qNum}.`, { x: 42, y, size: 10.5, font: engFont });
        page.drawText(`निम्नलिखित में से "सूर्य" शब्द का सही पर्यायवाची चुनें (${qNum})?`, {
          x: 64,
          y,
          size: 10.5,
          font: hiFont
        });
        y -= 16;
        page.drawText(`(A) दिनकर ${qNum}   (B) निशाकर ${qNum}`, {
          x: 50,
          y,
          size: 10,
          font: hiFont
        });
        y -= 15;
        page.drawText(`(C) शशि ${qNum}   (D) मयंक ${qNum}`, {
          x: 50,
          y,
          size: 10,
          font: hiFont
        });
        y -= 24;
      }
    }
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

describe('SSC GD 80-Question 12-Page Extraction, Hindi Unicode Save & Crop Mapping', () => {
  const app = createApp();
  let adminToken = '';
  let studentToken = '';
  let testId = '';

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI);
    await Promise.all([
      User.deleteMany({}),
      Test.deleteMany({}),
      Question.deleteMany({}),
      TestAttempt.deleteMany({}),
      StudentTestLock.deleteMany({}),
      ViolationLog.deleteMany({}),
      AdminAuditLog.deleteMany({}),
      Session.deleteMany({})
    ]);
    await ensurePdfStorageDir();
    await ensureInitialAdmin();
    await ensureDefaultCategories();

    const adminRes = await request(app).post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword
    });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.data.token;

    const stuRes = await request(app).post('/api/auth/register').send({
      name: 'Rohit Verma',
      email: 'rohit80q@sscgd.local',
      password: 'Password123!'
    });
    expect(stuRes.status).toBe(201);
    studentToken = stuRes.body.data.token;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  it('1. Extracts all 80 questions (Q1-Q80) and 320 options from 12-page PDF with confidence-based verification', async () => {
    const pdfBuf = await build12Page80QuestionSscGdPdf();
    const upRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC GD 80Q Full Mock')
      .field('subject', 'SSC GD')
      .field('durationMinutes', '60')
      .field('maxAttempts', '3')
      .attach('pdf', pdfBuf, 'SSC_GD_Mock_Test_1_Jan_2027.pdf');

    expect(upRes.status).toBe(201);
    testId = upRes.body.data._id;

    const qRes = await request(app)
      .get(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(qRes.status).toBe(200);
    const { test, questions } = qRes.body.data;

    expect(test.extractionSummary.totalPages).toBe(12);
    expect(questions.length).toBe(80);
    expect(test.extractionSummary.parsedOptionsCount).toBe(320);
    expect(test.extractionSummary.missingOptionsCount).toBe(0);
    expect(test.extractionSummary.missingQuestionNumbers).toEqual([]);
    // Answer key is NOT auto-verified just because extraction succeeded
    expect(test.extractionSummary.answerKeyVerified).toBe(false);
    expect(test.extractionSummary.missingAnswersCount).toBe(80);

    // High-confidence questions should be verified without flooding the review queue
    const needsReview = questions.filter((q: { extraction: { status: string } }) => q.extraction.status !== 'verified');
    expect(needsReview.length).toBe(0);

    // Check Q61-Q80 Hindi questions on pages 9-12 and their individual sourceCrops
    const hindiQs = questions.filter((q: { questionNumber: number }) => q.questionNumber >= 61);
    expect(hindiQs.length).toBe(20);
    for (const hq of hindiQs) {
      expect(hq.section).toBe('Hindi');
      expect(hq.language).toBe('hi');
      expect(hq.extraction.sourcePage).toBeGreaterThanOrEqual(9);
      expect(hq.extraction.sourcePage).toBeLessThanOrEqual(12);
      expect(hq.extraction.sourceCrop).toBeDefined();
      expect(hq.extraction.sourceCrop.page).toBe(hq.extraction.sourcePage);
      expect(hq.extraction.sourceCrop.width).toBeGreaterThan(0.1);
      expect(hq.extraction.sourceCrop.height).toBeGreaterThan(0.03);
      expect(hq.extraction.sourceCrop.height).toBeLessThan(0.4);
    }
  });

  it('2. Allows saving and editing Hindi UTF-8 questions and math/punctuation without legacy-font false positives', async () => {
    expect(validateQuestionUnicode('निम्नलिखित में से सही उत्तर चुनें। [A] {1, 2, 3} | x^2').valid).toBe(true);
    expect(validateQuestionUnicode("Don't forget; won't fail; can't break").valid).toBe(true);

    const qRes = await request(app)
      .get(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);
    const q61 = qRes.body.data.questions.find((q: { questionNumber: number }) => q.questionNumber === 61);
    expect(q61).toBeDefined();

    const updatedHindiText = 'निम्नलिखित में से "सूर्य" शब्द का पर्यायवाची शब्द कौन-सा है? [सही विकल्प चुनें]';
    const saveRes = await request(app)
      .put(`/api/admin/tests/${testId}/questions/${q61._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionText: updatedHindiText,
        options: {
          A: 'दिनकर',
          B: 'निशाकर',
          C: 'शशि',
          D: 'मयंक'
        },
        explanation: 'सूर्य का पर्यायवाची दिनकर है।',
        language: 'hi',
        status: 'verified'
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data.question.questionText).toBe(updatedHindiText);
    expect(saveRes.body.data.question.options.A).toBe('दिनकर');

    // Re-fetch to confirm persistence
    const refetch = await request(app)
      .get(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);
    const q61After = refetch.body.data.questions.find((q: { questionNumber: number }) => q.questionNumber === 61);
    expect(q61After.questionText).toBe(updatedHindiText);
  });

  it('3. Detects missing question numbers and duplicate questions independently', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    const lines = [
      'Q.1 First question stem here?',
      '(A) One (B) Two (C) Three (D) Four',
      'Q.3 Third question stem (Q.2 is missing)?',
      '(A) Alpha (B) Beta (C) Gamma (D) Delta',
      'Q.3 Duplicate number question stem?',
      '(A) W (B) X (C) Y (D) Z'
    ];
    let y = 780;
    for (const l of lines) {
      page.drawText(l, { x: 48, y, size: 11, font });
      y -= 20;
    }
    const buf = Buffer.from(await doc.save());
    const report = await extractQuestionsFromPdfBuffer(buf);

    expect(report.summary.missingQuestionNumbers).toContain(2);
    expect(report.summary.numberingWarnings.some((w) => w.includes('Q.2'))).toBe(true);
    expect(report.summary.numberingWarnings.some((w) => w.includes('Duplicate question number Q.3'))).toBe(true);
  });

  it('4. Publishes 80Q test and serves Hindi text + individual sourceCrop to student attempt', async () => {
    // Apply answer key for all 80 questions
    const answers: Record<number, string> = {};
    for (let i = 1; i <= 80; i++) answers[i] = 'A';
    const akRes = await request(app)
      .post(`/api/admin/tests/${testId}/answer-key`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ answers });
    expect(akRes.status).toBe(200);
    expect(akRes.body.data.updatedCount).toBe(80);

    const pubRes = await request(app)
      .post(`/api/admin/tests/${testId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published' });
    expect(pubRes.status).toBe(200);

    const startRes = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect([200, 201]).toContain(startRes.status);
    const attemptId = startRes.body.data.attempt._id;

    const getAttemptRes = await request(app)
      .get(`/api/student/attempts/${attemptId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(getAttemptRes.status).toBe(200);
    const stuQ61 = getAttemptRes.body.data.questions.find((q: { questionNumber: number }) => q.questionNumber === 61);
    expect(stuQ61).toBeDefined();
    expect(stuQ61.options.A).toBe('दिनकर');
    expect(stuQ61.sourceCrop).toBeDefined();
    expect(stuQ61.sourceCrop.page).toBe(9);
  });

  it('5. Refreshes expired access session via /api/auth/refresh and submits safely with unsaved responses & idempotency', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'rohit80q@sscgd.local',
      password: 'Password123!'
    });
    expect(loginRes.status).toBe(200);
    const refreshToken = loginRes.body.data.refreshToken;
    expect(refreshToken).toBeTruthy();

    // Refresh session using refreshToken
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken });
    expect(refreshRes.status).toBe(200);
    const freshToken = refreshRes.body.data.token;
    expect(freshToken).toBeTruthy();

    // Start a new attempt with refreshed token
    const startRes = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${freshToken}`);
    expect([200, 201]).toContain(startRes.status);
    const attemptId = startRes.body.data.attempt._id;

    const getAttemptRes = await request(app)
      .get(`/api/student/attempts/${attemptId}`)
      .set('Authorization', `Bearer ${freshToken}`);
    const q1 = getAttemptRes.body.data.questions[0];

    // Submit with unsaved response in payload
    const submitRes = await request(app)
      .post(`/api/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        responses: [{ questionId: q1._id, selectedOption: 'A', markedForReview: false, visited: true }]
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe('completed');
    expect(submitRes.body.data.result.correct).toBe(1);

    // Duplicate submission is idempotent and does not error or duplicate
    const dupSubmitRes = await request(app)
      .post(`/api/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${freshToken}`)
      .send({});
    expect(dupSubmitRes.status).toBe(200);
    expect(dupSubmitRes.body.data.status).toBe('completed');
  });
});
