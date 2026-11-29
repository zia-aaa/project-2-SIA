const STORAGE_KEY = 'classfiles_user_v1';

const state = {
  user: null,
  activeTab: 'subjects',
  subjects: [],
  files: {
    ppt: [],
    exercise: []
  },
  filters: {
    pptSubjectId: '',
    pptQuery: '',
    exerciseSubjectId: '',
    exerciseQuery: ''
  }
};

const els = {
  loginView: document.getElementById('login-view'),
  mainView: document.getElementById('main-view'),
  loginForm: document.getElementById('login-form'),
  loginName: document.getElementById('login-name'),
  loginRole: document.getElementById('login-role'),
  quickUserList: document.getElementById('quick-user-list'),
  userBadge: document.getElementById('user-badge'),
  switchUserBtn: document.getElementById('switch-user-btn'),
  statusBanner: document.getElementById('status-banner'),
  addSubjectBtn: document.getElementById('add-subject-btn'),
  subjectsList: document.getElementById('subjects-list'),
  pptList: document.getElementById('ppt-list'),
  exerciseList: document.getElementById('exercise-list'),
  pptSubjectFilter: document.getElementById('ppt-subject-filter'),
  pptSearch: document.getElementById('ppt-search'),
  exerciseSubjectFilter: document.getElementById('exercise-subject-filter'),
  exerciseSearch: document.getElementById('exercise-search'),
  uploadPptBtn: document.getElementById('upload-ppt-btn'),
  uploadExerciseBtn: document.getElementById('upload-exercise-btn'),
  navItems: document.querySelectorAll('.nav-item'),
  tabPanels: {
    subjects: document.getElementById('tab-subjects'),
    ppt: document.getElementById('tab-ppt'),
    exercise: document.getElementById('tab-exercise')
  },
  uploadModal: document.getElementById('upload-modal'),
  uploadModalTitle: document.getElementById('upload-modal-title'),
  uploadForm: document.getElementById('upload-form'),
  uploadCategory: document.getElementById('upload-category'),
  uploadSubject: document.getElementById('upload-subject'),
  uploadFile: document.getElementById('upload-file'),
  uploadHint: document.getElementById('upload-hint'),
  uploadNotes: document.getElementById('upload-notes'),
  uploadSubmitBtn: document.getElementById('upload-submit-btn'),
  subjectModal: document.getElementById('subject-modal'),
  subjectModalTitle: document.getElementById('subject-modal-title'),
  subjectForm: document.getElementById('subject-form'),
  subjectId: document.getElementById('subject-id'),
  subjectCode: document.getElementById('subject-code'),
  subjectTitle: document.getElementById('subject-title'),
  subjectDue: document.getElementById('subject-due'),
  subjectNotes: document.getElementById('subject-notes'),
  previewModal: document.getElementById('preview-modal'),
  previewTitle: document.getElementById('preview-title'),
  previewBody: document.getElementById('preview-body'),
  previewDownloadLink: document.getElementById('preview-download-link')
};

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getFileExt(filename) {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : 'file';
}

function showStatus(message, type = 'success') {
  els.statusBanner.textContent = message;
  els.statusBanner.className = `status-banner ${type}`;
  clearTimeout(showStatus._timer);
  showStatus._timer = setTimeout(() => {
    els.statusBanner.classList.add('hidden');
  }, 4000);
}

async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (state.user) {
    headers.set('x-user-name', state.user.displayName);
    headers.set('x-user-role', state.user.role);
  }
  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function switchTab(tab) {
  state.activeTab = tab;
  els.navItems.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  Object.entries(els.tabPanels).forEach(([key, panel]) => {
    panel.classList.toggle('hidden', key !== tab);
  });
}

async function loadQuickUsers() {
  try {
    const { users } = await apiFetch('/api/users');
    els.quickUserList.innerHTML = '';
    users.forEach((u) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = `${u.displayName} (${u.role === 'teacher' ? 'Teacher' : 'Student'})`;
      btn.addEventListener('click', () => signIn(u.displayName, u.role));
      els.quickUserList.appendChild(btn);
    });
  } catch {
    // Ignore quick list failure on initial offline load
  }
}

async function signIn(displayName, role) {
  try {
    const { user } = await apiFetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName, role })
    });
    state.user = user;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    renderSession();
    await refreshAll();
  } catch (err) {
    alert(err.message);
  }
}

function renderSession() {
  if (!state.user) {
    els.loginView.classList.remove('hidden');
    els.mainView.classList.add('hidden');
    loadQuickUsers();
    return;
  }

  els.loginView.classList.add('hidden');
  els.mainView.classList.remove('hidden');
  const roleLabel = state.user.role === 'teacher' ? 'Teacher' : 'Student';
  els.userBadge.textContent = `${state.user.displayName} • ${roleLabel}`;
  els.addSubjectBtn.classList.toggle('hidden', state.user.role !== 'teacher');
}

