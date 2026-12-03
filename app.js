// app.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, addDoc, getDocs, query, orderBy, doc, updateDoc, deleteDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";

// ==========================================
// 1. KONFIGURASI FIREBASE (GANTI DENGAN PUNYA ANDA)
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSy...", // Ganti
  authDomain: "cleaning-manager.firebaseapp.com", // Ganti
  projectId: "cleaning-manager", // Ganti
  storageBucket: "cleaning-manager.appspot.com", // Ganti
  messagingSenderId: "123456789", // Ganti
  appId: "1:123456789:web:abcdef" // Ganti
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

// State Global
let projects = [];
let currentFilter = 'all';
let currentPhotoProjectId = null;

// ==========================================
// 2. LOGIKA LOGIN & AUTH
// ==========================================
window.doLogin = async function() {
    // Untuk demo, kita hardcode email. Nanti bisa diganti input email di HTML.
    const email = "tim@cleaning.com"; 
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login');
    const errDiv = document.getElementById('login-error');
    
    btn.innerHTML = '<span class="spinner"></span> Memuat...';
    errDiv.innerText = "";

    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
        errDiv.innerText = "Password salah atau akses ditolak.";
        btn.innerHTML = 'Masuk';
    }
}

window.doLogout = async function() {
    await signOut(auth);
    location.reload();
}

onAuthStateChanged(auth, (user) => {
    if (user) {
        document.getElementById('view-login').style.display = 'none';
        document.getElementById('app-main').style.display = 'block';
        loadProjects(); 
    } else {
        document.getElementById('view-login').style.display = 'flex';
        document.getElementById('app-main').style.display = 'none';
    }
});

// ==========================================
// 3. FUNGSI CRUD (FIRESTORE)
// ==========================================
async function loadProjects() {
    const listDiv = document.getElementById('project-list');
    listDiv.innerHTML = '<div class="empty"><p>Memuat data dari server...</p></div>';
    
    try {
        const q = query(collection(db, "projects"), orderBy("createdAt", "desc"));
        const querySnapshot = await getDocs(q);
        projects = [];
        querySnapshot.forEach((doc) => {
            projects.push({ id: doc.id, ...doc.data() });
        });
        renderProjects();
        updateStats();
    } catch (e) {
        console.error("Error loading: ", e);
        listDiv.innerHTML = '<div class="empty"><p>Gagal memuat data. Cek koneksi internet.</p></div>';
    }
}

// Simpan Proyek Baru
document.getElementById('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-submit');
    btn.innerHTML = '<span class="spinner"></span> Menyimpan...';
    btn.disabled = true;

    const newProject = {
        name: document.getElementById('f-name').value,
        type: document.getElementById('f-type').value,
        date: document.getElementById('f-date').value,
        time: document.getElementById('f-time').value,
        worker: document.getElementById('f-worker').value,
        notes: document.getElementById('f-notes').value,
        status: 'scheduled', 
        beforeImg: '',
        afterImg: '',
        createdAt: new Date().toISOString(),
    };

    try {
        await addDoc(collection(db, "projects"), newProject);
        alert("Proyek berhasil disimpan!");
        document.getElementById('project-form').reset();
        switchTab('list');
        loadProjects();
    } catch (error) {
        console.error("Error adding document: ", error);
        alert("Gagal menyimpan proyek.");
    } finally {
        btn.innerHTML = '<svg><use href="#i-check"/></svg> Simpan Proyek';
        btn.disabled = false;
    }
});

