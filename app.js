import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, onSnapshot, addDoc, deleteDoc, doc, updateDoc, query, orderBy, writeBatch }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { firebaseConfig, LOGIN_EMAIL, LOGIN_PASSWORD } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ================= STATE ================= */
let projects = [];
let activeFilter = 'all';
let tempImages = { before: null, after: null };
let importData = { valid: [], invalid: [], raw: [] };
let currentPhotoId = null;
let modalPhotos = { before: null, after: null };
let currentPreviewPdf = { blobUrl: null, filename: '', project: null };
let unsubProjects = null;

/* ================= UTIL ================= */
const $ = id => document.getElementById(id);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_IMPORT_SIZE = 5 * 1024 * 1024;
const MAX_PHOTO_B64 = 700 * 1024;

function toast(msg, tipe){
  const box = $('toastBox');
  const icon = tipe === 'err' ? '#i-x-circle' : tipe === 'ok' ? '#i-check-circle' : '#i-info';
  box.innerHTML = `<svg aria-hidden="true"><use href="${icon}"/></svg><span>${msg}</span>`;
  box.className = 'toast show' + (tipe ? ' ' + tipe : '');
  clearTimeout(box._t);
  box._t = setTimeout(() => { box.className = 'toast'; }, 3500);
}

const formatDate = d => d ? new Date(d + 'T00:00').toLocaleDateString('id-ID', {weekday:'long', day:'numeric', month:'long', year:'numeric'}) : '-';
const todayStr = () => new Date().toISOString().slice(0,10);
const nowTimeStr = () => new Date().toTimeString().slice(0,5);

function escapeHtml(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

function sanitizeFilename(s){
  return String(s || 'proyek').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 50);
}

function getStatus(p){
  if(!p.date) return 'scheduled';
  if(p.before && p.after) return 'done';
  const today = todayStr();
  const now = nowTimeStr();
  if(p.date < today) return 'overdue';
  if(p.date === today){
    if(p.time && p.time < now) return 'overdue';
    return 'today';
  }
  return 'scheduled';
}

/* ================= LOGIN ================= */
window.doLogin = async function() {
  const pwd = $('login-password').value;
  const errEl = $('login-error');
  const btn = $('btn-login');
  errEl.textContent = '';
  if (!pwd) { errEl.textContent = 'Masukkan password'; return; }
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Masuk...';
  try {
    await signInWithEmailAndPassword(auth, LOGIN_EMAIL, LOGIN_PASSWORD);
  } catch (e) {
    errEl.textContent = 'Password salah atau koneksi bermasalah';
  } finally {
    btn.disabled = false; btn.innerHTML = 'Masuk';
  }
};

window.doLogout = async function() {
  if (!confirm('Keluar dari aplikasi?')) return;
  await signOut(auth);
};

onAuthStateChanged(auth, (user) => {
  const loginView = $('view-login');
  const appView = $('app-main');
  if (user) {
    loginView.style.display = 'none';
    appView.style.display = 'block';
    subscribeProjects();
  } else {
    loginView.style.display = 'flex';
    appView.style.display = 'none';
    if (unsubProjects) { unsubProjects(); unsubProjects = null; }
    projects = [];
  }
});

/* ================= REALTIME FIRESTORE ================= */
function subscribeProjects() {
  if (unsubProjects) unsubProjects();
  const q = query(collection(db, 'projects'), orderBy('createdAt', 'desc'));
  unsubProjects = onSnapshot(q, (snap) => {
    projects = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderList();
  }, (err) => {
    console.error(err);
    toast('Gagal memuat data: ' + err.message, 'err');
  });
}