async function refreshAll() {
  await loadSubjects();
  await Promise.all([loadFiles('ppt'), loadFiles('exercise')]);
}

async function loadSubjects() {
  const { subjects } = await apiFetch('/api/subjects');
  state.subjects = subjects;
  renderSubjectSelectors();
  renderSubjects();
}

function renderSubjectSelectors() {
  const validIds = new Set(state.subjects.map((s) => String(s.id)));
  if (state.filters.pptSubjectId && !validIds.has(state.filters.pptSubjectId)) {
    state.filters.pptSubjectId = '';
  }
  if (state.filters.exerciseSubjectId && !validIds.has(state.filters.exerciseSubjectId)) {
    state.filters.exerciseSubjectId = '';
  }

  const optionsHtml = [
    '<option value="">All Subjects</option>',
    ...state.subjects.map(
      (s) => `<option value="${s.id}">${escapeHtml(s.code)} - ${escapeHtml(s.title)}</option>`
    )
  ].join('');

  els.pptSubjectFilter.innerHTML = optionsHtml;
  els.pptSubjectFilter.value = state.filters.pptSubjectId;

  els.exerciseSubjectFilter.innerHTML = optionsHtml;
  els.exerciseSubjectFilter.value = state.filters.exerciseSubjectId;

  els.uploadSubject.innerHTML = state.subjects.length
    ? state.subjects
        .map((s) => `<option value="${s.id}">${escapeHtml(s.code)} - ${escapeHtml(s.title)}</option>`)
        .join('')
    : '<option value="">No subjects available</option>';
}

function renderSubjects() {
  if (!state.subjects.length) {
    els.subjectsList.innerHTML = '<div class="empty-state">No subject folders yet.</div>';
    return;
  }

  const isTeacher = state.user?.role === 'teacher';
  els.subjectsList.innerHTML = state.subjects
    .map((s) => {
      const due = s.dueDate ? `Due: ${escapeHtml(formatDate(s.dueDate))}` : 'No due date';
      const notesHtml = s.notes ? `<p class="card-notes">${escapeHtml(s.notes)}</p>` : '';
      const teacherBtns = isTeacher
        ? `
          <button type="button" class="btn btn-secondary btn-sm" data-action="edit-subject" data-id="${s.id}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete-subject" data-id="${s.id}">Delete</button>
        `
        : '';

      return `
        <article class="card">
          <div class="card-top">
            <div>
              <h3 class="card-title">${escapeHtml(s.code)} — ${escapeHtml(s.title)}</h3>
              <p class="card-subtitle">${due} • By ${escapeHtml(s.createdBy)}</p>
            </div>
          </div>
          ${notesHtml}
          <div class="card-meta">
            <span>${Number(s.pptCount || 0)} PPT file(s)</span>
            <span>${Number(s.exerciseCount || 0)} Exercise(s)</span>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-ppt" data-id="${s.id}">Open PPTs</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-exercise" data-id="${s.id}">Open Exercises</button>
            ${teacherBtns}
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadFiles(category) {
  const subjectId = category === 'ppt' ? state.filters.pptSubjectId : state.filters.exerciseSubjectId;
  const query = category === 'ppt' ? state.filters.pptQuery : state.filters.exerciseQuery;

  const params = new URLSearchParams({ category });
  if (subjectId) params.set('subjectId', subjectId);
  if (query) params.set('q', query);

  const { files } = await apiFetch(`/api/files?${params.toString()}`);
  state.files[category] = files;
  renderFiles(category);
}

function canDeleteFile(file) {
  if (!state.user) return false;
  if (state.user.role === 'teacher') return true;
  return file.uploadedBy.toLowerCase() === state.user.displayName.toLowerCase();
}

function renderFiles(category) {
  const container = category === 'ppt' ? els.pptList : els.exerciseList;
  const list = state.files[category];

  if (!list.length) {
    const label = category === 'ppt' ? 'presentation files' : 'exercises';
    container.innerHTML = `<div class="empty-state">No ${label} uploaded yet.</div>`;
    return;
  }

  container.innerHTML = list
    .map((file) => {
      const ext = getFileExt(file.originalName);
      const roleTag = file.uploaderRole === 'teacher' ? 'Teacher' : 'Student';
      const notesHtml = file.notes ? `<p class="card-notes">${escapeHtml(file.notes)}</p>` : '';
      const deleteBtn = canDeleteFile(file)
        ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-file" data-category="${category}" data-id="${file.id}">Delete</button>`
        : '';

      return `
        <article class="card">
          <div class="card-top">
            <div>
              <h3 class="card-title">${escapeHtml(file.originalName)}</h3>
              <p class="card-subtitle">${escapeHtml(file.subjectCode)} — ${escapeHtml(file.subjectTitle)}</p>
            </div>
            <span class="ext-tag">${escapeHtml(ext)}</span>
          </div>
          ${notesHtml}
          <div class="card-meta">
            <span>${escapeHtml(file.uploadedBy)} (${roleTag})</span>
            <span>${formatBytes(file.sizeBytes)}</span>
            <span>${escapeHtml(formatDate(file.createdAt))}</span>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-action="preview-file" data-category="${category}" data-id="${file.id}">Preview</button>
            <a class="btn btn-secondary btn-sm" href="/api/files/${file.id}/download" download>Download</a>
            ${deleteBtn}
          </div>
        </article>
      `;
    })
    .join('');
}

