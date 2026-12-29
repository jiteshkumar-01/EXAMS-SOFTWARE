import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import mongoose from 'mongoose';

process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@test.local';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPass123!';

import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { ensureDefaultCategories, ensureInitialAdmin } from '../src/utils/auth.js';
import { ensurePdfStorageDir } from '../src/services/pdfService.js';
import { detectCorruptedDevanagari } from '../src/services/pdfExtractionService.js';
import { User } from '../src/models/User.js';
import { Test } from '../src/models/Test.js';
import { Question } from '../src/models/Question.js';
import { TestAttempt } from '../src/models/TestAttempt.js';
import { StudyTimetable } from '../src/models/StudyTimetable.js';
import { StudentStudyProgress } from '../src/models/StudentStudyProgress.js';
import { Session } from '../src/models/Session.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/secure_mock_tests_upgrade_vitest';

async function createSamplePdfBuffer(title = 'Study Plan'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const page = doc.addPage([595, 842]);
  page.drawText(`${title} - Day 1`, { x: 50, y: 780, size: 12 });
  return Buffer.from(await doc.save());
}

describe('MockTest Pro Upgrade: Scorecard Review, Hindi Extraction, Profile & Study Planner', () => {
  const app = createApp();
  let adminToken = '';
  let student1Token = '';
  let student2Token = '';
  let gdTimetableId = '';
  let cglTimetableId = '';
  let task1Id = '';

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI);
    await Promise.all([
      User.deleteMany({}),
      Test.deleteMany({}),
      Question.deleteMany({}),
      TestAttempt.deleteMany({}),
      StudyTimetable.deleteMany({}),
      StudentStudyProgress.deleteMany({}),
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

    const s1 = await request(app).post('/api/auth/register').send({
      name: 'Priya Sharma',
      email: 'priya@upgrade.local',
      password: 'Password123!'
    });
    expect(s1.status).toBe(201);
    student1Token = s1.body.data.token;

    const s2 = await request(app).post('/api/auth/register').send({
      name: 'Rahul Verma',
      email: 'rahul@upgrade.local',
      password: 'Password123!'
    });
    expect(s2.status).toBe(201);
    student2Token = s2.body.data.token;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  it('1. Detects corrupted Devanagari/legacy encoding while accepting clean UTF-8 Hindi', () => {
    const clean = 'वह रोज दौड़ता है। इस वाक्य में क्रिया की धातु कौन-सी है?';
    expect(detectCorruptedDevanagari(clean).corrupted).toBe(false);

    const brokenGlyphs = 'वह रोज \uFFFD दौड़ता है';
    expect(detectCorruptedDevanagari(brokenGlyphs).corrupted).toBe(true);

    const isolatedMatra = 'क \u093F त ा ब';
    expect(detectCorruptedDevanagari(isolatedMatra).corrupted).toBe(true);
  });

  it('2. Student Profile GET & PUT update name and targetExam while protecting email/studentCode', async () => {
    const putRes = await request(app)
      .put('/api/student/profile')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        name: 'Priya S.',
        targetExam: 'SSC CGL 2027',
        email: 'hacked@evil.local',
        studentCode: 'STU-HACK'
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.data.name).toBe('Priya S.');
    expect(putRes.body.data.targetExam).toBe('SSC CGL 2027');
    expect(putRes.body.data.email).toBe('priya@upgrade.local');

    const getRes = await request(app)
      .get('/api/student/profile')
      .set('Authorization', `Bearer ${student1Token}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.data.user.targetExam).toBe('SSC CGL 2027');
    expect(getRes.body.data.performance.totalAttempts).toBe(0);
    expect(getRes.body.data.performance.averageScore).toBeNull();
  });

  it('3. Admin creates multiple exam timetables with PDF, adds daily tasks, publishes/unpublishes', async () => {
    const pdfBuf = await createSamplePdfBuffer('SSC GD 2027 Plan');

    const createGd = await request(app)
      .post('/api/admin/timetables')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC GD 2027 – 10 Days Study Plan')
      .field('examCategory', 'SSC GD 2027')
      .field('startDate', '2026-12-28')
      .field('endDate', '2027-01-06')
      .field('isPublished', 'true')
      .attach('pdf', pdfBuf, 'ssc-gd-plan.pdf');

    expect(createGd.status).toBe(201);
    gdTimetableId = createGd.body.data._id;
    expect(createGd.body.data.totalDays).toBe(10);
    expect(createGd.body.data.hasPdf).toBe(true);
    expect(createGd.body.data.pdfPath).toBeUndefined();

    // Add Hindi & English tasks to Day 1
    const addTaskRes = await request(app)
      .post(`/api/admin/timetables/${gdTimetableId}/days/1/tasks`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        subject: 'Hindi',
        topic: 'व्याकरण',
        description: 'संज्ञा, सर्वनाम और क्रिया की धातु',
        estimatedMinutes: 30,
        priority: 'high'
      });

    expect(addTaskRes.status).toBe(201);
    const day1 = addTaskRes.body.data.dailySchedules.find((d: { dayNumber: number }) => d.dayNumber === 1);
    expect(day1.tasks.length).toBe(1);
    expect(day1.tasks[0].topic).toBe('व्याकरण');
    task1Id = day1.tasks[0]._id;

    // Create unpublished SSC CGL timetable
    const createCgl = await request(app)
      .post('/api/admin/timetables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'SSC CGL 2027 – 10 Days Study Plan',
        examCategory: 'SSC CGL 2027',
        startDate: '2026-12-28',
        endDate: '2027-01-06',
        isPublished: false
      });

    expect(createCgl.status).toBe(201);
    cglTimetableId = createCgl.body.data._id;

    // Student should only see published timetables
    const studentList = await request(app)
      .get('/api/student/timetables')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(studentList.status).toBe(200);
    expect(studentList.body.data.length).toBe(1);
    expect(studentList.body.data[0]._id).toBe(gdTimetableId);

    // Student cannot access unpublished timetable
    const hiddenRes = await request(app)
      .get(`/api/student/timetables/${cglTimetableId}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(hiddenRes.status).toBe(404);
  });

  it('4. Student Study Planner persists individual progress per student and streams private PDF', async () => {
    const markRes = await request(app)
      .post(`/api/student/timetables/${gdTimetableId}/progress`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ taskId: task1Id, dayNumber: 1, completed: true });

    expect(markRes.status).toBe(200);
    expect(markRes.body.data.completedTaskIds).toContain(task1Id);
    expect(markRes.body.data.completionPercent).toBe(100);

    // Student 2's progress remains 0%
    const s2Detail = await request(app)
      .get(`/api/student/timetables/${gdTimetableId}`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2Detail.status).toBe(200);
    expect(s2Detail.body.data.progress.completedTaskIds.length).toBe(0);
    expect(s2Detail.body.data.progress.completionPercent).toBe(0);

    // Student 1 can stream the private PDF
    const pdfRes = await request(app)
      .get(`/api/student/timetables/${gdTimetableId}/pdf`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });

  it('5. Scorecard Question Review returns Hindi UTF-8 text, options, selectedOption, and correctAnswer after submission', async () => {
    const qPdf = await createSamplePdfBuffer('Hindi Mock');
    const upRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Hindi Grammar Mock')
      .field('subject', 'Hindi')
      .field('durationMinutes', '20')
      .attach('pdf', qPdf, 'hindi.pdf');

    expect(upRes.status).toBe(201);
    const testId = upRes.body.data._id;

    // Add a Hindi question with explanation
    const qAdd = await request(app)
      .post(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 1,
        section: 'Hindi',
        questionText: 'वह रोज दौड़ता है। इस वाक्य में क्रिया की धातु कौन-सी है?',
        options: { A: 'दौड़', B: 'दौड़ता', C: 'है', D: 'वह' },
        correctAnswer: 'A',
        explanation: 'क्रिया के मूल रूप को धातु कहते हैं — यहाँ "दौड़" धातु है।',
        language: 'hi'
      });
    expect(qAdd.status).toBe(201);
    const qId = qAdd.body.data.question._id;

    await request(app)
      .post(`/api/admin/tests/${testId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });

    const startRes = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.data.attempt._id;

    // Student selects incorrect option 'B'
    await request(app)
      .post(`/api/student/attempts/${attemptId}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: qId, selectedOption: 'B' });

    await request(app)
      .post(`/api/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);

    const resultRes = await request(app)
      .get(`/api/student/attempts/${attemptId}/result`)
      .set('Authorization', `Bearer ${student1Token}`);

    expect(resultRes.status).toBe(200);
    expect(resultRes.body.data.revealSolutions).toBe(true);
    const reviewedQ = resultRes.body.data.questions.find((q: { _id: string }) => q._id === qId);
    expect(reviewedQ.questionText).toBe('वह रोज दौड़ता है। इस वाक्य में क्रिया की धातु कौन-सी है?');
    expect(reviewedQ.selectedOption).toBe('B');
    expect(reviewedQ.correctAnswer).toBe('A');
    expect(reviewedQ.explanation).toContain('धातु');
  });

  it('6. Wrong Questions – Day Wise returns only incorrect attempted questions per attempt, supports Hindi, and enforces ownership', async () => {
    const qPdf = await createSamplePdfBuffer('SSC-GD Mock Test 29');
    const uploadRes = await request(app)
      .post('/api/admin/tests/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'SSC-GD Mock Test 29')
      .field('subject', 'General Hindi & GK')
      .field('durationMinutes', '30')
      .field('maxAttempts', '2')
      .attach('pdf', qPdf, 'ssc-gd-29.pdf');

    expect(uploadRes.status).toBe(201);
    const testId = uploadRes.body.data._id;

    // Add 3 questions: Q1 (will be answered wrong), Q2 (will be answered right), Q3 (will be skipped)
    const q1Res = await request(app)
      .post(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 1,
        section: 'Hindi',
        questionText: 'निम्नलिखित में से शुद्ध वर्तनी वाला शब्द कौन-सा है?',
        options: { A: 'कवयित्री', B: 'कवियित्री', C: 'कविइत्री', D: 'कवयीत्री' },
        correctAnswer: 'A',
        language: 'hi'
      });
    const q2Res = await request(app)
      .post(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 2,
        section: 'GK',
        questionText: 'Capital of India?',
        options: { A: 'Mumbai', B: 'New Delhi', C: 'Kolkata', D: 'Chennai' },
        correctAnswer: 'B',
        language: 'en'
      });
    await request(app)
      .post(`/api/admin/tests/${testId}/questions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionNumber: 3,
        section: 'GK',
        questionText: 'Skipped question sample?',
        options: { A: 'One', B: 'Two', C: 'Three', D: 'Four' },
        correctAnswer: 'C',
        language: 'en'
      });

    const q1Id = q1Res.body.data.question._id;
    const q2Id = q2Res.body.data.question._id;

    await request(app)
      .put(`/api/admin/tests/${testId}/config`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        resultReleaseMode: 'immediate',
        revealAnswersAfterSubmit: true,
        maxAttempts: 2
      });

    await request(app)
      .post(`/api/admin/tests/${testId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published', confirmVerified: true });

    // Attempt 1: Q1 wrong ('B'), Q2 correct ('B'), Q3 skipped
    const start1 = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({});
    const attempt1Id = start1.body.data.attempt._id;

    await request(app)
      .post(`/api/student/attempts/${attempt1Id}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: q1Id, selectedOption: 'B' });
    await request(app)
      .post(`/api/student/attempts/${attempt1Id}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: q2Id, selectedOption: 'B' });
    await request(app)
      .post(`/api/student/attempts/${attempt1Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);

    // Attempt 2: Q1 correct ('A'), Q2 correct ('B') -> 0 wrong questions (empty state)
    const start2 = await request(app)
      .post(`/api/student/tests/${testId}/start`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({});
    const attempt2Id = start2.body.data.attempt._id;

    await request(app)
      .post(`/api/student/attempts/${attempt2Id}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: q1Id, selectedOption: 'A' });
    await request(app)
      .post(`/api/student/attempts/${attempt2Id}/response`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ questionId: q2Id, selectedOption: 'B' });
    await request(app)
      .post(`/api/student/attempts/${attempt2Id}/submit`)
      .set('Authorization', `Bearer ${student1Token}`);

    // List day-wise wrong questions for student1
    const listRes = await request(app)
      .get('/api/student/wrong-questions')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(listRes.status).toBe(200);
    const items = listRes.body.data as Array<{ attemptId: string; testTitle: string; wrongCount: number }>;
    const a1Summary = items.find((i) => i.attemptId === attempt1Id);
    const a2Summary = items.find((i) => i.attemptId === attempt2Id);
    expect(a1Summary).toBeDefined();
    expect(a1Summary?.testTitle).toBe('SSC-GD Mock Test 29');
    expect(a1Summary?.wrongCount).toBe(1);
    expect(a2Summary).toBeDefined();
    expect(a2Summary?.wrongCount).toBe(0);

    // Detail for attempt 1: only Q1 (Hindi) should appear
    const detail1Res = await request(app)
      .get(`/api/student/wrong-questions/${attempt1Id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(detail1Res.status).toBe(200);
    expect(detail1Res.body.data.wrongQuestions).toHaveLength(1);
    const wq = detail1Res.body.data.wrongQuestions[0];
    expect(wq.questionNumber).toBe(1);
    expect(wq.questionText).toBe('निम्नलिखित में से शुद्ध वर्तनी वाला शब्द कौन-सा है?');
    expect(wq.options.A).toBe('कवयित्री');
    expect(wq.selectedOption).toBe('B');
    expect(wq.correctAnswer).toBe('A');

    // Detail for attempt 2: empty array
    const detail2Res = await request(app)
      .get(`/api/student/wrong-questions/${attempt2Id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(detail2Res.status).toBe(200);
    expect(detail2Res.body.data.wrongQuestions).toHaveLength(0);

    // Admin cannot access student endpoint
    const adminRes = await request(app)
      .get('/api/student/wrong-questions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(403);
  });
});