/* ================= NAV ================= */
window.switchTab = function(tab){
  document.querySelectorAll('.tab').forEach(t => {
    const active = t.dataset.tab === tab;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  $('view-' + tab).classList.add('active');
  window.scrollTo({top: 0, behavior: 'smooth'});
  if(tab === 'files') renderStatsDetail();
};

window.setFilter = function(type, btn){
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  activeFilter = type;
  renderList();
};

/* ================= RENDER LIST ================= */
function renderList(){
  const list = $('project-list');
  const today = todayStr();

  const stats = {
    total: projects.length,
    today: projects.filter(p => p.date === today && !(p.before && p.after)).length,
    done: projects.filter(p => p.before && p.after).length,
    overdue: projects.filter(p => getStatus(p) === 'overdue').length
  };

  $('stat-total').textContent = stats.total;
  $('stat-today').textContent = stats.today;
  $('stat-done').textContent = stats.done;
  $('stat-overdue').textContent = stats.overdue;

  const pill = $('headerPill');
  if(stats.today > 0){
    pill.textContent = stats.today + ' Hari Ini';
    pill.classList.add('warn');
  } else {
    pill.textContent = stats.total + ' Proyek';
    pill.classList.remove('warn');
  }

  let filtered;
  if(activeFilter === 'all') filtered = [...projects];
  else if(activeFilter === 'today') filtered = projects.filter(p => p.date === today && !(p.before && p.after));
  else if(activeFilter === 'overdue') filtered = projects.filter(p => getStatus(p) === 'overdue');
  else if(activeFilter === 'pending') filtered = projects.filter(p => !(p.before && p.after));
  else if(activeFilter === 'done') filtered = projects.filter(p => p.before && p.after);
  else filtered = projects.filter(p => p.type === activeFilter);

  filtered.sort((a, b) => {
    const ta = new Date((a.date || '') + 'T' + (a.time || '00:00')).getTime() || 0;
    const tb = new Date((b.date || '') + 'T' + (b.time || '00:00')).getTime() || 0;
    return tb - ta;
  });

  if(!filtered.length){
    list.innerHTML = `<div class="empty">
      <svg aria-hidden="true"><use href="#i-file"/></svg>
      <p>Belum ada proyek di kategori ini.<br>Klik tab <b>Tambah</b> atau <b>Import</b> untuk mulai.</p>
    </div>`;
    return;
  }

  list.innerHTML = filtered.map(p => {
    const status = getStatus(p);
    const statusClass = 'status-' + status;
    const typeClass = p.type.includes('Daily') ? 'bg-daily' : p.type.includes('Weekly') ? 'bg-weekly' : 'bg-monthly';
    let statusBadge = '';
    if(status === 'overdue') statusBadge = '<span class="badge bg-overdue">Overdue</span>';
    else if(status === 'today') statusBadge = '<span class="badge bg-today">Hari Ini</span>';
    else if(status === 'done') statusBadge = '<span class="badge bg-done">Selesai</span>';
    else statusBadge = '<span class="badge bg-scheduled">Terjadwal</span>';

    const hasPhotos = p.before && p.after;

    let actionButtons;
    if(hasPhotos){
      actionButtons = `<div class="btn-row btn-row-card">
        <button type="button" class="btn btn-pdf" onclick="previewPDF('${p.id}', this)" aria-label="Preview PDF ${escapeHtml(p.name)}">
          <svg aria-hidden="true"><use href="#i-eye"/></svg> Preview PDF
        </button>
        <button type="button" class="btn btn-share" onclick="shareToWA('${p.id}', this)" aria-label="Share WA ${escapeHtml(p.name)}">
          <svg aria-hidden="true"><use href="#i-wa"/></svg> Share WA
        </button>
      </div>`;
    } else {
      actionButtons = `<button type="button" class="btn btn-amber" onclick="bukaModalFoto('${p.id}')" style="margin-top:10px">
        <svg aria-hidden="true"><use href="#i-camera"/></svg> Lengkapi Foto Before & After
      </button>`;
    }

    return `<div class="card ${statusClass}">
      <div class="card-header">
        <div style="flex:1;min-width:0">
          <div class="card-title">${escapeHtml(p.name)}</div>
          <div>
            <span class="badge ${typeClass}">${escapeHtml(p.type)}</span>
            ${statusBadge}
          </div>
        </div>
        <button type="button" class="btn btn-delete" onclick="deleteProject('${p.id}')" title="Hapus" aria-label="Hapus proyek ${escapeHtml(p.name)}">
          <svg aria-hidden="true"><use href="#i-trash"/></svg>
        </button>
      </div>
      <div class="card-info">
        <div><svg class="icon-sm" aria-hidden="true"><use href="#i-calendar"/></svg>${formatDate(p.date)} &bull; ${escapeHtml(p.time)}</div>
        <div><svg class="icon-sm" aria-hidden="true"><use href="#i-user"/></svg>${escapeHtml(p.worker)}</div>
        ${p.notes ? `<div style="margin-top:4px;font-style:italic;color:#64748b">"${escapeHtml(p.notes)}"</div>` : ''}
      </div>
      ${hasPhotos ? `<div class="photos-wrap">
        <div class="photo-item"><span>Before</span><img src="${p.before}" onclick="showImg(this.src)" alt="Foto before ${escapeHtml(p.name)}"></div>
        <div class="photo-item"><span>After</span><img src="${p.after}" onclick="showImg(this.src)" alt="Foto after ${escapeHtml(p.name)}"></div>
      </div>` : ''}
      ${actionButtons}
    </div>`;
  }).join('');
}

window.deleteProject = async function(id){
  if(!confirm('Hapus proyek ini? Tidak bisa dibatalkan.')) return;
  try {
    await deleteDoc(doc(db, 'projects', id));
    toast('Proyek dihapus', 'ok');
  } catch(e) {
    toast('Gagal hapus: ' + e.message, 'err');
  }
};

window.showImg = function(src){
  $('modal-img').src = src;
  $('img-modal').classList.add('show');
};

/* ================= KOMPRESI GAMBAR ================= */
function compressImage(file, maxWidth = 600, quality = 0.5){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = e => {
      const img = new Image();
      img.src = e.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let {width, height} = img;
        if(width > maxWidth){ height = Math.round((height * maxWidth) / width); width = maxWidth; }
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        let result = canvas.toDataURL('image/jpeg', quality);
        if(result.length > MAX_PHOTO_B64){
          result = canvas.toDataURL('image/jpeg', 0.35);
        }
        if(result.length > MAX_PHOTO_B64){
          const canvas2 = document.createElement('canvas');
          canvas2.width = Math.round(width * 0.7);
          canvas2.height = Math.round(height * 0.7);
          canvas2.getContext('2d').drawImage(canvas, 0, 0, canvas2.width, canvas2.height);
          result = canvas2.toDataURL('image/jpeg', 0.4);
        }
        resolve(result);
      };
      img.onerror = reject;
    };
    reader.onerror = reject;
  });
}

