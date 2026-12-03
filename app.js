import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getDatabase,
  ref,
  push,
  set,
  update,
  remove,
  onValue,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

// ==========================================
// 1. KONFIGURASI FIREBASE REALTIME DATABASE
// ==========================================
const firebaseConfig = {
  apiKey: 'ISI_API_KEY_FIREBASE_ANDA',
  authDomain: 'ISI_AUTH_DOMAIN_FIREBASE_ANDA',
  databaseURL: 'https://ISI_NAMA_PROYEK_ANDA-default-rtdb.firebaseio.com',
  projectId: 'ISI_PROJECT_ID_FIREBASE_ANDA',
  storageBucket: 'ISI_STORAGE_BUCKET_FIREBASE_ANDA',
  messagingSenderId: 'ISI_MESSAGING_SENDER_ID_FIREBASE_ANDA',
  appId: 'ISI_APP_ID_FIREBASE_ANDA'
};

const DB_PATH = 'projects';

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// ==========================================
// 2. STATE APLIKASI
// ==========================================
let projects = [];
let currentFilter = 'all';
let pendingImportRows = [];
let activePhotoProjectId = null;
let tempBeforeBase64 = '';
let tempAfterBase64 = '';
let modalBeforeBase64 = '';
let modalAfterBase64 = '';
let currentPdfBlob = null;
let currentPdfFilename = 'laporan-cleaning.pdf';
let currentPdfProject = null;
let toastTimer = null;

