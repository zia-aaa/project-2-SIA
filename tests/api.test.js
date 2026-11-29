import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

describe('ClassFiles LMS API', () => {
  let tempRoot;
  let uploadsDir;
  let app;
  let server;
  let baseUrl;

  before(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-test-'));
    uploadsDir = path.join(tempRoot, 'uploads');
    app = createApp({
      dbPath: path.join(tempRoot, 'lms.db'),
      uploadsDir,
      publicDir
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (app) {
      app.closeDb();
    }
    if (tempRoot && fs.existsSync(tempRoot)) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('logs in teacher and student users', async () => {
    const teacherRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Teacher 1', role: 'teacher' })
    });
    assert.equal(teacherRes.status, 200);
    const teacherJson = await teacherRes.json();
    assert.equal(teacherJson.user.role, 'teacher');

    const studentRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Maria Clara', role: 'student' })
    });
    assert.equal(studentRes.status, 200);
    const studentJson = await studentRes.json();
    assert.equal(studentJson.user.role, 'student');
  });

  it('allows teacher to manage subjects and blocks students from creating subjects', async () => {
    const studentCreate = await fetch(`${baseUrl}/api/subjects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-name': 'Maria Clara',
        'x-user-role': 'student'
      },
      body: JSON.stringify({ code: 'IT 999', title: 'Unauthorized' })
    });
    assert.equal(studentCreate.status, 403);

    const teacherCreate = await fetch(`${baseUrl}/api/subjects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-name': 'Teacher 1',
        'x-user-role': 'teacher'
      },
      body: JSON.stringify({
        code: 'IT 305',
        title: 'Web & Mobile Systems',
        dueDate: '2026-12-01',
        notes: 'Project no 2 submissions'
      })
    });
    assert.equal(teacherCreate.status, 201);
    const { subject } = await teacherCreate.json();
    assert.equal(subject.code, 'IT 305');

    const updateRes = await fetch(`${baseUrl}/api/subjects/${subject.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-user-name': 'Teacher 1',
        'x-user-role': 'teacher'
      },
      body: JSON.stringify({
        code: 'IT 305',
        title: 'Web & Mobile Systems (Updated)',
        dueDate: '2026-12-02',
        notes: 'Updated notes'
      })
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.subject.title, 'Web & Mobile Systems (Updated)');
  });

  it('uploads, filters, previews, downloads, and enforces delete permissions on PPT & exercise files', async () => {
    const subjectsRes = await fetch(`${baseUrl}/api/subjects`);
    const { subjects } = await subjectsRes.json();
    const subjectId = subjects[0].id;

    // Reject invalid extension for PPT
    const badForm = new FormData();
    badForm.append('category', 'ppt');
    badForm.append('subjectId', String(subjectId));
    badForm.append('file', new Blob(['plain text'], { type: 'text/plain' }), 'notes.txt');

    const badUpload = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: { 'x-user-name': 'Teacher 1', 'x-user-role': 'teacher' },
      body: badForm
    });
    assert.equal(badUpload.status, 400);

    // Upload valid PPTX by teacher
    const pptForm = new FormData();
    pptForm.append('category', 'ppt');
    pptForm.append('subjectId', String(subjectId));
    pptForm.append('notes', 'Week 5 lecture deck');
    pptForm.append(
      'file',
      new Blob(['dummy-pptx-bytes'], {
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      }),
      'lecture-5.pptx'
    );

    const pptUpload = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: { 'x-user-name': 'Teacher 1', 'x-user-role': 'teacher' },
      body: pptForm
    });
    assert.equal(pptUpload.status, 201);
    const { file: pptFile } = await pptUpload.json();
    assert.equal(pptFile.category, 'ppt');
    assert.equal(pptFile.previewable, false);

    // Upload valid exercise (.txt) by student
    const exForm = new FormData();
    exForm.append('category', 'exercise');
    exForm.append('subjectId', String(subjectId));
    exForm.append('notes', 'Exercise 1 answer');
    exForm.append('file', new Blob(['Exercise solution text'], { type: 'text/plain' }), 'exercise-1.txt');

    const exUpload = await fetch(`${baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: { 'x-user-name': 'Maria Clara', 'x-user-role': 'student' },
      body: exForm
    });
    assert.equal(exUpload.status, 201);
    const { file: exFile } = await exUpload.json();
    assert.equal(exFile.category, 'exercise');
    assert.equal(exFile.previewable, true);

    // Filter by category and query
    const pptListRes = await fetch(`${baseUrl}/api/files?category=ppt&subjectId=${subjectId}&q=lecture`);
    const pptList = await pptListRes.json();
    assert.equal(pptList.files.length, 1);
    assert.equal(pptList.files[0].originalName, 'lecture-5.pptx');

    // Preview behavior
    const pptPreview = await fetch(`${baseUrl}/api/files/${pptFile.id}/preview`);
    assert.equal(pptPreview.status, 415);

    const exPreview = await fetch(`${baseUrl}/api/files/${exFile.id}/preview`);
    assert.equal(exPreview.status, 200);
    assert.equal(await exPreview.text(), 'Exercise solution text');

    // Download behavior
    const pptDownload = await fetch(`${baseUrl}/api/files/${pptFile.id}/download`);
    assert.equal(pptDownload.status, 200);
    assert.equal(await pptDownload.text(), 'dummy-pptx-bytes');

    // Student cannot delete teacher's PPT
    const forbiddenDelete = await fetch(`${baseUrl}/api/files/${pptFile.id}`, {
      method: 'DELETE',
      headers: { 'x-user-name': 'Maria Clara', 'x-user-role': 'student' }
    });
    assert.equal(forbiddenDelete.status, 403);

    // Student can delete their own exercise
    const ownDelete = await fetch(`${baseUrl}/api/files/${exFile.id}`, {
      method: 'DELETE',
      headers: { 'x-user-name': 'Maria Clara', 'x-user-role': 'student' }
    });
    assert.equal(ownDelete.status, 200);

    // Teacher deletes subject and cleans up stored PPT on disk
    const storedPath = path.join(uploadsDir, 'ppt', pptFile.storedName);
    assert.equal(fs.existsSync(storedPath), true);

    const deleteSubjectRes = await fetch(`${baseUrl}/api/subjects/${subjectId}`, {
      method: 'DELETE',
      headers: { 'x-user-name': 'Teacher 1', 'x-user-role': 'teacher' }
    });
    assert.equal(deleteSubjectRes.status, 200);
    assert.equal(fs.existsSync(storedPath), false);
  });
});