// ==========================================
// 4. FUNGSI RENDER UI (DARI HTML ANDA)
// ==========================================
window.renderProjects = function() {
    const list = document.getElementById('project-list');
    const today = new Date().toISOString().split('T')[0];

    // Filter Data
    let filtered = projects.filter(p => {
        if (currentFilter === 'all') return true;
        if (currentFilter === 'today') return p.date === today;
        if (currentFilter === 'overdue') return p.date < today && p.status !== 'done';
        if (currentFilter === 'pending') return p.status !== 'done';
        if (currentFilter === 'done') return p.status === 'done';
        return p.type === currentFilter;
    });

    if (filtered.length === 0) {
        list.innerHTML = '<div class="empty"><svg><use href="#i-file"/></svg><p>Tidak ada proyek di kategori ini.</p></div>';
        return;
    }
    
    let html = '';
    filtered.forEach(p => {
        // Tentukan class status
        let statusClass = 'status-scheduled';
        if (p.status === 'done') statusClass = 'status-done';
        else if (p.date < today) statusClass = 'status-overdue';
        else if (p.date === today) statusClass = 'status-today';

        // Format tanggal
        const dateObj = new Date(p.date);
        const dateStr = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

        // Foto
        let photosHtml = '';
        if (p.beforeImg || p.afterImg) {
            photosHtml += '<div class="photos-wrap">';
            if (p.beforeImg) photosHtml += `<div class="photo-item"><span>Before</span><img src="${p.beforeImg}" onclick="openImg('${p.beforeImg}')" alt="Before"></div>`;
            if (p.afterImg) photosHtml += `<div class="photo-item"><span>After</span><img src="${p.afterImg}" onclick="openImg('${p.afterImg}')" alt="After"></div>`;
            photosHtml += '</div>';
        }

        html += `
        <div class="card ${statusClass}">
            <div class="card-header">
                <div style="flex:1">
                    <div class="card-title">${p.name}</div>
                    <div>
                        <span class="badge bg-${p.type.split(' ')[0].toLowerCase()}">${p.type}</span>
                        ${p.status === 'done' ? '<span class="badge bg-done">Selesai</span>' : ''}
                    </div>
                </div>
                <button class="btn btn-delete" onclick="hapusProyek('${p.id}')" aria-label="Hapus"><svg><use href="#i-trash"/></svg></button>
            </div>
            <div class="card-info">
                <svg class="icon-sm"><use href="#i-calendar"/></svg> ${dateStr} • ${p.time}<br>
                <svg class="icon-sm"><use href="#i-user"/></svg> ${p.worker}<br>
                ${p.notes ? `<svg class="icon-sm"><use href="#i-file"/></svg> ${p.notes}` : ''}
            </div>
            ${photosHtml}
            <div class="btn-row-card">
                <button class="btn btn-outline" onclick="bukaModalFoto('${p.id}')"><svg><use href="#i-camera"/></svg> ${(p.beforeImg && p.afterImg) ? 'Ganti Foto' : 'Lengkapi Foto'}</button>
                ${p.status !== 'done' ? `<button class="btn btn-primary" onclick="tandaiSelesai('${p.id}')" style="margin-top:8px"><svg><use href="#i-check-circle"/></svg> Tandai Selesai</button>` : ''}
                <button class="btn btn-share" onclick="shareWA('${p.id}')" style="margin-top:8px"><svg><use href="#i-wa"/></svg> Kirim WA</button>
            </div>
        </div>`;
    });
    list.innerHTML = html;
}

// ==========================================
// 5. FITUR UPDATE STATUS & FOTO
// ==========================================
window.tandaiSelesai = async function(id) {
    if (!confirm("Tandai proyek ini selesai?")) return;
    try {
        await updateDoc(doc(db, "projects", id), { status: 'done' });
        loadProjects(); // Refresh data
        showToast('Proyek ditandai selesai!', 'ok');
    } catch (e) {
        alert("Gagal update status.");
    }
}

// Modal Foto
window.bukaModalFoto = function(id) {
    currentPhotoProjectId = id;
    const p = projects.find(x => x.id === id);
    document.getElementById('photo-modal-info').innerText = `Proyek: ${p.name}`;
    document.getElementById('m-prev-before').style.display = 'none';
    document.getElementById('m-prev-after').style.display = 'none';
    document.getElementById('m-before').value = '';
    document.getElementById('m-after').value = '';
    document.getElementById('photo-modal').classList.add('show');
}