function bindImage(inputId, previewId, key){
  $(inputId).addEventListener('change', e => {
    const file = e.target.files[0];
    const prev = $(previewId);
    if(!file){ tempImages[key] = null; prev.style.display = 'none'; prev.src = ''; return; }
    if(file.size > MAX_FILE_SIZE){ toast('Foto terlalu besar (max 10MB)', 'err'); e.target.value = ''; return; }
    if(!file.type.startsWith('image/')){ toast('File harus berupa gambar', 'err'); e.target.value = ''; return; }
    prev.style.display = 'block'; prev.style.opacity = '.5';
    compressImage(file).then(compressed => {
      tempImages[key] = compressed; prev.src = compressed; prev.style.opacity = '1';
    }).catch(() => { toast('Gagal kompres foto', 'err'); tempImages[key] = null; prev.style.display = 'none'; });
  });
}
bindImage('f-before', 'prev-before', 'before');
bindImage('f-after', 'prev-after', 'after');

/* ================= SUBMIT FORM ================= */
$('project-form').addEventListener('submit', async function(e){
  e.preventDefault();
  const btn = $('btn-submit');
  const orig = btn.innerHTML;
  btn.innerHTML = '<span class="spinner"></span> Menyimpan...';
  btn.disabled = true;
  try {
    const p = {
      name: $('f-name').value.trim(),
      type: $('f-type').value,
      date: $('f-date').value,
      time: $('f-time').value,
      worker: $('f-worker').value.trim(),
      notes: $('f-notes').value.trim(),
      before: tempImages.before,
      after: tempImages.after,
      createdAt: new Date().toISOString()
    };
    if(!p.name || !p.worker || !p.date || !p.time){ toast('Lengkapi semua field wajib!', 'err'); return; }

    const totalSize = (p.before?.length || 0) + (p.after?.length || 0);
    if(totalSize > 900 * 1024){
      toast('Foto terlalu besar. Coba foto lain.', 'err');
      return;
    }

    await addDoc(collection(db, 'projects'), p);
    this.reset();
    tempImages = {before: null, after: null};
    $('prev-before').style.display = 'none';
    $('prev-after').style.display = 'none';
    switchTab('list');
    toast('Proyek berhasil disimpan!', 'ok');
  } catch(err) {
    console.error(err);
    toast('Gagal menyimpan: ' + err.message, 'err');
  } finally {
    btn.innerHTML = orig;
    btn.disabled = false;
  }
});

/* ================= MODAL LENGKAPI FOTO ================= */
window.bukaModalFoto = function(id){
  const p = projects.find(x => x.id === id);
  if(!p) return;
  currentPhotoId = id;
  modalPhotos = { before: p.before || null, after: p.after || null };
  $('photo-modal-info').innerHTML = `<b>${escapeHtml(p.name)}</b><br>${formatDate(p.date)} - ${escapeHtml(p.time)}<br>Petugas: ${escapeHtml(p.worker)}`;
  $('m-prev-before').style.display = p.before ? 'block' : 'none';
  $('m-prev-before').src = p.before || '';
  $('m-prev-after').style.display = p.after ? 'block' : 'none';
  $('m-prev-after').src = p.after || '';
  $('m-before').value = ''; $('m-after').value = '';
  $('photo-modal').classList.add('show');
};

window.tutupModalFoto = function(){
  $('photo-modal').classList.remove('show');
  currentPhotoId = null;
  modalPhotos = { before: null, after: null };
};

function bindModalImage(inputId, previewId, key){
  $(inputId).addEventListener('change', e => {
    const file = e.target.files[0];
    if(!file) return;
    if(file.size > MAX_FILE_SIZE){ toast('Foto terlalu besar', 'err'); e.target.value = ''; return; }
    const prev = $(previewId);
    prev.style.display = 'block'; prev.style.opacity = '.5';
    compressImage(file).then(compressed => {
      modalPhotos[key] = compressed; prev.src = compressed; prev.style.opacity = '1';
    }).catch(() => toast('Gagal kompres', 'err'));
  });
}
bindModalImage('m-before', 'm-prev-before', 'before');
bindModalImage('m-after', 'm-prev-after', 'after');

window.simpanFoto = async function(){
  if(!currentPhotoId) return;
  if(!modalPhotos.before || !modalPhotos.after){ toast('Foto Before & After wajib diisi!', 'err'); return; }
  const totalSize = (modalPhotos.before?.length || 0) + (modalPhotos.after?.length || 0);
  if(totalSize > 900 * 1024){ toast('Total foto terlalu besar. Coba foto lain.', 'err'); return; }
  try {
    await updateDoc(doc(db, 'projects', currentPhotoId), {
      before: modalPhotos.before,
      after: modalPhotos.after
    });
    tutupModalFoto();
    toast('Foto berhasil disimpan!', 'ok');
  } catch(e) {
    toast('Gagal simpan foto: ' + e.message, 'err');
  }
};

