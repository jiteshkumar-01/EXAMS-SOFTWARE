import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'fs/promises';
import { PDFDocument } from 'pdf-lib';
import mongoose from 'mongoose';

process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@test.local';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPass123!';

import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { ensureDefaultCategories, ensureInitialAdmin } from '../src/utils/auth.js';
import { ensurePdfStorageDir } from '../src/services/pdfService.js';
import { normalizeDevanagariText, validateQuestionUnicode } from '../src/utils/unicode.js';
import { User } from '../src/models/User.js';
import { Test } from '../src/models/Test.js';
import { Question } from '../src/models/Question.js';
import { TestAttempt } from '../src/models/TestAttempt.js';
import { StudyTimetable } from '../src/models/StudyTimetable.js';
import { CutoffDocument } from '../src/models/CutoffDocument.js';
import { Session } from '../src/models/Session.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/secure_mock_tests_comprehensive_vitest';

async function createSamplePdfBuffer(title = 'Sample PDF'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const page = doc.addPage([595, 842]);
  page.drawText(`${title} - Content`, { x: 50, y: 780, size: 12 });
  return Buffer.from(await doc.save());
}

async function createConsolidatedCutoffPdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle('SSC GD Last 5 Years All India Final Cutoff');
  const page = doc.addPage([595, 842]);
  const cols = [50, 160, 240, 320, 400, 480];
  const header = ['Category', '2022', '2023', '2024', '2025', '2026'];
  header.forEach((h, i) => page.drawText(h, { x: cols[i], y: 760, size: 11 }));

  const data = [
    ['UR', '135.20', '138.45', '141.10', '143.75', 'N/A'],
    ['OBC', '131.50', '134.80', '137.40', '140.10', 'N/A'],
    ['SC', '121.00', '124.25', '126.90', '129.50', 'N/A'],
    ['ST', '115.40', '118.10', '120.80', '123.30', 'N/A']
  ];
  data.forEach((row, rIdx) => {
    const y = 735 - rIdx * 24;
    row.forEach((cell, cIdx) => page.drawText(cell, { x: cols[cIdx], y, size: 11 }));
  });
  return Buffer.from(await doc.save());
}