window.tutupModalFoto = function() {
    document.getElementById('photo-modal').classList.remove('show');
}

// Simpan Foto ke Firebase Storage
window.simpanFoto = async function() {
    const beforeFile = document.getElementById('m-before').files[0];
    const afterFile = document.getElementById('m-after').files[0];
    
    if (!beforeFile && !afterFile) return alert("Pilih minimal satu foto.");

    const btn = document.querySelector('#photo-modal .btn-primary');
    btn.innerHTML = '<span class="spinner"></span> Uploading...';
    btn.disabled = true;

    let updateData = {};

    try {
        if (beforeFile) {
            const refBefore = ref(storage, `projects/${currentPhotoProjectId}/before.jpg`);
            await uploadBytes(refBefore, beforeFile);
            updateData.beforeImg = await getDownloadURL(refBefore);
        }
        if (afterFile) {
            const refAfter = ref(storage, `projects/${currentPhotoProjectId}/after.jpg`);
            await uploadBytes(refAfter, afterFile);
            updateData.afterImg = await getDownloadURL(refAfter);
        }

        await updateDoc(doc(db, "projects", currentPhotoProjectId), updateData);
        showToast('Foto berhasil diupload!', 'ok');
        tutupModalFoto();
        loadProjects();
    } catch (e) {
        console.error(e);
        alert("Gagal upload foto. Cek aturan Storage Firebase.");
    } finally {
        btn.innerHTML = '<svg><use href="#i-check"/></svg> Simpan Foto';
        btn.disabled = false;
    }
}

// Preview image di modal
document.getElementById('m-before').addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (file) {
        document.getElementById('m-prev-before').src = URL.createObjectURL(file);
        document.getElementById('m-prev-before').style.display = 'block';
    }
});
document.getElementById('m-after').addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (file) {
        document.getElementById('m-prev-after').src = URL.createObjectURL(file);
        document.getElementById('m-prev-after').style.display = 'block';
    }
});

// ==========================================
// 6. UTILITY & UI BANTUAN
// ==========================================
window.switchTab = function(tabName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-' + tabName).classList.add('active');
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelector(`.tab[data-tab="${tabName}"]`).classList.add('active');
}

window.setFilter = function(filter, btn) {
    currentFilter = filter;
    document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    renderProjects();
}

window.hapusProyek = async function(id) {
    if (!confirm("Hapus proyek ini permanen?")) return;
    try {
        await deleteDoc(doc(db, "projects", id));
        loadProjects();
        showToast('Proyek dihapus', 'ok');
    } catch (e) {
        alert("Gagal hapus.");
    }
}

window.openImg = function(src) {
    document.getElementById('modal-img').src = src;
    document.getElementById('img-modal').classList.add('show');
}

window.shareWA = function(id) {
    const p = projects.find(x => x.id === id);
    const text = `*Laporan Cleaning*\nLokasi: ${p.name}\nTanggal: ${p.date}\nPetugas: ${p.worker}\nStatus: ${p.status === 'done' ? '✅ Selesai' : '⏳ Belum'}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

function updateStats() {
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('stat-total').innerText = projects.length;
    document.getElementById('stat-today').innerText = projects.filter(p => p.date === today).length;
    document.getElementById('stat-done').innerText = projects.filter(p => p.status === 'done').length;
    document.getElementById('stat-overdue').innerText = projects.filter(p => p.date < today && p.status !== 'done').length;
    document.getElementById('headerPill').innerText = `${projects.length} Proyek`;
}

window.showToast = function(msg, type='ok') {
    const box = document.getElementById('toastBox');
    box.innerText = msg;
    box.className = `toast show ${type}`;
    setTimeout(() => box.classList.remove('show'), 3000);
}

// Set tahun di footer
document.getElementById('year').innerText = new Date().getFullYear();
