import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { ensureDefaultCategories, ensureInitialAdmin } from '../src/utils/auth.js';
import { ensurePdfStorageDir } from '../src/services/pdfService.js';
import { User } from '../src/models/User.js';
import { Test } from '../src/models/Test.js';
import { Question } from '../src/models/Question.js';
import { TestAttempt } from '../src/models/TestAttempt.js';
import { ViolationLog } from '../src/models/ViolationLog.js';
import { AdminAuditLog } from '../src/models/AdminAuditLog.js';
import { Session } from '../src/models/Session.js';
import { env } from '../src/config/env.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/secure_mock_tests_vitest';

async function createQuestionPdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle('RRB NTPC Mock Exam');
  const page1 = doc.addPage([595, 842]);
  const lines = [
    'Section A - Quantitative Aptitude',
    'Q.1 What is 15 + 25?',
    '(A) 30',
    '(B) 40',
    '(C) 45',
    '(D) 50',
    'Q.2 What is the square root of 144?',
    '(A) 10',
    '(B) 11',
    '(C) 12',
    '(D) 14',
    'Section B - General Awareness',
    'Q.3 Which planet is known as the Red Planet?',
    '(A) Venus',
    '(B) Mars',
    '(C) Jupiter',
    '(D) Saturn'
  ];
  lines.forEach((line, idx) => {
    page1.drawText(line, { x: 50, y: 780 - idx * 32, size: 12 });
  });
  return Buffer.from(await doc.save());
}

async function createAnswerKeyPdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  // Intentionally out-of-order to verify matching by question number
  const lines = ['3 - B', '1 - B', '2 - C'];
  lines.forEach((line, idx) => {
    page.drawText(line, { x: 50, y: 780 - idx * 32, size: 12 });
  });
  return Buffer.from(await doc.save());
}

