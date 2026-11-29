import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  createFileRecord,
  createSubject,
  deleteFileRecord,
  deleteSubject,
  getFileById,
  getSubjectById,
  initDatabase,
  listFiles,
  listSubjects,
  listUsers,
  updateSubject,
  upsertUser
} from './db.js';

const PPT_EXTENSIONS = new Set(['.ppt', '.pptx', '.pdf']);
const EXERCISE_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.zip',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg'
]);
const PREVIEWABLE_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.txt']);
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

function isPreviewable(filename) {
  return PREVIEWABLE_EXTENSIONS.has(path.extname(filename || '').toLowerCase());
}

function formatFileResponse(file) {
  return {
    ...file,
    previewable: isPreviewable(file.originalName)
  };
}

function safeUnlink(filePath) {
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function resolveStoredFilePath(uploadsDir, category, storedName) {
  const subFolder = category === 'ppt' ? 'ppt' : 'exercises';
  const baseDir = path.resolve(uploadsDir, subFolder);
  const fullPath = path.resolve(baseDir, path.basename(storedName));
  if (!fullPath.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid file path');
  }
  return fullPath;
}

/**
 * Create and configure the Express application.
 */
export function createApp({ dbPath, uploadsDir, publicDir }) {
  const db = initDatabase(dbPath);
  const tmpDir = path.join(uploadsDir, 'tmp');
  const pptDir = path.join(uploadsDir, 'ppt');
  const exerciseDir = path.join(uploadsDir, 'exercises');

  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(pptDir, { recursive: true });
  fs.mkdirSync(exerciseDir, { recursive: true });

  const upload = multer({
    dest: tmpDir,
    limits: { fileSize: MAX_FILE_SIZE }
  });

  const app = express();
  app.use(express.json());
  app.use(express.static(publicDir));

  function getRequestUser(req) {
    const rawName = req.header('x-user-name') || '';
    const rawRole = req.header('x-user-role') || '';
    const displayName = rawName.trim().slice(0, 60);
    const role = rawRole === 'teacher' || rawRole === 'student' ? rawRole : '';
    if (!displayName || !role) {
      return null;
    }
    return { displayName, role };
  }

  function requireUser(req, res, next) {
    const user = getRequestUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Please sign in first.' });
    }
    req.user = user;
    next();
  }

  function requireTeacher(req, res, next) {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ error: 'Only teachers can perform this action.' });
    }
    next();
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/users', (_req, res) => {
    res.json({ users: listUsers(db) });
  });

  app.post('/api/login', (req, res) => {
    const displayName = String(req.body?.displayName || '').trim();
    const role = req.body?.role;

    if (!displayName) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    if (role !== 'teacher' && role !== 'student') {
      return res.status(400).json({ error: 'Role must be teacher or student.' });
    }

    const user = upsertUser(db, displayName, role);
    res.json({ user });
  });

  app.get('/api/subjects', (_req, res) => {
    res.json({ subjects: listSubjects(db) });
  });

  app.post('/api/subjects', requireUser, requireTeacher, (req, res) => {
    const code = String(req.body?.code || '').trim().slice(0, 30);
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const dueDate = String(req.body?.dueDate || '').trim().slice(0, 30);
    const notes = String(req.body?.notes || '').trim().slice(0, 500);

    if (!code || !title) {
      return res.status(400).json({ error: 'Subject code and title are required.' });
    }

    const subject = createSubject(db, {
      code,
      title,
      dueDate,
      notes,
      createdBy: req.user.displayName
    });
    res.status(201).json({ subject });
  });

  app.put('/api/subjects/:id', requireUser, requireTeacher, (req, res) => {
    const id = Number(req.params.id);
    const existing = getSubjectById(db, id);
    if (!existing) {
      return res.status(404).json({ error: 'Subject not found.' });
    }

    const code = String(req.body?.code || '').trim().slice(0, 30);
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const dueDate = String(req.body?.dueDate || '').trim().slice(0, 30);
    const notes = String(req.body?.notes || '').trim().slice(0, 500);

    if (!code || !title) {
      return res.status(400).json({ error: 'Subject code and title are required.' });
    }

    const subject = updateSubject(db, id, { code, title, dueDate, notes });
    res.json({ subject });
  });

  app.delete('/api/subjects/:id', requireUser, requireTeacher, (req, res) => {
    const id = Number(req.params.id);
    const { deleted, files } = deleteSubject(db, id);
    if (!deleted) {
      return res.status(404).json({ error: 'Subject not found.' });
    }

    for (const file of files) {
      try {
        safeUnlink(resolveStoredFilePath(uploadsDir, file.category, file.storedName));
      } catch {
        // Ignore missing or invalid leftover path during cleanup
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/files', (req, res) => {
    const category = req.query.category;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const query = req.query.q ? String(req.query.q).trim() : '';

    const files = listFiles(db, { category, subjectId, query }).map(formatFileResponse);
    res.json({ files });
  });

  app.post('/api/files/upload', requireUser, upload.single('file'), (req, res) => {
    const uploadedTemp = req.file;
    if (!uploadedTemp) {
      return res.status(400).json({ error: 'Please select a file to upload.' });
    }

    const category = req.body?.category;
    const subjectId = Number(req.body?.subjectId);
    const notes = String(req.body?.notes || '').trim().slice(0, 400);

    if (category !== 'ppt' && category !== 'exercise') {
      safeUnlink(uploadedTemp.path);
      return res.status(400).json({ error: 'Category must be ppt or exercise.' });
    }

    const subject = getSubjectById(db, subjectId);
    if (!subject) {
      safeUnlink(uploadedTemp.path);
      return res.status(400).json({ error: 'Please choose a valid subject folder.' });
    }

    const ext = path.extname(uploadedTemp.originalname || '').toLowerCase();
    const allowedSet = category === 'ppt' ? PPT_EXTENSIONS : EXERCISE_EXTENSIONS;
    if (!allowedSet.has(ext)) {
      safeUnlink(uploadedTemp.path);
      const allowedList = Array.from(allowedSet).join(', ');
      return res.status(400).json({
        error: `Unsupported file type "${ext || 'unknown'}". Allowed: ${allowedList}`
      });
    }

    const storedName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    const destination = resolveStoredFilePath(uploadsDir, category, storedName);
    fs.renameSync(uploadedTemp.path, destination);

    const record = createFileRecord(db, {
      subjectId,
      category,
      originalName: path.basename(uploadedTemp.originalname),
      storedName,
      mimeType: uploadedTemp.mimetype || 'application/octet-stream',
      sizeBytes: uploadedTemp.size,
      uploadedBy: req.user.displayName,
      uploaderRole: req.user.role,
      notes
    });

    res.status(201).json({ file: formatFileResponse(record) });
  });

  app.get('/api/files/:id/download', (req, res) => {
    const file = getFileById(db, Number(req.params.id));
    if (!file) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const filePath = resolveStoredFilePath(uploadsDir, file.category, file.storedName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File is missing from storage.' });
    }

    res.download(filePath, file.originalName);
  });

  app.get('/api/files/:id/preview', (req, res) => {
    const file = getFileById(db, Number(req.params.id));
    if (!file) {
      return res.status(404).json({ error: 'File not found.' });
    }

    if (!isPreviewable(file.originalName)) {
      return res.status(415).json({
        error: 'Inline preview is only available for PDF, image, and text files. Please download this file to open it.'
      });
    }

    const filePath = resolveStoredFilePath(uploadsDir, file.category, file.storedName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File is missing from storage.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.originalName)}"`);
    fs.createReadStream(filePath).pipe(res);
  });

  app.delete('/api/files/:id', requireUser, (req, res) => {
    const id = Number(req.params.id);
    const file = getFileById(db, id);
    if (!file) {
      return res.status(404).json({ error: 'File not found.' });
    }

    const isOwner = file.uploadedBy.toLowerCase() === req.user.displayName.toLowerCase();
    if (req.user.role !== 'teacher' && !isOwner) {
      return res.status(403).json({ error: 'You can only delete files you uploaded.' });
    }

    deleteFileRecord(db, id);
    try {
      safeUnlink(resolveStoredFilePath(uploadsDir, file.category, file.storedName));
    } catch {
      // Ignore cleanup error if already removed
    }
    res.json({ ok: true });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File exceeds the 50 MB size limit.' });
      }
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  app.closeDb = () => db.close();
  return app;
}