/* ================= IMPORT ================= */
window.downloadTemplate = function(){
  const rows = [
    ['Nama Proyek','Jenis Cleaning','Tanggal','Jam','Petugas','Catatan'],
    ['Kantor PT ABC','Daily Cleaning', todayStr(), '08:00','Budi','Lantai 1-3'],
    ['Ruko XYZ','Weekly Cleaning', todayStr(), '09:00','Siti',''],
    ['Sekolah SMK 1','Daily Cleaning', todayStr(), '07:00','Andi','Ruang guru']
  ];
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'Template_Jadwal_Cleaning.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Template CSV berhasil diunduh!', 'ok');
};

window.downloadTemplateExcel = function(){
  if(typeof XLSX === 'undefined') return toast('Library Excel belum siap', 'err');
  const data = [
    ['Nama Proyek','Jenis Cleaning','Tanggal','Jam','Petugas','Catatan'],
    ['Kantor PT ABC','Daily Cleaning', todayStr(), '08:00','Budi','Lantai 1-3'],
    ['Ruko XYZ','Weekly Cleaning', todayStr(), '09:00','Siti',''],
    ['Sekolah SMK 1','Daily Cleaning', todayStr(), '07:00','Andi','Ruang guru']
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{wch:25},{wch:18},{wch:14},{wch:8},{wch:18},{wch:25}];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jadwal');
  XLSX.writeFile(wb, 'Template_Jadwal_Cleaning.xlsx');
  toast('Template Excel berhasil diunduh!', 'ok');
};

$('file-import').addEventListener('change', async function(e){
  const file = e.target.files[0];
  if(!file) return;
  if(file.size > MAX_IMPORT_SIZE){ toast('File terlalu besar (max 5MB)', 'err'); this.value = ''; return; }
  const ext = file.name.split('.').pop().toLowerCase();
  try {
    let rows = [];
    if(ext === 'csv') rows = await bacaCSV(file);
    else if(ext === 'xlsx' || ext === 'xls'){
      if(typeof XLSX === 'undefined'){ toast('Library Excel belum siap', 'err'); return; }
      rows = await bacaExcel(file);
    } else { toast('Format tidak didukung. Pakai CSV/Excel.', 'err'); return; }
    prosesImport(rows);
  } catch(err) { toast('Gagal baca file: ' + err.message, 'err'); }
  this.value = '';
});

function bacaCSV(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = ev => { try { resolve(parseCSV(ev.target.result.replace(/^\ufeff/, ''))); } catch(e){ reject(e); } };
    reader.onerror = reject;
    reader.readAsText(file, 'UTF-8');
  });
}

function parseCSV(text){
  const rows = []; let cur = []; let val = ''; let inQuote = false;
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(inQuote){
      if(c === '"'){ if(text[i+1] === '"'){ val += '"'; i++; } else inQuote = false; }
      else val += c;
    } else {
      if(c === '"') inQuote = true;
      else if(c === ','){ cur.push(val); val = ''; }
      else if(c === '\n'){ cur.push(val); rows.push(cur); cur = []; val = ''; }
      else if(c === '\r'){}
      else val += c;
    }
  }
  if(val !== '' || cur.length > 0){ cur.push(val); rows.push(cur); }
  return rows;
}