function openUploadModal(category) {
  if (!state.subjects.length) {
    showStatus('Please create a subject folder first before uploading files.', 'error');
    return;
  }
  els.uploadForm.reset();
  els.uploadCategory.value = category;
  if (category === 'ppt') {
    els.uploadModalTitle.textContent = 'Upload Presentation (PPT)';
    els.uploadFile.accept = '.ppt,.pptx,.pdf';
    els.uploadHint.textContent = 'Allowed: .ppt, .pptx, .pdf (max 50 MB)';
    if (state.filters.pptSubjectId) {
      els.uploadSubject.value = state.filters.pptSubjectId;
    }
  } else {
    els.uploadModalTitle.textContent = 'Upload Exercise';
    els.uploadFile.accept = '.pdf,.doc,.docx,.ppt,.pptx,.zip,.txt,.png,.jpg,.jpeg';
    els.uploadHint.textContent = 'Allowed: .pdf, .doc, .docx, .ppt, .pptx, .zip, .txt, .png, .jpg (max 50 MB)';
    if (state.filters.exerciseSubjectId) {
      els.uploadSubject.value = state.filters.exerciseSubjectId;
    }
  }
  openModal('upload-modal');
}

function openSubjectModal(subject = null) {
  els.subjectForm.reset();
  if (subject) {
    els.subjectModalTitle.textContent = 'Edit Subject';
    els.subjectId.value = subject.id;
    els.subjectCode.value = subject.code;
    els.subjectTitle.value = subject.title;
    els.subjectDue.value = subject.dueDate || '';
    els.subjectNotes.value = subject.notes || '';
  } else {
    els.subjectModalTitle.textContent = 'Add Subject';
    els.subjectId.value = '';
  }
  openModal('subject-modal');
}

async function openPreviewModal(file) {
  els.previewTitle.textContent = file.originalName;
  els.previewDownloadLink.href = `/api/files/${file.id}/download`;
  els.previewBody.innerHTML = '<p>Loading preview...</p>';
  openModal('preview-modal');

  const ext = getFileExt(file.originalName);
  const previewUrl = `/api/files/${file.id}/preview`;

  if (file.previewable && ext === 'pdf') {
    els.previewBody.innerHTML = `<iframe class="preview-frame" src="${previewUrl}" title="PDF preview"></iframe>`;
    return;
  }

  if (file.previewable && ['png', 'jpg', 'jpeg'].includes(ext)) {
    els.previewBody.innerHTML = `<img class="preview-image" src="${previewUrl}" alt="${escapeHtml(file.originalName)}">`;
    return;
  }

  if (file.previewable && ext === 'txt') {
    try {
      const response = await fetch(previewUrl);
      const text = await response.text();
      els.previewBody.innerHTML = `<pre class="preview-text">${escapeHtml(text)}</pre>`;
    } catch {
      els.previewBody.innerHTML = '<p>Could not load text preview.</p>';
    }
    return;
  }

  els.previewBody.innerHTML = `
    <table class="meta-table">
      <tr><th>File name</th><td>${escapeHtml(file.originalName)}</td></tr>
      <tr><th>Category</th><td>${file.category === 'ppt' ? 'Presentation (PPT)' : 'Exercise'}</td></tr>
      <tr><th>Subject</th><td>${escapeHtml(file.subjectCode)} — ${escapeHtml(file.subjectTitle)}</td></tr>
      <tr><th>Size</th><td>${formatBytes(file.sizeBytes)}</td></tr>
      <tr><th>Uploaded by</th><td>${escapeHtml(file.uploadedBy)} (${escapeHtml(file.uploaderRole)})</td></tr>
      <tr><th>Date</th><td>${escapeHtml(formatDate(file.createdAt))}</td></tr>
      <tr><th>Notes</th><td>${escapeHtml(file.notes || 'None')}</td></tr>
    </table>
    <p class="preview-note">
      Office and archive files (.ppt, .pptx, .docx, .zip) cannot render directly inside mobile browsers offline.
      Tap <strong>Download File</strong> below to open it with your presentation or document viewer.
    </p>
  `;
}

