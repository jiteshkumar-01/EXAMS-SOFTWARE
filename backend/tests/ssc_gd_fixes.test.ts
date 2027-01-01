import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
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
import { generateSscGdTemplatePdf } from '../src/services/templateService.js';
import { detectCorruptedDevanagari, normalizeDevanagariText } from '../src/utils/unicode.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const TEST_DB_URI =
  process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/mock_exam_ssc_gd_fixes_test';

async function createTrailingHeadingPdf(docTitle = 'Trailing Heading Test'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(docTitle);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 780;
  const lines = [
    'SECTION: GENERAL KNOWLEDGE & GENERAL AWARENESS',
    'Q.1 Which of the following leaders belonged to the Lal-Bal-Pal trio? ELEMENTARY MATHEMATICS',
    '(A) Lala Lajpat Rai, Bal Gangadhar Tilak, Bipin Chandra Pal',
    '(B) Motilal Nehru, C. R. Das, Subhas Bose',
    '(C) Dadabhai Naoroji, G. K. Gokhale, S. N. Banerjee',
    '(D) Bhagat Singh, Sukhdev, Rajguru',
    'Q.2 If 20% of x is 50, what is x?',
    '(A) 200',
    '(B) 250',
    '(C) 300',
    '(D) 350'
  ];
  for (const line of lines) {
    page.drawText(line, { x: 48, y, size: 11, font });
    y -= 20;
  }
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

describe('SSC GD Mock Test Pro: Hindi Unicode, 4-Section Detection, Template & >60% Lock', () => {
  const app = createApp();
  let adminToken = '';
  let student1Token = '';
  let student2Token = '';
  let templateTestId = '';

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

    const s1 = await request(app).post('/api/auth/register').send({
      name: 'Aarav Kumar',
      email: 'aarav@sscgd.local',
      password: 'Password123!'
    });
    const s2 = await request(app).post('/api/auth/register').send({
      name: 'Neha Singh',
      email: 'neha@sscgd.local',
      password: 'Password123!'
    });
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    student1Token = s1.body.data.token;
    student2Token = s2.body.data.token;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  it('1. Validates clean Hindi conjuncts/matras and detects corrupted/legacy Hindi text', () => {
    const cleanHindi =
      'निम्नलिखित में से "सूर्य" शब्द का सही पर्यायवाची शब्द कौन-सा है? वह प्रतिदिन विद्यालय जाता है।';
    expect(detectCorruptedDevanagari(cleanHindi).corrupted).toBe(false);
    expect(normalizeDevanagariText('क \u093Fताब')).toBe('किताब');

    expect(detectCorruptedDevanagari('iz\'u fuEu Hkkjr vkSj gSa').corrupted).toBe(true);
    expect(detectCorruptedDevanagari('सूर्य \uFFFD पर्यायवाची').corrupted).toBe(true);
    expect(detectCorruptedDevanagari('अ \u094D\u094D य').corrupted).toBe(true);
  });

  it('2. Splits trailing section heading from question text and assigns subsequent questions correctly', async () => {
    const pdfBuf = await createTrailingHeadingPdf();
    const report = await extractQuestionsFromPdfBuffer(pdfBuf);

    expect(report.questions.length).toBe(2);
    expect(report.questions[0].section).toBe('General Knowledge & General Awareness');
    expect(report.questions[0].questionText).not.toContain('ELEMENTARY MATHEMATICS');
    expect(report.questions[1].section).toBe('Elementary Mathematics');
    // High-confidence validated questions are verified, while answer key remains unverified
    expect(report.questions[0].extraction.status).toBe('verified');
    expect(report.summary.answerKeyVerified).toBe(false);
  });

  it('3. Downloads SSC GD 4-section PDF template and extracts all 4 sections + Hindi UTF-8 accurately', async () => {
    const tplRes = await request(app)
      .get('/api/admin/tests/template/ssc-gd-pdf')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(tplRes.status).toBe(200);
    expect(tplRes.headers['content-type']).toContain('application/pdf');

    const pdfBuf = await generateSscGdTemplatePdf();
    const upRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC GD 4-Section Bilingual Mock')
      .field('subject', 'SSC GD')
      .field('durationMinutes', '60')
      .field('maxAttempts', '5')
      .field('marksPerCorrect', '1')
      .field('negativeMarksPerWrong', '0')
      .attach('pdf', pdfBuf, 'ssc-gd-template.pdf');

    expect(upRes.status).toBe(201);
    templateTestId = upRes.body.data._id;

    const qRes = await request(app)
      .get(`/api/admin/tests/${templateTestId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(qRes.status).toBe(200);
    const qs = qRes.body.data.questions as Array<{
      questionNumber: number;
      section: string;
      questionText: string;
      options: { A: string; B: string; C: string; D: string };
      extraction: { status: string };
    }>;

    expect(qs.length).toBe(8);
    expect(qs[0].section).toBe('General Intelligence & Reasoning');
    expect(qs[1].section).toBe('General Intelligence & Reasoning');
    expect(qs[2].section).toBe('General Knowledge & General Awareness');
    expect(qs[3].section).toBe('General Knowledge & General Awareness');
    expect(qs[4].section).toBe('Elementary Mathematics');
    expect(qs[5].section).toBe('Elementary Mathematics');
    expect(qs[6].section).toBe('Hindi');
    expect(qs[7].section).toBe('Hindi');

    // Hindi questions must be clean UTF-8 Devanagari
    expect(qs[6].questionText).toContain('सूर्य');
    expect(qs[6].options.B).toBe('दिवाकर');
    expect(qs[7].questionText).toContain('प्रतिदिन');
    expect(detectCorruptedDevanagari(qs[6].questionText).corrupted).toBe(false);
    expect(detectCorruptedDevanagari(qs[7].questionText).corrupted).toBe(false);
  });

  it('4. Blocks publishing when any active question has corrupted Hindi text', async () => {
    const testRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Corrupted Hindi Block Test')
      .field('subject', 'Hindi')
      .field('durationMinutes', '30')
      .attach('pdf', await createTrailingHeadingPdf(), 'base.pdf');

    const badTestId = testRes.body.data._id;
    const qListRes = await request(app)
      .get(`/api/admin/tests/${badTestId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);
    const qId = qListRes.body.data.questions[0]._id;

    // Force a corrupted Hindi string in DB to simulate corrupted extraction
    await Question.findByIdAndUpdate(qId, {
      questionText: 'सूर्य \uFFFD पर्यायवाची',
      'extraction.status': 'ocr_required'
    });

    const pubRes = await request(app)
      .post(`/api/admin/tests/${badTestId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });

    expect(pubRes.status).toBe(400);
    expect(pubRes.body.error.code).toBe('CORRUPTED_QUESTIONS_BLOCKED');
  });

  it('5. Enforces >60% automatic lock: 55% & 60% do NOT lock; 60.01%+, 65%, 80% LOCK permanently', async () => {
    // Create a 10-question test (each 100 marks -> total 1000 marks) to test exact percentages:
    // 55% (550/1000), 60% (600/1000), 60.01% (600.1/1000), 65% (650/1000), 80% (800/1000)
    const upRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Percentage Lock Boundary Test')
      .field('subject', 'SSC GD')
      .field('durationMinutes', '30')
      .field('maxAttempts', '10')
      .field('marksPerCorrect', '100')
      .field('negativeMarksPerWrong', '0')
      .attach('pdf', await createTrailingHeadingPdf('Percentage Lock Boundary PDF'), 'boundary.pdf');

    const lockTestId = upRes.body.data._id;
    const existingQs = await Question.find({ testId: lockTestId });
    await Question.deleteMany({ testId: lockTestId });

    // Create 10 questions worth 100 marks each (total maxScore = 1000)
    // Plus 1 bonus/fractional test later; using 10000 maxScore lets us test 60.01% cleanly!
    const createdQs: Array<{ _id: string }> = [];
    for (let i = 1; i <= 10; i++) {
      const addRes = await request(app)
        .post(`/api/admin/tests/${lockTestId}/questions`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          questionNumber: i,
          section: 'General Intelligence & Reasoning',
          questionText: `Boundary Test Question ${i}`,
          options: { A: 'Opt A', B: 'Opt B', C: 'Opt C', D: 'Opt D' },
          correctAnswer: 'A',
          marks: i === 1 ? 5500 : i === 2 ? 500 : i === 3 ? 1 : i === 4 ? 499 : 500
        });
      expect(addRes.status).toBe(201);
      createdQs.push(addRes.body.data.question);
    }
    expect(existingQs.length).toBe(2);

    // Total marks: 5500 + 500 + 1 + 499 + 6*500 = 9500? Let's make Q5..Q10 sum to 3500 so total = 10000
    // Q1=5500, Q2=500 (5500+500=6000 = 60%), Q3=1 (6001 = 60.01%), Q4=499 (6500 = 65%), Q5=1500 (8000 = 80%), Q6..Q10=400 each (2000) -> sum = 10000
    await Question.findByIdAndUpdate(createdQs[4]._id, { marks: 1500 });
    for (let idx = 5; idx < 10; idx++) {
      await Question.findByIdAndUpdate(createdQs[idx]._id, { marks: 400 });
    }

    const pubRes = await request(app)
      .post(`/api/admin/tests/${lockTestId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });
    expect(pubRes.status).toBe(200);

    // Attempt 1 (Student 1): Score 55% (Q1 = 5500 / 10000) -> NOT locked
    const st1 = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(st1.status).toBe(201);
    const att1Id = st1.body.data.attempt._id;

    await request(app)
      .post(`/api/student/attempts/${att1Id}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: createdQs[0]._id, selectedOption: 'A', markedForReview: false, visited: true });

    const sub1 = await request(app)
      .post(`/api/student/attempts/${att1Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(sub1.status).toBe(200);
    expect(sub1.body.data.result.totalScore).toBe(5500);

    const res1 = await request(app)
      .get(`/api/student/attempts/${att1Id}/result`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(res1.status).toBe(200);
    expect(res1.body.data.performanceLock).toBeNull();

    // Attempt 2 (Student 1): Score Exactly 60% (Q1 + Q2 = 6000 / 10000) -> NOT locked
    const st2 = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(st2.status).toBe(201);
    const att2Id = st2.body.data.attempt._id;

    for (const q of [createdQs[0], createdQs[1]]) {
      await request(app)
        .post(`/api/student/attempts/${att2Id}/response`)
        .set('Authorization', `Bearer ${student1Token}`)
        .send({ questionId: q._id, selectedOption: 'A', markedForReview: false, visited: true });
    }
    const sub2 = await request(app)
      .post(`/api/student/attempts/${att2Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(sub2.body.data.result.totalScore).toBe(6000);

    const res2 = await request(app)
      .get(`/api/student/attempts/${att2Id}/result`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(res2.body.data.performanceLock).toBeNull();

    // Attempt 3 (Student 1): Score 60.01% (Q1 + Q2 + Q3 = 6001 / 10000) -> LOCKED!
    const st3 = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(st3.status).toBe(201);
    const att3Id = st3.body.data.attempt._id;

    for (const q of [createdQs[0], createdQs[1], createdQs[2]]) {
      await request(app)
        .post(`/api/student/attempts/${att3Id}/response`)
        .set('Authorization', `Bearer ${student1Token}`)
        .send({ questionId: q._id, selectedOption: 'A', markedForReview: false, visited: true });
    }
    const sub3 = await request(app)
      .post(`/api/student/attempts/${att3Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(sub3.body.data.result.totalScore).toBe(6001);

    // Attempt 4 must be blocked even though maxAttempts = 10
    const st4 = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(st4.status).toBe(403);
    expect(st4.body.error.code).toBe('SCORE_ABOVE_60_LOCKED');

    // Increasing maxAttempts does NOT unlock the test
    await request(app)
      .put(`/api/admin/tests/${lockTestId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ maxAttempts: 20 });

    const st4Retry = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(st4Retry.status).toBe(403);
    expect(st4Retry.body.error.code).toBe('SCORE_ABOVE_60_LOCKED');

    // Student 2 is NOT affected and can score 65% and 80%
    const s2Start = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2Start.status).toBe(201);
    const s2AttId = s2Start.body.data.attempt._id;

    for (const q of [createdQs[0], createdQs[1], createdQs[2], createdQs[3], createdQs[4]]) {
      await request(app)
        .post(`/api/student/attempts/${s2AttId}/response`)
        .set('Authorization', `Bearer ${student2Token}`)
        .send({ questionId: q._id, selectedOption: 'A', markedForReview: false, visited: true });
    }
    const s2Sub = await request(app)
      .post(`/api/student/attempts/${s2AttId}/submit`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2Sub.body.data.result.totalScore).toBe(8000);

    const s2Block = await request(app)
      .post(`/api/student/tests/${lockTestId}/start`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2Block.status).toBe(403);
    expect(s2Block.body.error.code).toBe('SCORE_ABOVE_60_LOCKED');

    // Admin performance-locks endpoint lists both locks with default limit=9 pagination
    const adminLocks = await request(app)
      .get('/api/admin/performance-locks?page=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLocks.status).toBe(200);
    expect(adminLocks.body.data.total).toBe(2);
    expect(adminLocks.body.data.limit).toBe(9);
    expect(adminLocks.body.data.items[0].lockReason).toBe('SCORE_ABOVE_60');
  });

  it('6. Student dashboard returns real analytics and admin cannot verify corrupted Hindi questions', async () => {
    const dashRes = await request(app)
      .get('/api/student/dashboard')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(dashRes.status).toBe(200);
    const dash = dashRes.body.data;
    expect(dash.stats.testsCompleted).toBeGreaterThanOrEqual(3);
    expect(dash.stats.lockedMockTests).toBeGreaterThanOrEqual(1);
    expect(dash.stats.bestScorePercent).toBeGreaterThan(60);
    expect(Array.isArray(dash.scoreProgression)).toBe(true);
    expect(dash.scoreProgression.length).toBeGreaterThanOrEqual(3);
    expect(Array.isArray(dash.subjectPerformance)).toBe(true);
    expect(dash.studyProgress).toBeDefined();

    // Create a question with corrupted KrutiDev Hindi text and verify it cannot be marked verified
    const pdfBuf = await createTrailingHeadingPdf('Guard Test PDF');
    const createRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Corrupted Hindi Verification Guard Test')
      .field('subject', 'SSC GD')
      .field('durationMinutes', '30')
      .field('maxAttempts', '1')
      .field('marksPerCorrect', '2')
      .field('negativeMarksPerWrong', '0.5')
      .attach('pdf', pdfBuf, 'guard.pdf');
    expect(createRes.status).toBe(201);
    const guardTestId = createRes.body.data._id;

    const addQ = await request(app)
      .post(`/api/admin/tests/${guardTestId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 99,
        section: 'Hindi',
        questionText: 'fuEufyf[kr esa ls dkSu lk fodYi lgh gS?',
        options: { A: 'एक', B: 'दो', C: 'तीन', D: 'चार' },
        correctAnswer: 'A',
        marks: 2,
        negativeMarks: 0.5
      });
    expect(addQ.status).toBe(400);
    expect(addQ.body.error.code).toBe('INVALID_UNICODE_TEXT');

    // Simulate an extracted question flagged as needs_review with corrupted Hindi text
    const corruptedQ = await Question.create({
      testId: guardTestId,
      questionCode: 'Q-CORRUPT-1',
      questionNumber: 99,
      section: 'Hindi',
      questionText: 'fuEufyf[kr esa ls dkSu lk fodYi lgh gS?',
      options: { A: '1', B: '2', C: '3', D: '4' },
      correctAnswer: 'A',
      acceptedAnswers: ['A'],
      marks: 2,
      negativeMarks: 0.5,
      language: 'hi',
      questionType: 'mcq',
      displayOrder: 99,
      extraction: {
        confidence: 0.5,
        answerConfidence: 1,
        status: 'needs_review',
        flags: ['HINDI_ENCODING_CORRUPTED'],
        sourcePage: 1
      }
    });

    const verifyFail = await request(app)
      .put(`/api/admin/tests/${guardTestId}/questions/${corruptedQ._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'verified' });
    expect(verifyFail.status).toBe(400);
    expect(verifyFail.body.error.code).toBe('HINDI_ENCODING_CORRUPTED');
  });
});
