import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Initialize SQLite database, schema tables, and initial seed records.
 * Uses Node's built-in node:sqlite DatabaseSync.
 */
export function initDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('teacher', 'student')),
      created_at TEXT NOT NULL,
      UNIQUE(username, role)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      due_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('ppt', 'exercise')),
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by TEXT NOT NULL,
      uploader_role TEXT NOT NULL CHECK(uploader_role IN ('teacher', 'student')),
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db) {
  const now = new Date().toISOString();
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;

  if (userCount === 0) {
    const insertUser = db.prepare(
      'INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)'
    );
    insertUser.run('teacher 1', 'Teacher 1', 'teacher', now);
    insertUser.run('student 1', 'Student 1', 'student', now);
  }

  const subjectCount = db.prepare('SELECT COUNT(*) AS count FROM subjects').get().count;
  if (subjectCount === 0) {
    const insertSubject = db.prepare(
      'INSERT INTO subjects (code, title, due_date, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertSubject.run(
      'IT 201',
      'Mobile App Development',
      '2026-11-30',
      'Project no 2: Mobile app for storage of presentation files (PPT) and exercises (100 points).',
      'Teacher 1',
      now
    );
    insertSubject.run(
      'CS 102',
      'Systems Integration',
      '2026-12-05',
      'Weekly lecture slides and laboratory exercises.',
      'Teacher 1',
      now
    );
  }
}

export function upsertUser(db, displayName, role) {
  const cleanName = String(displayName || '').trim().slice(0, 60);
  const normalized = cleanName.toLowerCase();
  const existing = db
    .prepare('SELECT id, username, display_name AS displayName, role FROM users WHERE username = ? AND role = ?')
    .get(normalized, role);

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const result = db
    .prepare('INSERT INTO users (username, display_name, role, created_at) VALUES (?, ?, ?, ?)')
    .run(normalized, cleanName, role, now);

  return {
    id: Number(result.lastInsertRowid),
    username: normalized,
    displayName: cleanName,
    role
  };
}

export function listUsers(db) {
  return db
    .prepare('SELECT id, display_name AS displayName, role FROM users ORDER BY role DESC, id ASC')
    .all();
}

export function listSubjects(db) {
  return db
    .prepare(`
      SELECT
        s.id,
        s.code,
        s.title,
        s.due_date AS dueDate,
        s.notes,
        s.created_by AS createdBy,
        s.created_at AS createdAt,
        SUM(CASE WHEN f.category = 'ppt' THEN 1 ELSE 0 END) AS pptCount,
        SUM(CASE WHEN f.category = 'exercise' THEN 1 ELSE 0 END) AS exerciseCount
      FROM subjects s
      LEFT JOIN files f ON f.subject_id = s.id
      GROUP BY s.id
      ORDER BY s.id DESC
    `)
    .all();
}

export function getSubjectById(db, id) {
  return db
    .prepare(
      'SELECT id, code, title, due_date AS dueDate, notes, created_by AS createdBy, created_at AS createdAt FROM subjects WHERE id = ?'
    )
    .get(id);
}

export function createSubject(db, { code, title, dueDate, notes, createdBy }) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO subjects (code, title, due_date, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(code, title, dueDate || '', notes || '', createdBy, now);
  return getSubjectById(db, Number(result.lastInsertRowid));
}

export function updateSubject(db, id, { code, title, dueDate, notes }) {
  db.prepare('UPDATE subjects SET code = ?, title = ?, due_date = ?, notes = ? WHERE id = ?').run(
    code,
    title,
    dueDate || '',
    notes || '',
    id
  );
  return getSubjectById(db, id);
}

export function deleteSubject(db, id) {
  const files = db.prepare('SELECT id, category, stored_name AS storedName FROM files WHERE subject_id = ?').all(id);
  const result = db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  return { deleted: result.changes > 0, files };
}

export function listFiles(db, { category, subjectId, query }) {
  const conditions = [];
  const params = [];

  if (category === 'ppt' || category === 'exercise') {
    conditions.push('f.category = ?');
    params.push(category);
  }
  if (subjectId) {
    conditions.push('f.subject_id = ?');
    params.push(Number(subjectId));
  }
  if (query) {
    conditions.push('(LOWER(f.original_name) LIKE ? OR LOWER(f.notes) LIKE ? OR LOWER(f.uploaded_by) LIKE ?)');
    const like = `%${String(query).toLowerCase()}%`;
    params.push(like, like, like);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(`
      SELECT
        f.id,
        f.subject_id AS subjectId,
        s.code AS subjectCode,
        s.title AS subjectTitle,
        f.category,
        f.original_name AS originalName,
        f.stored_name AS storedName,
        f.mime_type AS mimeType,
        f.size_bytes AS sizeBytes,
        f.uploaded_by AS uploadedBy,
        f.uploader_role AS uploaderRole,
        f.notes,
        f.created_at AS createdAt
      FROM files f
      JOIN subjects s ON s.id = f.subject_id
      ${whereClause}
      ORDER BY f.id DESC
    `)
    .all(...params);
}

export function getFileById(db, id) {
  return db
    .prepare(`
      SELECT
        f.id,
        f.subject_id AS subjectId,
        s.code AS subjectCode,
        s.title AS subjectTitle,
        f.category,
        f.original_name AS originalName,
        f.stored_name AS storedName,
        f.mime_type AS mimeType,
        f.size_bytes AS sizeBytes,
        f.uploaded_by AS uploadedBy,
        f.uploader_role AS uploaderRole,
        f.notes,
        f.created_at AS createdAt
      FROM files f
      JOIN subjects s ON s.id = f.subject_id
      WHERE f.id = ?
    `)
    .get(id);
}

export function createFileRecord(db, fileData) {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO files (
        subject_id, category, original_name, stored_name,
        mime_type, size_bytes, uploaded_by, uploader_role, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      fileData.subjectId,
      fileData.category,
      fileData.originalName,
      fileData.storedName,
      fileData.mimeType,
      fileData.sizeBytes,
      fileData.uploadedBy,
      fileData.uploaderRole,
      fileData.notes || '',
      now
    );

  return getFileById(db, Number(result.lastInsertRowid));
}

export function deleteFileRecord(db, id) {
  const result = db.prepare('DELETE FROM files WHERE id = ?').run(id);
  return result.changes > 0;
}