describe('Complete Exam Instructions, Dual PDF, Evaluation, Ranking & Analytics Tests', () => {
  const app = createApp();
  let adminToken = '';
  let student1Token = '';
  let student2Token = '';
  let student3Token = '';
  let createdTestId = '';
  let questions: Array<{ _id: string; questionNumber: number }> = [];
  let attempt1Id = '';
  let attempt2Id = '';
  let attempt3Id = '';

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI);
    await Promise.all([
      User.deleteMany({}),
      Test.deleteMany({}),
      Question.deleteMany({}),
      TestAttempt.deleteMany({}),
      ViolationLog.deleteMany({}),
      AdminAuditLog.deleteMany({}),
      Session.deleteMany({})
    ]);
    await ensurePdfStorageDir();
    await ensureInitialAdmin();
    await ensureDefaultCategories();
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  it('1. Admin & 3 Students authenticate properly', async () => {
    const adminRes = await request(app).post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword
    });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.data.token;

    const s1 = await request(app).post('/api/auth/register').send({
      name: 'Alice Candidate',
      email: 'alice@test.local',
      password: 'Password123!'
    });
    const s2 = await request(app).post('/api/auth/register').send({
      name: 'Bob Candidate',
      email: 'bob@test.local',
      password: 'Password123!'
    });
    const s3 = await request(app).post('/api/auth/register').send({
      name: 'Charlie Candidate',
      email: 'charlie@test.local',
      password: 'Password123!'
    });
    student1Token = s1.body.data.token;
    student2Token = s2.body.data.token;
    student3Token = s3.body.data.token;
  });

  it('2. Dual PDF upload extracts questions, matches answer key by question number, and configures manual release', async () => {
    const qPdf = await createQuestionPdfBuffer();
    const akPdf = await createAnswerKeyPdfBuffer();

    const res = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'RRB NTPC Dual PDF Mock')
      .field('subject', 'General')
      .field('durationMinutes', '30')
      .field('marksPerCorrect', '1')
      .field('negativeMarksPerWrong', '0.33')
      .field('resultReleaseMode', 'manual')
      .attach('pdf', qPdf, 'questions.pdf')
      .attach('answerKeyPdf', akPdf, 'answer_key.pdf');

    expect(res.status).toBe(201);
    createdTestId = res.body.data._id;
    expect(res.body.data.extractionSummary.extractedQuestions).toBe(3);
    expect(res.body.data.extractionSummary.missingAnswersCount).toBe(0);
    expect(res.body.data.examConfig.resultReleaseMode).toBe('manual');
    expect(res.body.data.examConfig.resultsReleased).toBe(false);

    const qRes = await request(app)
      .get(`/api/admin/tests/${createdTestId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);
    questions = qRes.body.data.questions;
    expect(questions.find((q) => q.questionNumber === 1)).toBeDefined();
    expect(qRes.body.data.questions[0].correctAnswer).toBe('B');
    expect(qRes.body.data.questions[1].correctAnswer).toBe('C');
    expect(qRes.body.data.questions[2].correctAnswer).toBe('B');

    const pub = await request(app)
      .post(`/api/admin/tests/${createdTestId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });
    expect(pub.status).toBe(200);
  });

  it('3. Reading instructions does NOT create an attempt; Start Test starts timer and hides answers', async () => {
    const inst = await request(app)
      .get(`/api/student/tests/${createdTestId}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(inst.status).toBe(200);
    expect(inst.body.data.attempts.length).toBe(0);

    const st1 = await request(app)
      .post(`/api/student/tests/${createdTestId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    attempt1Id = st1.body.data.attempt._id;

    const st2 = await request(app)
      .post(`/api/student/tests/${createdTestId}/start`)
      .set('Authorization', `Bearer ${student2Token}`);
    attempt2Id = st2.body.data.attempt._id;

    const st3 = await request(app)
      .post(`/api/student/tests/${createdTestId}/start`)
      .set('Authorization', `Bearer ${student3Token}`);
    attempt3Id = st3.body.data.attempt._id;

    // Active exam never exposes correct answers
    const active = await request(app)
      .get(`/api/student/attempts/${attempt1Id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(active.body.data.questions[0].correctAnswer).toBeUndefined();
  });

  it('4. Students submit responses and results remain hidden until admin releases them', async () => {
    // Student 1: 3/3 correct -> Score 3.00
    for (const [idx, ans] of [
      [0, 'B'],
      [1, 'C'],
      [2, 'B']
    ] as const) {
      await request(app)
        .post(`/api/student/attempts/${attempt1Id}/response`)
        .set('Authorization', `Bearer ${student1Token}`)
        .send({ questionId: questions[idx]._id, selectedOption: ans });
    }
    await request(app)
      .post(`/api/student/attempts/${attempt1Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);

    // Student 2: 2 correct, 1 wrong -> Score 2 - 0.33 = 1.67
    for (const [idx, ans] of [
      [0, 'B'],
      [1, 'C'],
      [2, 'A']
    ] as const) {
      await request(app)
        .post(`/api/student/attempts/${attempt2Id}/response`)
        .set('Authorization', `Bearer ${student2Token}`)
        .send({ questionId: questions[idx]._id, selectedOption: ans });
    }
    await request(app)
      .post(`/api/student/attempts/${attempt2Id}/submit`)
      .set('Authorization', `Bearer ${student2Token}`);

    // Student 3: 1 correct, 2 unattempted -> Score 1.00
    await request(app)
      .post(`/api/student/attempts/${attempt3Id}/response`)
      .set('Authorization', `Bearer ${student3Token}`)
      .send({ questionId: questions[0]._id, selectedOption: 'B' });
    await request(app)
      .post(`/api/student/attempts/${attempt3Id}/submit`)
      .set('Authorization', `Bearer ${student3Token}`);

    // Before release, student cannot view score or leaderboard
    const preResult = await request(app)
      .get(`/api/student/attempts/${attempt1Id}/result`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(preResult.status).toBe(200);
    expect(preResult.body.data.resultsReleased).toBe(false);
    expect(preResult.body.data.attempt.result).toBeUndefined();

    const preLb = await request(app)
      .get(`/api/student/tests/${createdTestId}/leaderboard`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(preLb.status).toBe(403);
  });

  it('5. Admin releases results; scores, negative marking, ranks, and analytics are accurate', async () => {
    const rel = await request(app)
      .post(`/api/admin/tests/${createdTestId}/release-results`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ released: true });
    expect(rel.status).toBe(200);

    const res2 = await request(app)
      .get(`/api/student/attempts/${attempt2Id}/result`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(res2.body.data.resultsReleased).toBe(true);
    expect(res2.body.data.attempt.result.totalScore).toBe(1.67);
    expect(res2.body.data.attempt.result.negativeMarksDeducted).toBe(0.33);
    expect(res2.body.data.ranking.rank).toBe(2);

    const lb = await request(app)
      .get(`/api/student/tests/${createdTestId}/leaderboard`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(lb.status).toBe(200);
    expect(lb.body.data.entries.map((e: { rank: number }) => e.rank)).toEqual([1, 2, 3]);

    const analytics = await request(app)
      .get(`/api/admin/tests/${createdTestId}/analytics`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.summary.totalParticipants).toBe(3);
    expect(analytics.body.data.summary.highestScore).toBe(3);
    expect(analytics.body.data.summary.lowestScore).toBe(1);
  });

  it('6. Answer key correction requires confirmation, preserves history, and recalculates rankings', async () => {
    // Attempt without confirmation -> 409
    const blocked = await request(app)
      .put(`/api/admin/tests/${createdTestId}/questions/${questions[2]._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ correctAnswer: 'A' });
    expect(blocked.status).toBe(409);

    // Confirm recalculation -> Q3 correct becomes A (Student 2 gets 3/3, Student 1 gets 2 - 0.33 = 1.67)
    const confirmed = await request(app)
      .put(`/api/admin/tests/${createdTestId}/questions/${questions[2]._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ correctAnswer: 'A', confirmRecalculate: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.recalculatedCount).toBe(3);

    const updatedAtt1 = await TestAttempt.findById(attempt1Id).lean();
    expect(updatedAtt1?.evaluationHistory.length).toBe(1);
    expect(updatedAtt1?.result?.totalScore).toBe(1.67);

    const lbAfter = await request(app)
      .get(`/api/student/tests/${createdTestId}/leaderboard`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(lbAfter.body.data.myEntry.rank).toBe(1);
  });

  it('7. Actual RRB NTPC PDF extracts 100 clean questions, Q9 Option D = Lord Wellesley, and 0 header/footer contamination', async () => {
    const fs = await import('fs/promises');
    const path = await import('path');
    const samplePath = path.resolve(
      process.cwd(),
      'storage/pdfs/1798355724623-e7eab502f7ac7abe1a832ed9.pdf'
    );
    const pdfBuf = await fs.readFile(samplePath);

    const upRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'RRB NTPC UG Mock Test 3 Clean')
      .field('subject', 'RRB NTPC')
      .field('durationMinutes', '90')
      .attach('pdf', pdfBuf, 'RRB_NTPC_UG_Mock_Test_3_CBT1_27Dec2026.pdf');

    expect(upRes.status).toBe(201);
    const testId = upRes.body.data._id;
    expect(upRes.body.data.extractionSummary.extractedQuestions).toBe(100);
    expect(upRes.body.data.extractionSummary.missingOptionsCount).toBe(0);

    const qRes = await request(app)
      .get(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`);
    const allQ = qRes.body.data.questions as Array<{
      _id: string;
      questionNumber: number;
      section: string;
      questionText: string;
      options: { A: string; B: string; C: string; D: string };
    }>;

    // Verify Q9 Option D is ONLY "Lord Wellesley"
    const q9 = allQ.find((q) => q.questionNumber === 9);
    expect(q9).toBeDefined();
    expect(q9!.options.D).toBe('Lord Wellesley');

    // Verify no option or question contains Candidate name, OMR instructions, or Date metadata
    for (const q of allQ) {
      const blob = `${q.questionText} ${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D}`;
      expect(blob).not.toMatch(/Nitesh Kumar/i);
      expect(blob).not.toMatch(/Do not mark answers/i);
      expect(blob).not.toMatch(/OMR sheet/i);
      expect(blob).not.toMatch(/100 Qs \| 90 min/i);
    }

    // Verify exact section distribution (40 GA, 30 Reasoning, 30 Mathematics)
    const secCounts = new Map<string, number>();
    for (const q of allQ) {
      secCounts.set(q.section, (secCounts.get(q.section) || 0) + 1);
    }
    expect(secCounts.get('GENERAL AWARENESS')).toBe(40);
    expect(secCounts.get('REASONING')).toBe(30);
    expect(secCounts.get('MATHEMATICS')).toBe(30);

    // Verify reprocessing preserves 100 questions without duplicating
    const reproc = await request(app)
      .post(`/api/admin/tests/${testId}/reprocess`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ preserveVerified: false });
    expect(reproc.status).toBe(200);
    expect(reproc.body.data.questions.length).toBe(100);
  });
});