// ==========================================
// 3. UTILITAS UMUM & TOAST
// ==========================================
function showToast(message, type = 'default') {
  const toast = document.getElementById('toastBox');
  if (!toast) return;

  toast.className = 'toast';
  if (type === 'ok') toast.classList.add('ok');
  if (type === 'err') toast.classList.add('err');

  const iconId =
    type === 'ok' ? 'i-check-circle' : type === 'err' ? 'i-x-circle' : 'i-info';

  toast.innerHTML = `<svg aria-hidden="true"><use href="#${iconId}"/></svg><span>${escapeHTML(message)}</span>`;
  toast.classList.add('show');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

function escapeHTML(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getNowTimeStr() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDateID(dateStr) {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getProjectStatus(p) {
  const hasBothPhotos = Boolean(p.beforePhoto && p.afterPhoto);
  if (p.status === 'done' || hasBothPhotos) {
    return {
      key: 'done',
      label: 'Selesai',
      cardClass: 'status-done',
      badgeClass: 'bg-done'
    };
  }

  const today = getTodayStr();
  if (!p.date) {
    return {
      key: 'scheduled',
      label: 'Terjadwal',
      cardClass: 'status-scheduled',
      badgeClass: 'bg-scheduled'
    };
  }

  if (p.date < today) {
    return {
      key: 'overdue',
      label: 'Overdue',
      cardClass: 'status-overdue',
      badgeClass: 'bg-overdue'
    };
  }

  if (p.date === today) {
    return {
      key: 'today',
      label: 'Hari Ini',
      cardClass: 'status-today',
      badgeClass: 'bg-today'
    };
  }

  return {
    key: 'scheduled',
    label: 'Terjadwal',
    cardClass: 'status-scheduled',
    badgeClass: 'bg-scheduled'
  };
}

function getTypeBadgeClass(type = '') {
  if (type.toLowerCase().includes('daily')) return 'bg-daily';
  if (type.toLowerCase().includes('weekly')) return 'bg-weekly';
  if (type.toLowerCase().includes('monthly')) return 'bg-monthly';
  return 'bg-scheduled';
}

// ==========================================
// 4. KOMPRESI GAMBAR KE BASE64
// ==========================================
function compressImageFile(file, maxWidth = 850, quality = 0.68) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('File harus berupa gambar'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Gagal memuat gambar'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const base64 = canvas.toDataURL('image/jpeg', quality);
        resolve(base64);
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ==========================================
// 5. NAVIGASI TAB & FILTER
// ==========================================
window.switchTab = function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((tabBtn) => {
    const isActive = tabBtn.dataset.tab === tabName;
    tabBtn.classList.toggle('active', isActive);
    tabBtn.setAttribute('aria-selected', String(isActive));
  });

  document.querySelectorAll('.view').forEach((viewEl) => {
    viewEl.classList.toggle('active', viewEl.id === `view-${tabName}`);
  });

  if (tabName === 'files') {
    renderStatsDetail();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.setFilter = function setFilter(filterKey, el) {
  currentFilter = filterKey;
  document.querySelectorAll('.filter-scroll .chip').forEach((chip) => {
    chip.classList.remove('active');
  });
  if (el) el.classList.add('active');
  renderProjects();
};

// ==========================================
// 6. REAL-TIME DATABASE LISTENER & RENDER
// ==========================================
function initRealtimeProjects() {
  const projectsRef = ref(db, DB_PATH);

  onValue(
    projectsRef,
    (snapshot) => {
      const raw = snapshot.val() || {};
      projects = Object.entries(raw)
        .map(([id, value]) => ({
          id,
          ...(value && typeof value === 'object' ? value : {})
        }))
        .sort((a, b) => {
          const dA = `${a.date || ''} ${a.time || ''}`;
          const dB = `${b.date || ''} ${b.time || ''}`;
          return dA.localeCompare(dB);
        });

      renderAll();
    },
    (error) => {
      console.error('Error Realtime Database:', error);
      showToast('Gagal memuat data dari Realtime Database', 'err');
      const listEl = document.getElementById('project-list');
      if (listEl) {
        listEl.innerHTML = `
          <div class="alert alert-err">
            <svg aria-hidden="true"><use href="#i-x-circle"/></svg>
            <div>Tidak dapat terhubung ke Realtime Database. Periksa <strong>databaseURL</strong> dan <strong>Rules</strong> di Firebase.</div>
          </div>
        `;
      }
    }
  );
}

function renderAll() {
  renderStats();
  renderProjects();
  renderStatsDetail();
}

function renderStats() {
  const today = getTodayStr();
  const total = projects.length;
  const todayCount = projects.filter((p) => p.date === today).length;
  const doneCount = projects.filter((p) => getProjectStatus(p).key === 'done').length;
  const overdueCount = projects.filter((p) => getProjectStatus(p).key === 'overdue').length;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setText('stat-total', total);
  setText('stat-today', todayCount);
  setText('stat-done', doneCount);
  setText('stat-overdue', overdueCount);

  const pill = document.getElementById('headerPill');
  if (pill) {
    pill.textContent = `${total} Proyek`;
    pill.classList.toggle('warn', overdueCount > 0);
  }
}

function renderStatsDetail() {
  const detailEl = document.getElementById('stats-detail');
  if (!detailEl) return;

  const total = projects.length;
  const done = projects.filter((p) => getProjectStatus(p).key === 'done').length;
  const pending = total - done;
  const withPhotos = projects.filter((p) => p.beforePhoto || p.afterPhoto).length;
  const daily = projects.filter((p) => p.type === 'Daily Cleaning').length;
  const weekly = projects.filter((p) => p.type === 'Weekly Cleaning').length;
  const monthly = projects.filter((p) => p.type === 'Monthly Cleaning').length;

  detailEl.innerHTML = `
    <div><strong>Total Proyek:</strong> ${total}</div>
    <div><strong>Selesai:</strong> ${done} &bull; <strong>Belum Selesai:</strong> ${pending}</div>
    <div><strong>Memiliki Foto:</strong> ${withPhotos} proyek</div>
    <div><strong>Jenis:</strong> Daily (${daily}), Weekly (${weekly}), Monthly (${monthly})</div>
  `;
}

function getFilteredProjects() {
  const today = getTodayStr();

  return projects.filter((p) => {
    const st = getProjectStatus(p);
    if (currentFilter === 'all') return true;
    if (currentFilter === 'today') return p.date === today;
    if (currentFilter === 'overdue') return st.key === 'overdue';
    if (currentFilter === 'pending') return st.key !== 'done';
    if (currentFilter === 'done') return st.key === 'done';
    return p.type === currentFilter;
  });
}

function renderProjects() {
  const listEl = document.getElementById('project-list');
  if (!listEl) return;

  const filtered = getFilteredProjects();
  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty">
        <svg aria-hidden="true"><use href="#i-broom"/></svg>
        <p>Belum ada proyek pada filter ini.<br>Tekan tab <strong>Tambah</strong> atau <strong>Import</strong> untuk membuat jadwal.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((p) => {
      const st = getProjectStatus(p);
      const typeClass = getTypeBadgeClass(p.type);
      const hasBefore = Boolean(p.beforePhoto);
      const hasAfter = Boolean(p.afterPhoto);

      return `
        <article class="card ${st.cardClass}">
          <div class="card-header">
            <div>
              <h2 class="card-title">${escapeHTML(p.name || '-')}</h2>
              <span class="badge ${typeClass}">${escapeHTML(p.type || 'Cleaning')}</span>
              <span class="badge ${st.badgeClass}">${escapeHTML(st.label)}</span>
            </div>
            <button type="button" class="btn btn-delete" onclick="hapusProyek('${escapeHTML(p.id)}')" aria-label="Hapus proyek">
              <svg aria-hidden="true"><use href="#i-trash"/></svg>
            </button>
          </div>

          <div class="card-info">
            <div><svg class="icon-sm" aria-hidden="true"><use href="#i-calendar"/></svg><strong>Jadwal:</strong> ${escapeHTML(formatDateID(p.date))}${p.time ? ` • ${escapeHTML(p.time)}` : ''}</div>
            <div><svg class="icon-sm" aria-hidden="true"><use href="#i-user"/></svg><strong>Petugas:</strong> ${escapeHTML(p.worker || '-')}</div>
            ${p.notes ? `<div style="margin-top:4px"><strong>Catatan:</strong> ${escapeHTML(p.notes)}</div>` : ''}
          </div>

          ${
            hasBefore || hasAfter
              ? `
            <div class="photos-wrap">
              <div class="photo-item">
                <span>Before</span>
                ${
                  hasBefore
                    ? `<img src="${p.beforePhoto}" alt="Foto Before ${escapeHTML(p.name || '')}" onclick="lihatFoto('${escapeHTML(p.id)}', 'before')">`
                    : `<div style="height:110px;border-radius:8px;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:.75rem;color:var(--muted)">Belum ada</div>`
                }
              </div>
              <div class="photo-item">
                <span>After</span>
                ${
                  hasAfter
                    ? `<img src="${p.afterPhoto}" alt="Foto After ${escapeHTML(p.name || '')}" onclick="lihatFoto('${escapeHTML(p.id)}', 'after')">`
                    : `<div style="height:110px;border-radius:8px;border:1px dashed var(--border);display:flex;align-items:center;justify-content:center;font-size:.75rem;color:var(--muted)">Belum ada</div>`
                }
              </div>
            </div>
          `
              : ''
          }

          <button type="button" class="btn btn-outline" onclick="bukaModalFoto('${escapeHTML(p.id)}')">
            <svg aria-hidden="true"><use href="#i-camera"/></svg> ${hasBefore && hasAfter ? 'Ubah Foto Before/After' : 'Lengkapi Foto'}
          </button>

          <div class="btn-row btn-row-card">
            <button type="button" class="btn btn-pdf" onclick="bukaPreviewPDF('${escapeHTML(p.id)}')">
              <svg aria-hidden="true"><use href="#i-file"/></svg> Laporan PDF
            </button>
            <button type="button" class="btn btn-share" onclick="kirimRingkasanWA('${escapeHTML(p.id)}')">
              <svg aria-hidden="true"><use href="#i-wa"/></svg> Kirim WA
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

// ==========================================
// 7. TAMBAH & HAPUS PROYEK
// ==========================================
function setupAddForm() {
  const form = document.getElementById('project-form');
  const dateInput = document.getElementById('f-date');
  const timeInput = document.getElementById('f-time');
  const beforeInput = document.getElementById('f-before');
  const afterInput = document.getElementById('f-after');

  if (dateInput && !dateInput.value) dateInput.value = getTodayStr();
  if (timeInput && !timeInput.value) timeInput.value = getNowTimeStr();

  beforeInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      tempBeforeBase64 = await compressImageFile(file);
      const prev = document.getElementById('prev-before');
      if (prev) {
        prev.src = tempBeforeBase64;
        prev.style.display = 'block';
      }
    } catch (err) {
      showToast(err.message || 'Gagal memproses foto before', 'err');
    }
  });

  afterInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      tempAfterBase64 = await compressImageFile(file);
      const prev = document.getElementById('prev-after');
      if (prev) {
        prev.src = tempAfterBase64;
        prev.style.display = 'block';
      }
    } catch (err) {
      showToast(err.message || 'Gagal memproses foto after', 'err');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('btn-submit');

    const name = document.getElementById('f-name')?.value.trim() || '';
    const type = document.getElementById('f-type')?.value || 'Daily Cleaning';
    const date = document.getElementById('f-date')?.value || '';
    const time = document.getElementById('f-time')?.value || '';
    const worker = document.getElementById('f-worker')?.value.trim() || '';
    const notes = document.getElementById('f-notes')?.value.trim() || '';

    if (!name || !date || !time || !worker) {
      showToast('Lengkapi semua field wajib (*)', 'err');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span class="spinner"></span> Menyimpan...`;
    }

    try {
      const isDone = Boolean(tempBeforeBase64 && tempAfterBase64);
      const newRef = push(ref(db, DB_PATH));

      await set(newRef, {
        name,
        type,
        date,
        time,
        worker,
        notes,
        beforePhoto: tempBeforeBase64 || '',
        afterPhoto: tempAfterBase64 || '',
        status: isDone ? 'done' : 'pending',
        createdAt: serverTimestamp()
      });

      form.reset();
      if (dateInput) dateInput.value = getTodayStr();
      if (timeInput) timeInput.value = getNowTimeStr();
      tempBeforeBase64 = '';
      tempAfterBase64 = '';

      const prevBefore = document.getElementById('prev-before');
      const prevAfter = document.getElementById('prev-after');
      if (prevBefore) {
        prevBefore.src = '';
        prevBefore.style.display = 'none';
      }
      if (prevAfter) {
        prevAfter.src = '';
        prevAfter.style.display = 'none';
      }

      showToast('Proyek berhasil disimpan', 'ok');
      window.switchTab('list');
    } catch (err) {
      console.error('Gagal menyimpan proyek:', err);
      showToast('Gagal menyimpan proyek ke Realtime Database', 'err');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<svg aria-hidden="true"><use href="#i-check"/></svg> Simpan Proyek`;
      }
    }
  });
}

window.hapusProyek = async function hapusProyek(id) {
  const target = projects.find((p) => p.id === id);
  const label = target?.name ? `"${target.name}"` : 'proyek ini';
  if (!confirm(`Hapus proyek ${label}?`)) return;

  try {
    await remove(ref(db, `${DB_PATH}/${id}`));
    showToast('Proyek dihapus', 'ok');
  } catch (err) {
    console.error('Gagal menghapus proyek:', err);
    showToast('Gagal menghapus proyek', 'err');
  }
};

// ==========================================
// 8. MODAL LIHAT & LENGKAPI FOTO
// ==========================================
window.lihatFoto = function lihatFoto(projectId, side) {
  const proj = projects.find((p) => p.id === projectId);
  if (!proj) return;
  const src = side === 'before' ? proj.beforePhoto : proj.afterPhoto;
  if (!src) return;

  const modal = document.getElementById('img-modal');
  const img = document.getElementById('modal-img');
  if (img && modal) {
    img.src = src;
    img.alt = `Foto ${side} - ${proj.name || ''}`;
    modal.classList.add('show');
  }
};

window.bukaModalFoto = function bukaModalFoto(projectId) {
  const proj = projects.find((p) => p.id === projectId);
  if (!proj) return;

  activePhotoProjectId = projectId;
  modalBeforeBase64 = proj.beforePhoto || '';
  modalAfterBase64 = proj.afterPhoto || '';

  const titleEl = document.getElementById('photo-modal-title');
  const infoEl = document.getElementById('photo-modal-info');
  const prevB = document.getElementById('m-prev-before');
  const prevA = document.getElementById('m-prev-after');
  const inputB = document.getElementById('m-before');
  const inputA = document.getElementById('m-after');

  if (titleEl) titleEl.textContent = `Foto: ${proj.name || 'Proyek'}`;
  if (infoEl) {
    infoEl.textContent = `Jadwal ${formatDateID(proj.date)} • Petugas: ${proj.worker || '-'}`;
  }
  if (inputB) inputB.value = '';
  if (inputA) inputA.value = '';

  if (prevB) {
    if (modalBeforeBase64) {
      prevB.src = modalBeforeBase64;
      prevB.style.display = 'block';
    } else {
      prevB.src = '';
      prevB.style.display = 'none';
    }
  }

  if (prevA) {
    if (modalAfterBase64) {
      prevA.src = modalAfterBase64;
      prevA.style.display = 'block';
    } else {
      prevA.src = '';
      prevA.style.display = 'none';
    }
  }

  document.getElementById('photo-modal')?.classList.add('show');
};

window.tutupModalFoto = function tutupModalFoto() {
  activePhotoProjectId = null;
  document.getElementById('photo-modal')?.classList.remove('show');
};

function setupPhotoModalInputs() {
  document.getElementById('m-before')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      modalBeforeBase64 = await compressImageFile(file);
      const prev = document.getElementById('m-prev-before');
      if (prev) {
        prev.src = modalBeforeBase64;
        prev.style.display = 'block';
      }
    } catch (err) {
      showToast(err.message || 'Gagal memproses foto before', 'err');
    }
  });

  document.getElementById('m-after')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      modalAfterBase64 = await compressImageFile(file);
      const prev = document.getElementById('m-prev-after');
      if (prev) {
        prev.src = modalAfterBase64;
        prev.style.display = 'block';
      }
    } catch (err) {
      showToast(err.message || 'Gagal memproses foto after', 'err');
    }
  });
}

window.simpanFoto = async function simpanFoto() {
  if (!activePhotoProjectId) return;
  if (!modalBeforeBase64 || !modalAfterBase64) {
    showToast('Lengkapi Foto Before dan Foto After terlebih dahulu', 'err');
    return;
  }

  try {
    await update(ref(db, `${DB_PATH}/${activePhotoProjectId}`), {
      beforePhoto: modalBeforeBase64,
      afterPhoto: modalAfterBase64,
      status: 'done',
      updatedAt: serverTimestamp()
    });
    showToast('Foto berhasil disimpan', 'ok');
    window.tutupModalFoto();
  } catch (err) {
    console.error('Gagal menyimpan foto:', err);
    showToast('Gagal menyimpan foto ke database', 'err');
  }
};

// ==========================================
// 9. IMPORT CSV / EXCEL
// ==========================================
function normalizeType(rawType = '') {
  const low = String(rawType).toLowerCase().trim();
  if (low.includes('week') || low.includes('minggu')) return 'Weekly Cleaning';
  if (low.includes('month') || low.includes('bulan')) return 'Monthly Cleaning';
  return 'Daily Cleaning';
}

function normalizeDate(rawDate) {
  if (!rawDate) return getTodayStr();
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    const y = rawDate.getFullYear();
    const m = String(rawDate.getMonth() + 1).padStart(2, '0');
    const d = String(rawDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const slashMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashMatch) {
    const d = slashMatch[1].padStart(2, '0');
    const m = slashMatch[2].padStart(2, '0');
    const y = slashMatch[3];
    return `${y}-${m}-${d}`;
  }
  return getTodayStr();
}

function normalizeTime(rawTime) {
  if (!rawTime) return '08:00';
  const str = String(rawTime).trim();
  const match = str.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }
  return '08:00';
}

function setupImportListener() {
  document.getElementById('file-import')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast('Ukuran file maksimal 5MB', 'err');
      e.target.value = '';
      return;
    }

    if (typeof XLSX === 'undefined') {
      showToast('Library XLSX belum termuat. Periksa koneksi internet.', 'err');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const firstSheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

      const parsed = rows
        .map((r) => {
          const name = String(
            r['Nama Proyek'] || r['Nama Proyek / Lokasi'] || r['name'] || r['Lokasi'] || ''
          ).trim();
          const type = normalizeType(
            r['Jenis Cleaning'] || r['Jenis'] || r['type'] || 'Daily Cleaning'
          );
          const date = normalizeDate(r['Tanggal'] || r['date'] || '');
          const time = normalizeTime(r['Jam'] || r['Waktu'] || r['time'] || '08:00');
          const worker = String(
            r['Petugas'] || r['Petugas / Tim'] || r['worker'] || r['Tim'] || ''
          ).trim();
          const notes = String(r['Catatan'] || r['notes'] || '').trim();

          return { name, type, date, time, worker, notes };
        })
        .filter((item) => item.name && item.worker);

      pendingImportRows = parsed;
      renderImportPreview(parsed);
    } catch (err) {
      console.error('Gagal membaca file import:', err);
      showToast('Format file tidak dapat dibaca', 'err');
    } finally {
      e.target.value = '';
    }
  });
}

function renderImportPreview(rows) {
  const previewBox = document.getElementById('import-preview');
  const summaryEl = document.getElementById('import-summary');
  const tableEl = document.getElementById('import-table');
  const btnSimpan = document.getElementById('btn-simpan-import');

  if (!previewBox || !summaryEl || !tableEl) return;
  previewBox.style.display = 'block';

  if (!rows.length) {
    summaryEl.innerHTML = `
      <div class="alert alert-warn">
        <svg aria-hidden="true"><use href="#i-info"/></svg>
        <div>Tidak ada baris valid ditemukan. Pastikan kolom <strong>Nama Proyek</strong> dan <strong>Petugas</strong> terisi.</div>
      </div>
    `;
    tableEl.innerHTML = '';
    if (btnSimpan) btnSimpan.disabled = true;
    return;
  }

  if (btnSimpan) btnSimpan.disabled = false;
  summaryEl.innerHTML = `
    <div class="alert alert-ok">
      <svg aria-hidden="true"><use href="#i-check-circle"/></svg>
      <div>Ditemukan <strong>${rows.length}</strong> proyek siap diimport.</div>
    </div>
  `;

  const previewSlice = rows.slice(0, 15);
  tableEl.innerHTML = `
    <thead>
      <tr style="text-align:left;border-bottom:1px solid var(--border);font-size:.75rem;color:var(--muted)">
        <th style="padding:6px">Proyek</th>
        <th style="padding:6px">Jenis</th>
        <th style="padding:6px">Tanggal</th>
        <th style="padding:6px">Petugas</th>
      </tr>
    </thead>
    <tbody>
      ${previewSlice
        .map(
          (r) => `
        <tr style="border-bottom:1px solid #f1f5f9;font-size:.8rem">
          <td style="padding:6px">${escapeHTML(r.name)}</td>
          <td style="padding:6px">${escapeHTML(r.type)}</td>
          <td style="padding:6px">${escapeHTML(r.date)} ${escapeHTML(r.time)}</td>
          <td style="padding:6px">${escapeHTML(r.worker)}</td>
        </tr>
      `
        )
        .join('')}
    </tbody>
  `;
}

window.batalImport = function batalImport() {
  pendingImportRows = [];
  const previewBox = document.getElementById('import-preview');
  if (previewBox) previewBox.style.display = 'none';
};

window.simpanImport = async function simpanImport() {
  if (!pendingImportRows.length) return;
  const btnSimpan = document.getElementById('btn-simpan-import');

  if (btnSimpan) {
    btnSimpan.disabled = true;
    btnSimpan.innerHTML = `<span class="spinner"></span> Mengimport...`;
  }

  try {
    const updates = {};
    const baseRef = ref(db, DB_PATH);

    pendingImportRows.forEach((item) => {
      const key = push(baseRef).key;
      updates[`${DB_PATH}/${key}`] = {
        name: item.name,
        type: item.type,
        date: item.date,
        time: item.time,
        worker: item.worker,
        notes: item.notes,
        beforePhoto: '',
        afterPhoto: '',
        status: 'pending',
        createdAt: serverTimestamp()
      };
    });

    await update(ref(db), updates);
    const count = pendingImportRows.length;
    window.batalImport();
    showToast(`${count} proyek berhasil diimport`, 'ok');
    window.switchTab('list');
  } catch (err) {
    console.error('Gagal menyimpan import:', err);
    showToast('Gagal mengimport proyek', 'err');
  } finally {
    if (btnSimpan) {
      btnSimpan.disabled = false;
      btnSimpan.innerHTML = `<svg aria-hidden="true"><use href="#i-check"/></svg> Simpan Proyek`;
    }
  }
};

window.downloadTemplate = function downloadTemplate() {
  const sample = [
    ['Nama Proyek', 'Jenis Cleaning', 'Tanggal', 'Jam', 'Petugas', 'Catatan'],
    ['Kantor Pusat Lantai 2', 'Daily Cleaning', getTodayStr(), '08:00', 'Budi Santoso', 'Fokus ruang meeting'],
    ['Gedung Serbaguna', 'Weekly Cleaning', getTodayStr(), '13:30', 'Tim Alpha', 'Poles lantai & kaca']
  ];
  const csv = sample
    .map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
    )
    .join('\n');

  triggerDownload(
    new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }),
    'template-jadwal-cleaning.csv'
  );
};

window.downloadTemplateExcel = function downloadTemplateExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library XLSX belum termuat', 'err');
    return;
  }
  const data = [
    {
      'Nama Proyek': 'Kantor Pusat Lantai 2',
      'Jenis Cleaning': 'Daily Cleaning',
      Tanggal: getTodayStr(),
      Jam: '08:00',
      Petugas: 'Budi Santoso',
      Catatan: 'Fokus ruang meeting'
    }
  ];
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jadwal');
  XLSX.writeFile(wb, 'template-jadwal-cleaning.xlsx');
};

// ==========================================
// 10. EXPORT, BACKUP JSON, RESTORE & HAPUS SEMUA
// ==========================================
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

window.exportExcel = function exportExcel() {
  if (!projects.length) {
    showToast('Tidak ada data untuk diexport', 'err');
    return;
  }

  const headers = [
    'Nama Proyek',
    'Jenis Cleaning',
    'Status',
    'Tanggal',
    'Jam',
    'Petugas',
    'Catatan',
    'Foto Before',
    'Foto After'
  ];

  const rows = projects.map((p) => {
    const st = getProjectStatus(p);
    return [
      p.name || '',
      p.type || '',
      st.label,
      p.date || '',
      p.time || '',
      p.worker || '',
      p.notes || '',
      p.beforePhoto ? 'Ada' : 'Belum Ada',
      p.afterPhoto ? 'Ada' : 'Belum Ada'
    ];
  });

  const csvContent = [headers, ...rows]
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');

  triggerDownload(
    new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' }),
    `cleaning-manager-${getTodayStr()}.csv`
  );
  showToast('Export CSV berhasil', 'ok');
};

window.backupJSON = function backupJSON() {
  if (!projects.length) {
    showToast('Tidak ada data untuk di-backup', 'err');
    return;
  }

  const payload = {
    app: 'Cleaning Manager',
    exportedAt: new Date().toISOString(),
    count: projects.length,
    projects: projects.map(({ id, createdAt, updatedAt, ...rest }) => rest)
  };

  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `backup-cleaning-${getTodayStr()}.json`
  );
  showToast('Backup JSON berhasil diunduh', 'ok');
};

function setupRestoreListener() {
  document.getElementById('file-restore')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.projects)
        ? parsed.projects
        : null;

      if (!list || !list.length) {
        showToast('File JSON tidak berisi data proyek yang valid', 'err');
        return;
      }

      const updates = {};
      const baseRef = ref(db, DB_PATH);
      let validCount = 0;

      list.forEach((item) => {
        if (!item || !item.name) return;
        const key = push(baseRef).key;
        updates[`${DB_PATH}/${key}`] = {
          name: String(item.name).trim(),
          type: normalizeType(item.type || 'Daily Cleaning'),
          date: normalizeDate(item.date || getTodayStr()),
          time: normalizeTime(item.time || '08:00'),
          worker: String(item.worker || 'Petugas').trim(),
          notes: String(item.notes || '').trim(),
          beforePhoto: typeof item.beforePhoto === 'string' ? item.beforePhoto : '',
          afterPhoto: typeof item.afterPhoto === 'string' ? item.afterPhoto : '',
          status: item.status === 'done' ? 'done' : 'pending',
          createdAt: serverTimestamp()
        };
        validCount += 1;
      });

      if (!validCount) {
        showToast('Tidak ada proyek valid dalam file JSON', 'err');
        return;
      }

      await update(ref(db), updates);
      showToast(`${validCount} data berhasil di-restore`, 'ok');
    } catch (err) {
      console.error('Gagal restore JSON:', err);
      showToast('File JSON rusak atau tidak valid', 'err');
    } finally {
      e.target.value = '';
    }
  });
}

window.hapusSemuaData = async function hapusSemuaData() {
  if (!projects.length) {
    showToast('Data sudah kosong', 'info');
    return;
  }

  const firstConfirm = confirm(
    `Hapus SEMUA ${projects.length} proyek secara permanen? Tindakan ini tidak bisa dibatalkan.`
  );
  if (!firstConfirm) return;

  const secondConfirm = confirm('Konfirmasi terakhir: benar-benar ingin menghapus semua data?');
  if (!secondConfirm) return;

  try {
    await remove(ref(db, DB_PATH));
    showToast('Semua data telah dihapus', 'ok');
  } catch (err) {
    console.error('Gagal menghapus semua data:', err);
    showToast('Gagal menghapus semua data', 'err');
  }
};

// ==========================================
// 11. LAPORAN PDF & WHATSAPP
// ==========================================
async function buildPdfBlobFromElement(element, filename) {
  if (typeof html2pdf === 'undefined') {
    throw new Error('Library html2pdf belum termuat');
  }

  const opt = {
    margin: 10,
    filename,
    image: { type: 'jpeg', quality: 0.9 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
  };

  return await html2pdf().set(opt).from(element).outputPdf('blob');
}

window.bukaPreviewPDF = async function bukaPreviewPDF(projectId) {
  const proj = projects.find((p) => p.id === projectId);
  if (!proj) return;

  if (typeof html2pdf === 'undefined') {
    showToast('Library PDF belum siap. Coba muat ulang halaman.', 'err');
    return;
  }

  currentPdfProject = proj;
  const safeName = (proj.name || 'laporan').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  currentPdfFilename = `laporan-${safeName}-${proj.date || getTodayStr()}.pdf`;

  const tpl = document.getElementById('pdf-template');
  document.getElementById('pdf-name').textContent = proj.name || '-';
  document.getElementById('pdf-type').textContent = proj.type || '-';
  document.getElementById('pdf-date').textContent = `${formatDateID(proj.date)}${
    proj.time ? ` (${proj.time})` : ''
  }`;
  document.getElementById('pdf-worker').textContent = proj.worker || '-';
  document.getElementById('pdf-notes').textContent = proj.notes || '-';

  const imgBefore = document.getElementById('pdf-img-before');
  const imgAfter = document.getElementById('pdf-img-after');
  if (imgBefore) {
    imgBefore.src = proj.beforePhoto || '';
    imgBefore.style.display = proj.beforePhoto ? 'inline-block' : 'none';
  }
  if (imgAfter) {
    imgAfter.src = proj.afterPhoto || '';
    imgAfter.style.display = proj.afterPhoto ? 'inline-block' : 'none';
  }

  const modal = document.getElementById('pdf-modal');
  const frame = document.getElementById('pdf-preview-frame');
  const titleEl = document.getElementById('pdf-modal-title');
  if (titleEl) titleEl.textContent = `Preview: ${proj.name || 'Laporan PDF'}`;
  modal?.classList.add('show');

  tpl.style.display = 'block';
  try {
    currentPdfBlob = await buildPdfBlobFromElement(tpl, currentPdfFilename);
    const blobUrl = URL.createObjectURL(currentPdfBlob);
    if (frame) frame.src = blobUrl;
  } catch (err) {
    console.error('Gagal membuat preview PDF:', err);
    showToast('Gagal membuat preview PDF', 'err');
    window.tutupPreviewPDF();
  } finally {
    tpl.style.display = 'none';
  }
};

window.tutupPreviewPDF = function tutupPreviewPDF() {
  const modal = document.getElementById('pdf-modal');
  const frame = document.getElementById('pdf-preview-frame');
  if (frame?.src && frame.src.startsWith('blob:')) {
    URL.revokeObjectURL(frame.src);
    frame.src = '';
  }
  currentPdfBlob = null;
  modal?.classList.remove('show');
};

window.downloadPDFPreview = function downloadPDFPreview() {
  if (!currentPdfBlob) return;
  triggerDownload(currentPdfBlob, currentPdfFilename);
  showToast('PDF berhasil disimpan', 'ok');
};

window.kirimPDFkeWA = async function kirimPDFkeWA() {
  if (!currentPdfProject) return;
  const proj = currentPdfProject;

  const text = [
    `*LAPORAN CLEANING SERVICE*`,
    `• *Proyek:* ${proj.name || '-'}`,
    `• *Jenis:* ${proj.type || '-'}`,
    `• *Tanggal:* ${formatDateID(proj.date)}${proj.time ? ` ${proj.time}` : ''}`,
    `• *Petugas:* ${proj.worker || '-'}`,
    proj.notes ? `• *Catatan:* ${proj.notes}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  if (currentPdfBlob && navigator.canShare) {
    const file = new File([currentPdfBlob], currentPdfFilename, { type: 'application/pdf' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `Laporan ${proj.name || 'Cleaning'}`,
          text,
          files: [file]
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
  }

  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
};

window.kirimRingkasanWA = function kirimRingkasanWA(projectId) {
  const proj = projects.find((p) => p.id === projectId);
  if (!proj) return;
  const st = getProjectStatus(proj);

  const text = [
    `*UPDATE PROYEK CLEANING*`,
    `• *Lokasi:* ${proj.name || '-'}`,
    `• *Jenis:* ${proj.type || '-'}`,
    `• *Status:* ${st.label}`,
    `• *Jadwal:* ${formatDateID(proj.date)}${proj.time ? ` ${proj.time}` : ''}`,
    `• *Petugas:* ${proj.worker || '-'}`,
    proj.notes ? `• *Catatan:* ${proj.notes}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
};

window.exportPDFAll = async function exportPDFAll() {
  if (!projects.length) {
    showToast('Tidak ada proyek untuk diexport ke PDF', 'err');
    return;
  }

  if (typeof html2pdf === 'undefined') {
    showToast('Library html2pdf belum termuat', 'err');
    return;
  }

  showToast('Menyiapkan PDF semua proyek...', 'info');

  const wrapper = document.createElement('div');
  wrapper.style.padding = '20px';
  wrapper.style.fontFamily = 'sans-serif';
  wrapper.style.color = '#111';

  wrapper.innerHTML = `
    <h2 style="text-align:center;margin-bottom:4px">REKAP PROYEK CLEANING SERVICE</h2>
    <p style="text-align:center;font-size:12px;color:#555;margin-bottom:16px">Tanggal Cetak: ${formatDateID(getTodayStr())} • Total: ${projects.length} Proyek</p>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead>
        <tr style="background:#f1f5f9">
          <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Proyek</th>
          <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Jenis</th>
          <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Jadwal</th>
          <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Petugas</th>
          <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Status</th>
        </tr>
      </thead>
      <tbody>
        ${projects
          .map((p) => {
            const st = getProjectStatus(p);
            return `
            <tr>
              <td style="border:1px solid #cbd5e1;padding:6px">${escapeHTML(p.name || '-')}</td>
              <td style="border:1px solid #cbd5e1;padding:6px">${escapeHTML(p.type || '-')}</td>
              <td style="border:1px solid #cbd5e1;padding:6px">${escapeHTML(formatDateID(p.date))} ${escapeHTML(p.time || '')}</td>
              <td style="border:1px solid #cbd5e1;padding:6px">${escapeHTML(p.worker || '-')}</td>
              <td style="border:1px solid #cbd5e1;padding:6px">${escapeHTML(st.label)}</td>
            </tr>
          `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  document.body.appendChild(wrapper);
  try {
    await html2pdf()
      .set({
        margin: 10,
        filename: `rekap-cleaning-${getTodayStr()}.pdf`,
        image: { type: 'jpeg', quality: 0.92 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      })
      .from(wrapper)
      .save();
    showToast('PDF rekap berhasil diunduh', 'ok');
  } catch (err) {
    console.error('Gagal export PDF semua:', err);
    showToast('Gagal membuat PDF rekap', 'err');
  } finally {
    wrapper.remove();
  }
};

// ==========================================
// 12. INISIALISASI APLIKASI
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  setupAddForm();
  setupPhotoModalInputs();
  setupImportListener();
  setupRestoreListener();
  initRealtimeProjects();
});