// Event Wiring
els.loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  signIn(els.loginName.value, els.loginRole.value);
});

els.switchUserBtn.addEventListener('click', () => {
  state.user = null;
  localStorage.removeItem(STORAGE_KEY);
  renderSession();
});

els.navItems.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

els.addSubjectBtn.addEventListener('click', () => openSubjectModal());
els.uploadPptBtn.addEventListener('click', () => openUploadModal('ppt'));
els.uploadExerciseBtn.addEventListener('click', () => openUploadModal('exercise'));

els.pptSubjectFilter.addEventListener('change', (e) => {
  state.filters.pptSubjectId = e.target.value;
  loadFiles('ppt');
});

els.pptSearch.addEventListener('input', (e) => {
  state.filters.pptQuery = e.target.value;
  loadFiles('ppt');
});

els.exerciseSubjectFilter.addEventListener('change', (e) => {
  state.filters.exerciseSubjectId = e.target.value;
  loadFiles('exercise');
});

els.exerciseSearch.addEventListener('input', (e) => {
  state.filters.exerciseQuery = e.target.value;
  loadFiles('exercise');
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

els.subjectForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.subjectId.value;
  const payload = {
    code: els.subjectCode.value,
    title: els.subjectTitle.value,
    dueDate: els.subjectDue.value,
    notes: els.subjectNotes.value
  };

  try {
    if (id) {
      await apiFetch(`/api/subjects/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      showStatus('Subject updated.');
    } else {
      await apiFetch('/api/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      showStatus('Subject created.');
    }
    closeModal('subject-modal');
    await refreshAll();
  } catch (err) {
    showStatus(err.message, 'error');
  }
});

els.uploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = els.uploadFile.files[0];
  if (!file) return;

  const formData = new FormData();
  formData.append('category', els.uploadCategory.value);
  formData.append('subjectId', els.uploadSubject.value);
  formData.append('notes', els.uploadNotes.value);
  formData.append('file', file);

  els.uploadSubmitBtn.disabled = true;
  els.uploadSubmitBtn.textContent = 'Uploading...';

  try {
    await apiFetch('/api/files/upload', {
      method: 'POST',
      body: formData
    });
    closeModal('upload-modal');
    showStatus('File uploaded successfully.');
    await refreshAll();
  } catch (err) {
    showStatus(err.message, 'error');
  } finally {
    els.uploadSubmitBtn.disabled = false;
    els.uploadSubmitBtn.textContent = 'Upload';
  }
});

els.subjectsList.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const action = btn.dataset.action;

  if (action === 'open-ppt') {
    state.filters.pptSubjectId = String(id);
    els.pptSubjectFilter.value = String(id);
    switchTab('ppt');
    loadFiles('ppt');
    return;
  }

  if (action === 'open-exercise') {
    state.filters.exerciseSubjectId = String(id);
    els.exerciseSubjectFilter.value = String(id);
    switchTab('exercise');
    loadFiles('exercise');
    return;
  }

  if (action === 'edit-subject') {
    const subject = state.subjects.find((s) => s.id === id);
    if (subject) openSubjectModal(subject);
    return;
  }

  if (action === 'delete-subject') {
    if (!confirm('Delete this subject and all files inside it?')) return;
    try {
      await apiFetch(`/api/subjects/${id}`, { method: 'DELETE' });
      showStatus('Subject deleted.');
      await refreshAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }
});

async function handleFileListAction(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const category = btn.dataset.category;
  const action = btn.dataset.action;
  const file = state.files[category]?.find((f) => f.id === id);
  if (!file) return;

  if (action === 'preview-file') {
    openPreviewModal(file);
    return;
  }

  if (action === 'delete-file') {
    if (!confirm(`Delete "${file.originalName}"?`)) return;
    try {
      await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
      showStatus('File deleted.');
      await refreshAll();
    } catch (err) {
      showStatus(err.message, 'error');
    }
  }
}

els.pptList.addEventListener('click', handleFileListAction);
els.exerciseList.addEventListener('click', handleFileListAction);

// Service Worker registration
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Initial boot
(function init() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      state.user = JSON.parse(saved);
    }
  } catch {
    state.user = null;
  }
  renderSession();
  if (state.user) {
    refreshAll().catch((err) => showStatus(err.message, 'error'));
  }
})();