function bacaExcel(file){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const wb = XLSX.read(new Uint8Array(ev.target.result), {type:'array'});
        const ws = wb.Sheets[wb.SheetNames[0]];
        resolve(XLSX.utils.sheet_to_json(ws, {header:1, raw:false, defval:''}));
      } catch(e){ reject(e); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function prosesImport(rows){
  if(!rows.length){ toast('File kosong', 'err'); return; }
  const header = rows[0].map(h => String(h).trim().toLowerCase());
  const mapCol = {
    name: header.findIndex(h => h.includes('nama') || h.includes('proyek')),
    type: header.findIndex(h => h.includes('jenis') || h.includes('type')),
    date: header.findIndex(h => h.includes('tanggal') || h.includes('date')),
    time: header.findIndex(h => h.includes('jam') || h.includes('time')),
    worker: header.findIndex(h => h.includes('petugas') || h.includes('worker') || h.includes('tim')),
    notes: header.findIndex(h => h.includes('catatan') || h.includes('notes') || h.includes('keterangan'))
  };
  if(mapCol.name < 0 || mapCol.date < 0 || mapCol.worker < 0){
    toast('Header tidak sesuai template. Download template dulu.', 'err'); return;
  }

  const existingKeys = new Set(projects.map(p => (p.name + '|' + p.date + '|' + p.time).toLowerCase()));
  const valid = [], invalid = [], raw = [];

  for(let i = 1; i < rows.length; i++){
    const r = rows[i];
    if(!r || r.every(c => String(c).trim() === '')) continue;
    const item = {
      name: String(r[mapCol.name] || '').trim(),
      type: mapCol.type >= 0 ? String(r[mapCol.type] || '').trim() : 'Daily Cleaning',
      date: normalizeDate(r[mapCol.date]),
      time: normalizeTime(mapCol.time >= 0 ? r[mapCol.time] : '08:00'),
      worker: String(r[mapCol.worker] || '').trim(),
      notes: mapCol.notes >= 0 ? String(r[mapCol.notes] || '').trim() : ''
    };
    const errors = [];
    if(!item.name) errors.push('Nama kosong');
    if(!item.worker) errors.push('Petugas kosong');
    if(!item.date) errors.push('Tanggal invalid');
    if(item.type && !['Daily Cleaning','Weekly Cleaning','Monthly Cleaning'].includes(item.type)){
      if(item.type.toLowerCase().includes('daily')) item.type = 'Daily Cleaning';
      else if(item.type.toLowerCase().includes('weekly')) item.type = 'Weekly Cleaning';
      else if(item.type.toLowerCase().includes('monthly')) item.type = 'Monthly Cleaning';
      else errors.push('Jenis invalid');
    }
    const key = (item.name + '|' + item.date + '|' + item.time).toLowerCase();
    if(existingKeys.has(key)) errors.push('Duplikat');
    const rowData = { ...item, rowNum: i + 1, errors };
    raw.push(rowData);
    if(errors.length === 0) valid.push(item);
    else invalid.push(rowData);
  }

  importData = { valid, invalid, raw };
  if(valid.length === 0) toast('Tidak ada baris valid. Cek file & template.', 'err');
  tampilkanPreviewImport();
}

function normalizeDate(val){
  if(!val) return '';
  if(val instanceof Date){
    const y = val.getFullYear(), m = String(val.getMonth()+1).padStart(2,'0'), d = String(val.getDate()).padStart(2,'0');
    return `${y}-${m}-${d}`;
  }
  const s = String(val).trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if(m1) return `${m1[3]}-${m1[2].padStart(2,'0')}-${m1[1].padStart(2,'0')}`;
  const d = new Date(s);
  if(!isNaN(d.getTime())) return d.toISOString().slice(0,10);
  return '';
}

function normalizeTime(val){
  if(!val) return '08:00';
  if(val instanceof Date) return String(val.getHours()).padStart(2,'0') + ':' + String(val.getMinutes()).padStart(2,'0');
  const s = String(val).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if(m) return m[1].padStart(2,'0') + ':' + m[2];
  const n = parseFloat(s);
  if(!isNaN(n) && n >= 0 && n < 24){
    const h = Math.floor(n), mn = Math.round((n - h) * 60);
    return String(h).padStart(2,'0') + ':' + String(mn).padStart(2,'0');
  }
  return '08:00';
}

function tampilkanPreviewImport(){
  const preview = $('import-preview');
  const summary = $('import-summary');
  const table = $('import-table');
  const validCount = importData.valid.length;
  const invalidCount = importData.invalid.length;
  const dupCount = importData.invalid.filter(r => r.errors.includes('Duplikat')).length;

  let alertClass = validCount > 0 ? 'alert-ok' : 'alert-err';
  let alertIcon = validCount > 0 ? '#i-check-circle' : '#i-x-circle';
  let alertMsg = `${validCount} baris valid siap disimpan`;
  if(invalidCount > 0) alertMsg += `, ${invalidCount} baris error (akan di-skip)`;
  if(dupCount > 0) alertMsg += `. ${dupCount} duplikat dilewati.`;

  summary.innerHTML = `<div class="alert ${alertClass}"><svg aria-hidden="true"><use href="${alertIcon}"/></svg><div>${alertMsg}</div></div>`;

  let html = '<thead><tr><th>#</th><th>Proyek</th><th>Jenis</th><th>Tanggal</th><th>Petugas</th><th>Status</th></tr></thead><tbody>';
  importData.raw.slice(0, 50).forEach(r => {
    const isErr = r.errors.length > 0;
    html += `<tr class="${isErr ? 'row-error' : ''}">
      <td class="preview-row-num">${r.rowNum}</td>
      <td>${escapeHtml(r.name) || '-'}</td>
      <td>${escapeHtml(r.type) || '-'}</td>
      <td>${escapeHtml(r.date) || '-'}<br><small>${escapeHtml(r.time)}</small></td>
      <td>${escapeHtml(r.worker) || '-'}</td>
      <td>${isErr ? r.errors.join(', ') : 'OK'}</td>
    </tr>`;
  });
  if(importData.raw.length > 50) html += `<tr><td colspan="6" style="text-align:center;color:var(--muted)">... dan ${importData.raw.length - 50} baris lainnya</td></tr>`;
  html += '</tbody>';
  table.innerHTML = html;

  $('btn-simpan-import').disabled = validCount === 0;
  $('btn-simpan-import').innerHTML = `<svg aria-hidden="true"><use href="#i-check"/></svg> Simpan ${validCount} Proyek`;
  preview.style.display = 'block';
  preview.scrollIntoView({behavior:'smooth', block:'start'});
}

window.batalImport = function(){
  importData = { valid: [], invalid: [], raw: [] };
  $('import-preview').style.display = 'none';
  $('file-import').value = '';
};

window.simpanImport = async function(){
  if(importData.valid.length === 0){ toast('Tidak ada data valid', 'err'); return; }
  const btn = $('btn-simpan-import');
  const orig = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Menyimpan...';
  try {
    const batch = writeBatch(db);
    importData.valid.forEach((item) => {
      const ref = doc(collection(db, 'projects'));
      batch.set(ref, {
        name: item.name, type: item.type, date: item.date, time: item.time,
        worker: item.worker, notes: item.notes,
        before: null, after: null,
        createdAt: new Date().toISOString(), imported: true
      });
    });
    await batch.commit();
    const count = importData.valid.length;
    batalImport();
    switchTab('list');
    toast(`${count} proyek berhasil di-import!`, 'ok');
  } catch(e) {
    toast('Gagal import: ' + e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = orig;
  }
};

/* ================= PDF ================= */
async function generatePDFBlob(project){
  if(typeof html2pdf === 'undefined') throw new Error('Library PDF belum siap');

  $('pdf-name').textContent = project.name;
  $('pdf-type').textContent = project.type;
  $('pdf-date').textContent = formatDate(project.date) + ' - ' + project.time;
  $('pdf-worker').textContent = project.worker;
  $('pdf-notes').textContent = project.notes || '-';

  const imgB = $('pdf-img-before');
  const imgA = $('pdf-img-after');
  imgB.src = project.before;
  imgA.src = project.after;

  const waitLoad = img => new Promise(r => {
    if(img.complete && img.naturalHeight !== 0) r();
    else { img.onload = r; img.onerror = r; setTimeout(r, 3000); }
  });

  const el = $('pdf-template');
  el.style.display = 'block';

  try {
    await Promise.all([waitLoad(imgB), waitLoad(imgA)]);
    const opt = {
      margin: 10,
      filename: `Laporan_${sanitizeFilename(project.name)}_${project.date}.pdf`,
      image: {type: 'jpeg', quality: 0.95},
      html2canvas: {scale: 2, useCORS: true, logging: false},
      jsPDF: {unit: 'mm', format: 'a4', orientation: 'portrait'}
    };
    const blob = await html2pdf().set(opt).from(el).outputPdf('blob');
    const blobUrl = URL.createObjectURL(blob);
    return { blob, blobUrl, filename: opt.filename };
  } finally {
    el.style.display = 'none';
  }
}

window.previewPDF = async function(id, btn){
  const p = projects.find(x => x.id === id);
  if(!p) return toast('Proyek tidak ditemukan', 'err');
  if(!p.before || !p.after) return toast('Lengkapi foto dulu!', 'err');
  if(typeof html2pdf === 'undefined') return toast('Library PDF belum siap. Coba lagi.', 'err');

  const origBtn = btn ? btn.innerHTML : '';
  if(btn){ btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Membuat PDF...'; }
  toast('Membuat PDF...');

  try {
    const result = await generatePDFBlob(p);
    if(currentPreviewPdf.blobUrl) URL.revokeObjectURL(currentPreviewPdf.blobUrl);
    currentPreviewPdf = { blobUrl: result.blobUrl, filename: result.filename, project: p };

    $('pdf-modal-title').textContent = `Preview: ${p.name}`;
    $('pdf-preview-frame').src = result.blobUrl;
    $('pdf-modal').classList.add('show');
    document.body.style.overflow = 'hidden';
    toast('PDF siap!', 'ok');
  } catch(err) {
    console.error(err);
    toast('Gagal buat PDF. Coba lagi.', 'err');
  } finally {
    if(btn){ btn.disabled = false; btn.innerHTML = origBtn; }
  }
};

window.tutupPreviewPDF = function(){
  $('pdf-modal').classList.remove('show');
  $('pdf-preview-frame').src = 'about:blank';
  document.body.style.overflow = '';
  const url = currentPreviewPdf.blobUrl;
  if(url){
    setTimeout(() => {
      URL.revokeObjectURL(url);
      if(currentPreviewPdf.blobUrl === url) currentPreviewPdf.blobUrl = null;
    }, 1000);
  }
};

window.downloadPDFPreview = function(){
  if(!currentPreviewPdf.blobUrl || !currentPreviewPdf.filename){
    return toast('Tidak ada PDF untuk disimpan', 'err');
  }
  const a = document.createElement('a');
  a.href = currentPreviewPdf.blobUrl;
  a.download = currentPreviewPdf.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  toast('PDF berhasil disimpan!', 'ok');
};

window.kirimPDFkeWA = async function(){
  if(!currentPreviewPdf.project || !currentPreviewPdf.blobUrl){
    return toast('Buat PDF dulu!', 'err');
  }
  const p = currentPreviewPdf.project;

  try {
    if(navigator.share && navigator.canShare){
      const resp = await fetch(currentPreviewPdf.blobUrl);
      const blob = await resp.blob();
      const file = new File([blob], currentPreviewPdf.filename, { type: 'application/pdf' });
      if(navigator.canShare({ files: [file] })){
        await navigator.share({
          files: [file],
          title: `Laporan ${p.name}`,
          text: `Laporan ${p.type} - ${p.name} (${formatDate(p.date)})`
        });
        toast('PDF berhasil dibagikan!', 'ok');
        return;
      }
    }
  } catch(err) {
    if(err.name === 'AbortError') return;
    console.warn('Web Share gagal:', err);
  }

  const a = document.createElement('a');
  a.href = currentPreviewPdf.blobUrl;
  a.download = currentPreviewPdf.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  const textWA = encodeURIComponent(
    `Halo Boss,\n\nBerikut laporan hasil *${p.type}* untuk proyek *${p.name}* pada ${formatDate(p.date)} pukul ${p.time}.\n\nPetugas: ${p.worker}\n${p.notes ? 'Catatan: ' + p.notes + '\n' : ''}\nFile PDF sudah tersimpan di folder Download, silakan lampirkan manual ke chat ini.\n\nTerima kasih.`
  );
  setTimeout(() => {
    window.open(`https://wa.me/?text=${textWA}`, '_blank');
    toast('PDF terunduh! Lampirkan ke WA.', 'ok');
  }, 600);
};

window.shareToWA = async function(id, btn){
  const p = projects.find(x => x.id === id);
  if(!p) return toast('Proyek tidak ditemukan', 'err');
  if(!p.before || !p.after) return toast('Lengkapi foto dulu sebelum share!', 'err');
  if(typeof html2pdf === 'undefined') return toast('Library PDF belum siap. Coba lagi.', 'err');

  const origBtn = btn ? btn.innerHTML : '';
  if(btn){ btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Membuat PDF...'; }
  toast('Membuat PDF...');

  try {
    const result = await generatePDFBlob(p);
    let shared = false;
    try {
      if(navigator.share && navigator.canShare){
        const file = new File([result.blob], result.filename, { type: 'application/pdf' });
        if(navigator.canShare({ files: [file] })){
          await navigator.share({
            files: [file],
            title: `Laporan ${p.name}`,
            text: `Laporan ${p.type} - ${p.name} (${formatDate(p.date)})`
          });
          shared = true;
          toast('PDF berhasil dibagikan!', 'ok');
        }
      }
    } catch(err) {
      if(err.name === 'AbortError') return;
      console.warn('Web Share gagal:', err);
    }

    if(!shared){
      const a = document.createElement('a');
      a.href = result.blobUrl;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(result.blobUrl), 5000);

      const textWA = encodeURIComponent(
        `Halo Boss,\n\nBerikut laporan hasil *${p.type}* untuk proyek *${p.name}* pada ${formatDate(p.date)} pukul ${p.time}.\n\nPetugas: ${p.worker}\n${p.notes ? 'Catatan: ' + p.notes + '\n' : ''}\nFile PDF sudah terunduh, silakan lampirkan manual ke chat ini.\n\nTerima kasih.`
      );
      setTimeout(() => {
        window.open(`https://wa.me/?text=${textWA}`, '_blank');
        toast('PDF terunduh! Lampirkan ke WA.', 'ok');
      }, 600);
    } else {
      setTimeout(() => URL.revokeObjectURL(result.blobUrl), 5000);
    }
  } catch(err) {
    console.error(err);
    toast('Gagal buat PDF. Coba lagi.', 'err');
  } finally {
    if(btn){ btn.disabled = false; btn.innerHTML = origBtn; }
  }
};

/* ================= EXPORT EXCEL ================= */
window.exportExcel = function(){
  if(!projects.length) return toast('Belum ada data', 'err');
  const rows = [['No','Nama Proyek','Jenis Cleaning','Tanggal','Jam','Petugas','Catatan','Status','Foto Before','Foto After']];
  projects.forEach((p, i) => {
    const st = getStatus(p);
    const stLabel = st === 'done' ? 'Selesai' : st === 'overdue' ? 'Overdue' : st === 'today' ? 'Hari Ini' : 'Terjadwal';
    rows.push([i+1, p.name||'', p.type||'', p.date||'', p.time||'', p.worker||'', p.notes||'', stLabel, p.before?'Ada':'Tidak', p.after?'Ada':'Tidak']);
  });
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `CleaningManager_${todayStr()}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast('Excel berhasil diunduh!', 'ok');
};

window.exportPDFAll = async function(){
  if(!projects.length) return toast('Belum ada data', 'err');
  if(typeof html2pdf === 'undefined') return toast('Library PDF belum siap', 'err');
  if(!confirm(`Export ${projects.length} proyek ke PDF? Prosesnya agak lama.`)) return;

  toast('Membuat PDF...');
  try {
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'padding:24px;font-family:sans-serif;background:#fff;color:#000';
    wrapper.innerHTML = `
      <h1 style="text-align:center;margin-bottom:4px">LAPORAN CLEANING MANAGER</h1>
      <p style="text-align:center;font-size:12px;color:#555;margin-bottom:20px">Dibuat: ${new Date().toLocaleString('id-ID')}</p>
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="background:#2563eb;color:#fff">
          <th style="padding:8px;border:1px solid #ccc;text-align:left">No</th>
          <th style="padding:8px;border:1px solid #ccc;text-align:left">Proyek</th>
          <th style="padding:8px;border:1px solid #ccc;text-align:left">Jenis</th>
          <th style="padding:8px;border:1px solid #ccc;text-align:left">Tanggal</th>
          <th style="padding:8px;border:1px solid #ccc;text-align:left">Petugas</th>
          <th style="padding:8px;border:1px solid #ccc;text-align:left">Status</th>
        </tr></thead>
        <tbody>
          ${projects.map((p, i) => {
            const st = getStatus(p);
            const stLabel = st === 'done' ? 'Selesai' : st === 'overdue' ? 'Overdue' : st === 'today' ? 'Hari Ini' : 'Terjadwal';
            return `<tr>
              <td style="padding:6px;border:1px solid #ccc">${i+1}</td>
              <td style="padding:6px;border:1px solid #ccc">${escapeHtml(p.name)}</td>
              <td style="padding:6px;border:1px solid #ccc">${escapeHtml(p.type)}</td>
              <td style="padding:6px;border:1px solid #ccc">${escapeHtml(p.date)} ${escapeHtml(p.time)}</td>
              <td style="padding:6px;border:1px solid #ccc">${escapeHtml(p.worker)}</td>
              <td style="padding:6px;border:1px solid #ccc">${stLabel}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    document.body.appendChild(wrapper);
    await html2pdf().set({
      margin: 10,
      filename: `CleaningManager_All_${todayStr()}.pdf`,
      image: {type: 'jpeg', quality: 0.95},
      html2canvas: {scale: 2, useCORS: true, logging: false},
      jsPDF: {unit: 'mm', format: 'a4', orientation: 'portrait'}
    }).from(wrapper).save();
    document.body.removeChild(wrapper);
    toast('PDF semua proyek berhasil diunduh!', 'ok');
  } catch(err) {
    toast('Gagal buat PDF', 'err');
  }
};

/* ================= BACKUP / RESTORE ================= */
window.backupJSON = function(){
  if(!projects.length) return toast('Belum ada data', 'err');
  try {
    const backup = { app: 'CleaningManager', version: 4, exportedAt: new Date().toISOString(), count: projects.length, data: projects };
    const json = JSON.stringify(backup, null, 2);
    const blob = new Blob([json], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `CleaningManager_Backup_${todayStr()}.json`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Backup berhasil diunduh!', 'ok');
  } catch(err) { toast('Gagal backup', 'err'); }
};

$('file-restore').addEventListener('change', async function(e){
  const file = e.target.files[0];
  if(!file) return;
  if(file.size > 50 * 1024 * 1024){ toast('File terlalu besar (max 50MB)', 'err'); this.value = ''; return; }
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const parsed = JSON.parse(ev.target.result);
      let imported = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.data) ? parsed.data : null);
      if(!imported) throw new Error('Format tidak dikenali');
      const valid = imported.filter(p => p && typeof p === 'object' && p.name && p.date && p.worker);
      if(!valid.length) return toast('Tidak ada data valid', 'err');
      const batch = writeBatch(db);
      let added = 0;
      valid.forEach(p => {
        const ref = doc(collection(db, 'projects'));
        batch.set(ref, {
          name: p.name, type: p.type || 'Daily Cleaning',
          date: p.date, time: p.time || '08:00',
          worker: p.worker, notes: p.notes || '',
          before: p.before || null, after: p.after || null,
          createdAt: p.createdAt || new Date().toISOString(),
          imported: true
        });
        added++;
      });
      await batch.commit();
      toast(`${added} proyek berhasil di-restore!`, 'ok');
    } catch(err) { toast('File tidak valid', 'err'); }
  };
  reader.onerror = () => toast('Gagal baca file', 'err');
  reader.readAsText(file);
  this.value = '';
});

/* ================= STATS DETAIL ================= */
function renderStatsDetail(){
  const totalSize = (JSON.stringify(projects).length / 1024).toFixed(1);
  const withPhotos = projects.filter(p => p.before && p.after).length;
  const noPhotos = projects.length - withPhotos;
  $('stats-detail').innerHTML = `
    <div><b>Total proyek:</b> ${projects.length}</div>
    <div><b>Dengan foto lengkap:</b> ${withPhotos}</div>
    <div><b>Belum ada foto:</b> ${noPhotos}</div>
    <div><b>Ukuran data:</b> ~${totalSize} KB (di server)</div>
  `;
}

/* ================= HAPUS SEMUA ================= */
window.hapusSemuaData = async function(){
  if(projects.length === 0) return toast('Data kosong', 'err');
  if(!confirm(`Hapus SEMUA ${projects.length} proyek? Tidak bisa dibatalkan!\n\nDisarankan backup dulu.`)) return;
  if(!confirm('Yakin? Klik OK untuk konfirmasi terakhir.')) return;
  try {
    const batch = writeBatch(db);
    projects.forEach(p => batch.delete(doc(db, 'projects', p.id)));
    await batch.commit();
    toast('Semua data dihapus', 'ok');
  } catch(e) {
    toast('Gagal hapus: ' + e.message, 'err');
  }
};

/* ================= INIT ================= */
window.addEventListener('DOMContentLoaded', () => {
  $('year').textContent = new Date().getFullYear();
  $('f-date').value = todayStr();
  $('f-time').value = nowTimeStr();
});