describe('MockTest Pro Comprehensive Suite: Attempts, GridFS PDFs, Hindi UTF-8 & SSC GD Cutoffs', () => {
  const app = createApp();
  let adminToken = '';
  let studentToken = '';
  let testId = '';
  let timetableId = '';
  let cutoffId = '';

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI);
    await Promise.all([
      User.deleteMany({}),
      Test.deleteMany({}),
      Question.deleteMany({}),
      TestAttempt.deleteMany({}),
      StudyTimetable.deleteMany({}),
      CutoffDocument.deleteMany({}),
      Session.deleteMany({})
    ]);
    await ensurePdfStorageDir();
    await ensureInitialAdmin();
    await ensureDefaultCategories();

    const adminRes = await request(app).post('/api/auth/login').send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD
    });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.data.token;

    const sRes = await request(app).post('/api/auth/register').send({
      name: 'Amit Kumar',
      email: 'amit@comprehensive.local',
      password: 'Password123!'
    });
    expect(sRes.status).toBe(201);
    studentToken = sRes.body.data.token;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  it('1. Enforces maxAttempts=2 on backend, prevents double-click race, and allows result review', async () => {
    const pdfBuf = await createSamplePdfBuffer('Attempts Limit Test');
    const uploadRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC GD Max Attempts Test')
      .field('subject', 'General Awareness')
      .field('durationMinutes', '30')
      .field('maxAttempts', '2')
      .attach('pdf', pdfBuf, 'attempts-test.pdf');
    expect(uploadRes.status).toBe(201);
    testId = uploadRes.body.data._id;

    // Add 1 Hindi question
    const addQ = await request(app)
      .post(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 1,
        section: 'Hindi',
        questionText: 'भारत की राजधानी क्या है?',
        options: { A: 'मुंबई', B: 'नई दिल्ली', C: 'कोलकाता', D: 'चेन्नई' },
        correctAnswer: 'B',
        explanation: 'नई दिल्ली भारत की राजधानी है।',
        language: 'hi'
      });
    expect(addQ.status).toBe(201);

    const pubRes = await request(app)
      .post(`/api/admin/tests/${testId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });
    expect(pubRes.status).toBe(200);

    // 0/2 attempts used
    const list0 = await request(app)
      .get('/api/student/tests')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(list0.status).toBe(200);
    const t0 = list0.body.data.find((t: { _id: string }) => t._id === testId);
    expect(t0.maxAttempts).toBe(2);
    expect(t0.attemptsUsed).toBe(0);
    expect(t0.attemptsRemaining).toBe(2);

    // Simulate concurrent double-click / multi-tab start
    const [startA, startB] = await Promise.all([
      request(app)
        .post(`/api/student/tests/${testId}/start`)
        .set('Authorization', `Bearer ${studentToken}`),
      request(app)
        .post(`/api/student/tests/${testId}/start`)
        .set('Authorization', `Bearer ${studentToken}`)
    ]);
    expect([200, 201]).toContain(startA.status);
    expect([200, 201]).toContain(startB.status);
    const attempt1Id = startA.body.data.attempt._id;
    expect(startB.body.data.attempt._id).toBe(attempt1Id);

    // Submit attempt 1
    const sub1 = await request(app)
      .post(`/api/student/attempts/${attempt1Id}/submit`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(sub1.status).toBe(200);

    // 1/2 attempts used
    const list1 = await request(app)
      .get('/api/student/tests')
      .set('Authorization', `Bearer ${studentToken}`);
    const t1 = list1.body.data.find((t: { _id: string }) => t._id === testId);
    expect(t1.attemptsUsed).toBe(1);
    expect(t1.attemptsRemaining).toBe(1);

    // Reviewing completed result does not consume an attempt
    const res1 = await request(app)
      .get(`/api/student/attempts/${attempt1Id}/result`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(res1.status).toBe(200);
    expect(res1.body.data.attemptSummary.attemptsUsed).toBe(1);
    expect(res1.body.data.attemptSummary.attemptsRemaining).toBe(1);

    // Start & submit attempt 2
    const start2 = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(start2.status).toBe(201);
    const attempt2Id = start2.body.data.attempt._id;

    await request(app)
      .post(`/api/student/attempts/${attempt2Id}/submit`)
      .set('Authorization', `Bearer ${studentToken}`);

    // 2/2 attempts used -> 3rd attempt blocked by backend
    const start3 = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(start3.status).toBe(403);
    expect(start3.body.error.code).toBe('MAX_ATTEMPTS_REACHED');
  });

  it('2. Study Planner PDF survives ephemeral local file deletion via MongoDB GridFS', async () => {
    const pdfBuf = await createSamplePdfBuffer('SSC GD 2027 56-DAYS PLAN');
    const createRes = await request(app)
      .post('/api/admin/timetables')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC GD 2027 56-DAYS PLAN')
      .field('examCategory', 'SSC GD')
      .field('startDate', '2026-01-01')
      .field('endDate', '2026-02-25')
      .field('isPublished', 'true')
      .attach('pdf', pdfBuf, 'ssc-gd-56-days.pdf');
    expect(createRes.status).toBe(201);
    timetableId = createRes.body.data._id;
    expect(createRes.body.data.hasPdf).toBe(true);

    // Simulate Render ephemeral disk wipe by deleting local file
    const ttDoc = await StudyTimetable.findById(timetableId).lean();
    expect(ttDoc?.pdf?.gridFsId).toBeTruthy();
    if (ttDoc?.pdf?.storagePath) {
      await fs.unlink(ttDoc.pdf.storagePath);
    }

    // Student still retrieves the PDF from GridFS
    const streamRes = await request(app)
      .get(`/api/student/timetables/${timetableId}/pdf`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers['content-type']).toContain('application/pdf');
    expect(streamRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('3. Normalizes Hindi UTF-8, repairs mojibake, preserves math symbols, and rejects legacy font garbage', () => {
    // Repair UTF-8-as-Latin1 mojibake
    const hindi = 'यदि x + 5 = 12, तो x का मान ज्ञात कीजिए। (π ≈ 3.14)';
    const mojibake = Buffer.from(hindi, 'utf-8').toString('latin1');
    expect(normalizeDevanagariText(mojibake)).toBe(hindi);

    // Decode HTML entities while preserving math symbols
    expect(normalizeDevanagariText('A &amp; B &nbsp; x &lt; y')).toBe('A & B x < y');

    // Fix split virama/matras
    expect(normalizeDevanagariText('क ् षत्रिय')).toBe('क्षत्रिय');

    // Reject private-use legacy font glyphs
    const invalid = validateQuestionUnicode('Test \uE001 legacy');
    expect(invalid.valid).toBe(false);
  });

  it('4. Multi-exam Consolidated Cutoff workflow: 5-year PDF extraction, verification, publish, student table & GridFS', async () => {
    const pdfBuf = await createConsolidatedCutoffPdfBuffer();

    // Student cannot access admin cutoff upload
    const forbidden = await request(app)
      .post('/api/admin/cutoffs')
      .set('Authorization', `Bearer ${studentToken}`)
      .field('examName', 'SSC GD')
      .field('title', 'Unauthorized')
      .attach('pdf', pdfBuf, 'unauth.pdf');
    expect(forbidden.status).toBe(403);

    // Admin uploads ONE consolidated 5-year SSC GD cutoff PDF
    const upRes = await request(app)
      .post('/api/admin/cutoffs')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('examName', 'SSC GD')
      .field('title', 'SSC GD Last 5 Years All India Final Cutoff')
      .field('cutoffType', 'All India Final Cutoff')
      .field('description', 'Complete category-wise final cutoff comparison from 2022 to 2026.')
      .field('isPublished', 'false')
      .attach('pdf', pdfBuf, 'ssc-gd-last-5-years.pdf');
    expect(upRes.status).toBe(201);
    cutoffId = upRes.body.data._id;
    expect(upRes.body.data.examName).toBe('SSC GD');
    expect(upRes.body.data.extractedTables.length).toBeGreaterThanOrEqual(1);
    const tbl = upRes.body.data.extractedTables[0];
    expect(tbl.years).toEqual(['2022', '2023', '2024', '2025', '2026']);
    const urRow = tbl.rows.find((r: { category: string }) => r.category === 'UR');
    expect(urRow?.values['2022']).toBe('135.20');
    expect(urRow?.values['2025']).toBe('143.75');
    expect(urRow?.values['2026']).toBe('N/A');

    // Student does NOT see unpublished cutoff
    const sListUnpub = await request(app)
      .get('/api/student/cutoffs')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(sListUnpub.status).toBe(200);
    expect(sListUnpub.body.data.some((d: { _id: string }) => d._id === cutoffId)).toBe(false);

    // Admin verifies table and publishes
    const verifyRes = await request(app)
      .put(`/api/admin/cutoffs/${cutoffId}/table`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        extractedTables: upRes.body.data.extractedTables,
        verify: true,
        isPublished: true
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verifiedByAdmin).toBe(true);
    expect(verifyRes.body.data.isPublished).toBe(true);

    // Simulate ephemeral disk wipe
    const doc = await CutoffDocument.findById(cutoffId).lean();
    if (doc?.pdf?.storagePath) {
      await fs.unlink(doc.pdf.storagePath);
    }

    // Student sees published cutoff and fetches comparison table + original PDF from GridFS
    const sListPub = await request(app)
      .get('/api/student/cutoffs')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(sListPub.body.data.some((d: { _id: string }) => d._id === cutoffId)).toBe(true);

    const detailRes = await request(app)
      .get(`/api/student/cutoffs/${cutoffId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.extractedTables[0].rows.length).toBe(4);

    const pdfStream = await request(app)
      .get(`/api/student/cutoffs/${cutoffId}/pdf`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(pdfStream.status).toBe(200);
    expect(pdfStream.headers['content-type']).toContain('application/pdf');

    // Admin deletes cutoff
    const delRes = await request(app)
      .delete(`/api/admin/cutoffs/${cutoffId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);

    const afterDel = await request(app)
      .get(`/api/student/cutoffs/${cutoffId}/pdf`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(afterDel.status).toBe(404);
  });
});
