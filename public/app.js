// Key for local storage auth and polling state
const AUTH_KEY = 'admin_token';
const POLLED_LOCAL_KEY = 'osis_voted_polls';
const UPVOTED_LOCAL_KEY = 'osis_upvoted_feedbacks';

// Init socket
const socket = io();

// Category HSL / Hex Colors (matching style.css)
const categoryColors = {
    fasilitas: '#f43f5e', // Rose
    kegiatan: '#3b82f6',  // Blue
    kurikulum: '#10b981', // Emerald
    pelayanan: '#f59e0b', // Amber
    lainnya: '#8b5cf6'    // Violet
};

// Global variables for lists & charts
let publicFeedbacks = [];
let dashboardFeedbacks = [];
let categoryChartInstance = null;
let publicCategoryChartInstance = null;

// Filtering states
let currentFilters = { search: '', category: 'all', status: 'all', sort: 'date-desc' };
let publicFilters = { search: '', category: 'all' };

let audioEnabled = true;
let editingFeedbackId = null;

// Helper wrapper for admin fetch requests (appends Token Header)
async function adminFetch(url, options = {}) {
    const token = sessionStorage.getItem(AUTH_KEY);
    options.headers = options.headers || {};
    if (token) {
        options.headers['Authorization'] = `Bearer ${token}`;
    }
    
    try {
        const res = await fetch(url, options);
        if (res.status === 401) {
            showToast('Sesi administrator berakhir. Silakan login kembali.', 'error');
            sessionStorage.removeItem(AUTH_KEY);
            checkAdminAuth();
            throw new Error('Unauthorized');
        }
        return res;
    } catch (e) {
        console.error('Fetch error:', e);
        throw e;
    }
}

// Audio Chime Synthesizer
function playChime() {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc1 = audioCtx.createOscillator();
        const gain1 = audioCtx.createGain();
        osc1.connect(gain1);
        gain1.connect(audioCtx.destination);
        osc1.frequency.value = 659.25; // E5
        osc1.type = 'sine';
        
        const osc2 = audioCtx.createOscillator();
        const gain2 = audioCtx.createGain();
        osc2.connect(gain2);
        gain2.connect(audioCtx.destination);
        osc2.frequency.value = 880.00; // A5
        osc2.type = 'sine';

        const now = audioCtx.currentTime;
        gain1.gain.setValueAtTime(0, now);
        gain1.gain.linearRampToValueAtTime(0.15, now + 0.05);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        
        gain2.gain.setValueAtTime(0, now + 0.12);
        gain2.gain.linearRampToValueAtTime(0.2, now + 0.17);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        
        osc1.start(now);
        osc1.stop(now + 0.4);
        osc2.start(now + 0.12);
        osc2.stop(now + 0.6);
    } catch (e) {
        console.warn('Audio Context blocked:', e);
    }
}

// Toast Manager
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    let icon = '🔔';
    if (type === 'success') icon = '✨';
    if (type === 'error') icon = '⚠️';
    
    toast.innerHTML = `<span>${icon}</span> <div>${message}</div>`;
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'toastIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) reverse';
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}

// Format date (Indonesian format)
function formatDate(dateInput) {
    const date = new Date(dateInput);
    return date.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

// ==========================================
// SOCKET SYNCHRONIZATIONS (ALL VIEWS)
// ==========================================

socket.on('userCountUpdate', (data) => {
    const el = document.getElementById('online-count');
    if (el) el.textContent = data.count;
    
    const pubActiveEl = document.getElementById('pub-stat-active');
    if (pubActiveEl) pubActiveEl.textContent = data.count;
});

// ==========================================
// STUDENT SCREEN LOGIC (index.html)
// ==========================================

// Load public statistics, announcements, polls and draw public category chart
async function loadPublicStats() {
    try {
        const res = await fetch('/api/feedbacks');
        publicFeedbacks = await res.json();
        
        // Update stats cards
        const totalEl = document.getElementById('pub-stat-total');
        const resolvedEl = document.getElementById('pub-stat-resolved');
        if (totalEl) totalEl.textContent = publicFeedbacks.length;
        if (resolvedEl) resolvedEl.textContent = publicFeedbacks.filter(f => f.status === 'resolved').length;
        
        // Render public list timeline
        renderPublicFeedbackFeed();

        // Calculate categories count
        const categories = ['fasilitas', 'kegiatan', 'kurikulum', 'pelayanan', 'lainnya'];
        const counts = categories.map(cat => publicFeedbacks.filter(f => f.category === cat).length);
        
        // Render ChartJS on Landing Page
        const ctx = document.getElementById('publicCategoryChart');
        if (!ctx) return;

        if (publicCategoryChartInstance) {
            publicCategoryChartInstance.data.datasets[0].data = counts;
            publicCategoryChartInstance.update();
        } else {
            publicCategoryChartInstance = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Fasilitas', 'Kegiatan', 'Kurikulum', 'Pelayanan', 'Lainnya'],
                    datasets: [{
                        data: counts,
                        backgroundColor: [
                            categoryColors.fasilitas,
                            categoryColors.kegiatan,
                            categoryColors.kurikulum,
                            categoryColors.pelayanan,
                            categoryColors.lainnya
                        ],
                        borderWidth: 2,
                        borderColor: '#05070f',
                        hoverOffset: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: true,
                            position: 'right',
                            labels: {
                                color: '#94a3b8',
                                font: {
                                    family: 'Plus Jakarta Sans',
                                    size: 10
                                }
                            }
                        },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    return ` ${context.label}: ${context.raw} laporan`;
                                }
                            }
                        }
                    },
                    cutout: '60%'
                }
            });
        }
    } catch (e) {
        console.warn('Failed to load public stats:', e);
    }
}

// Render student feedback feed
function renderPublicFeedbackFeed() {
    const stream = document.getElementById('public-feedback-stream');
    if (!stream) return;

    // Filter public items
    let filtered = publicFeedbacks.filter(item => item.isPublic === true);

    // Apply search and category filtering
    filtered = filtered.filter(item => {
        const matchesSearch = item.name.toLowerCase().includes(publicFilters.search.toLowerCase()) || 
                              item.message.toLowerCase().includes(publicFilters.search.toLowerCase()) ||
                              (item.notes && item.notes.toLowerCase().includes(publicFilters.search.toLowerCase()));
        const matchesCategory = publicFilters.category === 'all' || item.category === publicFilters.category;
        
        return matchesSearch && matchesCategory;
    });

    if (filtered.length === 0) {
        stream.innerHTML = `
            <div class="empty-placeholder">
                <span class="empty-icon">📂</span>
                <p class="empty-text">Belum ada aspirasi publik yang dibagikan.</p>
            </div>
        `;
        return;
    }

    const votedList = getUpvotedFeedbacks();

    stream.innerHTML = filtered.map(item => {
        const firstLetter = item.name.charAt(0).toUpperCase();
        const hasNotes = item.notes && item.notes.trim().length > 0;
        const hasUpvoted = votedList[item._id] === true;
        
        return `
            <div class="feedback-card" id="public-card-${item._id}">
                <div class="feedback-header">
                    <div class="user-info">
                        <div class="user-avatar" ${item.isAnonymous ? 'style="background: rgba(148, 163, 184, 0.1); color: var(--text-muted);"' : ''}>
                            ${item.isAnonymous ? '?' : firstLetter}
                        </div>
                        <div class="user-details">
                            <span class="user-name" ${item.isAnonymous ? 'style="color: var(--text-muted); opacity: 0.8;"' : ''}>${item.name}</span>
                            <span class="feedback-time">🕒 ${formatDate(item.timestamp)}</span>
                        </div>
                    </div>
                    <div class="feedback-meta-badges">
                        <span class="badge badge-${item.category}">${item.category}</span>
                        <span class="badge badge-${item.status}">${translateStatus(item.status)}</span>
                        ${item.upvotes > 0 ? `<span class="badge" style="background: rgba(217, 70, 239, 0.08); color: #f0abfc; border: 1px solid rgba(217, 70, 239, 0.15);">🔥 ${item.upvotes} Dukungan</span>` : ''}
                    </div>
                </div>
                <div class="feedback-body">${escapeHTML(item.message)}</div>
                
                ${hasNotes ? `
                    <div class="admin-notes-section">
                        <div class="admin-notes-header">Tanggapan OSIS:</div>
                        <div class="admin-notes-content">${escapeHTML(item.notes)}</div>
                    </div>
                ` : ''}

                <div style="display: flex; justify-content: flex-end; align-items: center; margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid rgba(255,255,255,0.04);">
                    ${hasUpvoted ? `
                        <span style="font-size: 0.85rem; color: #f0abfc; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem;">
                            💜 Didukung (${item.upvotes})
                        </span>
                    ` : `
                        <button class="btn btn-secondary" style="padding: 0.4rem 0.85rem; font-size: 0.8rem; height: 30px; border-radius: 8px;" onclick="upvoteFeedback('${item._id}')">
                            👍 Dukung (${item.upvotes})
                        </button>
                    `}
                </div>
            </div>
        `;
    }).join('');
}

function getUpvotedFeedbacks() {
    try {
        return JSON.parse(localStorage.getItem(UPVOTED_LOCAL_KEY) || '{}');
    } catch (e) {
        return {};
    }
}

window.upvoteFeedback = async function(id) {
    const votedList = getUpvotedFeedbacks();
    if (votedList[id]) return; // prevent double vote trigger on same tab

    try {
        const res = await fetch(`/api/feedbacks/${id}/upvote`, { method: 'POST' });
        if (res.ok) {
            votedList[id] = true;
            localStorage.setItem(UPVOTED_LOCAL_KEY, JSON.stringify(votedList));
            
            // Local update list
            const idx = publicFeedbacks.findIndex(item => item._id === id);
            if (idx !== -1) {
                publicFeedbacks[idx].upvotes += 1;
            }
            renderPublicFeedbackFeed();
            showToast('Dukungan berhasil ditambahkan!', 'success');
        }
    } catch (e) {
        showToast('Koneksi gagal saat mengirim dukungan.', 'error');
    }
};

function initStudentForm() {
    const form = document.getElementById('feedback-form');
    const nameInput = document.getElementById('student-name');
    const messageInput = document.getElementById('student-message');
    const categorySelect = document.getElementById('feedback-category');
    const anonymousToggle = document.getElementById('is-anonymous');
    const publicToggle = document.getElementById('is-public');
    const charCounter = document.getElementById('char-count');
    const typingIndicator = document.getElementById('typing-indicator');
    const typingText = document.getElementById('typing-text');
    
    if (!form) return;

    // Load Initial Public UI
    loadPublicStats();
    loadAnnouncements();
    loadActivePoll();

    // Filters for Public Feed list
    const pubSearch = document.getElementById('public-search');
    pubSearch.addEventListener('input', (e) => {
        publicFilters.search = e.target.value;
        renderPublicFeedbackFeed();
    });

    const pubCategory = document.getElementById('public-filter-category');
    pubCategory.addEventListener('change', (e) => {
        publicFilters.category = e.target.value;
        renderPublicFeedbackFeed();
    });

    // Typing Event Emission
    let typingTimeout;
    const emitTyping = () => {
        socket.emit('typing', {
            name: nameInput.value.trim(),
            isAnonymous: anonymousToggle.checked
        });
        
        clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => {
            socket.emit('stopTyping');
        }, 2000);
    };

    messageInput.addEventListener('input', () => {
        const length = messageInput.value.length;
        charCounter.textContent = length;
        if (length > 450) charCounter.className = 'char-counter limit-near';
        else if (length >= 500) charCounter.className = 'char-counter limit-reached';
        else charCounter.className = 'char-counter';

        if (messageInput.value.length > 2) {
            emitTyping();
        }
    });

    messageInput.addEventListener('blur', () => {
        clearTimeout(typingTimeout);
        socket.emit('stopTyping');
    });

    anonymousToggle.addEventListener('change', () => {
        if (anonymousToggle.checked) {
            nameInput.value = '';
            nameInput.disabled = true;
            nameInput.placeholder = 'Disamarkan oleh sistem';
            nameInput.removeAttribute('required');
        } else {
            nameInput.disabled = false;
            nameInput.placeholder = 'Ketik nama lengkap Anda...';
            nameInput.setAttribute('required', 'true');
        }
        if (messageInput.value.length > 2) emitTyping();
    });

    // Receive typing states
    socket.on('userTyping', (data) => {
        const othersTyping = data.list.filter(n => n !== (anonymousToggle.checked ? 'Siswa Anonim' : nameInput.value.trim()));
        if (othersTyping.length > 0) {
            typingText.textContent = othersTyping.length === 1 
                ? `${othersTyping[0]} sedang mengetik aspirasi...` 
                : `${othersTyping.length} siswa sedang mengetik aspirasi...`;
            typingIndicator.classList.add('active');
        }
    });

    socket.on('userStoppedTyping', (data) => {
        const othersTyping = data.list.filter(n => n !== (anonymousToggle.checked ? 'Siswa Anonim' : nameInput.value.trim()));
        if (othersTyping.length === 0) {
            typingIndicator.classList.remove('active');
        } else {
            typingText.textContent = othersTyping.length === 1 
                ? `${othersTyping[0]} sedang mengetik aspirasi...` 
                : `${othersTyping.length} siswa sedang mengetik aspirasi...`;
        }
    });

    // Submission
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const messageText = messageInput.value.trim();
        if (messageText.length < 10) {
            showToast('Pesan kritik/saran minimal harus 10 karakter.', 'error');
            return;
        }

        const payload = {
            name: anonymousToggle.checked ? 'Siswa Anonim' : nameInput.value.trim(),
            isAnonymous: anonymousToggle.checked,
            category: categorySelect.value,
            message: messageText,
            isPublic: publicToggle.checked
        };

        try {
            const res = await fetch('/api/feedbacks', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                messageInput.value = '';
                charCounter.textContent = '0';
                if (!anonymousToggle.checked) nameInput.value = '';
                
                socket.emit('stopTyping');
                showToast('Kritik dan saran berhasil terkirim ke database MongoDB OSIS!', 'success');
                
                const submitBtn = form.querySelector('.btn-primary');
                submitBtn.style.transform = 'scale(0.95)';
                setTimeout(() => submitBtn.style.transform = '', 150);
            } else {
                const err = await res.json();
                showToast(err.error || 'Gagal mengirim laporan.', 'error');
            }
        } catch (err) {
            showToast('Koneksi server gagal. Coba lagi nanti.', 'error');
        }
    });

    // Socket Events
    socket.on('newFeedback', (fb) => {
        playChime();
        showToast('✨ Seseorang baru saja menyampaikan kritik/saran baru!', 'success');
        loadPublicStats();
    });

    socket.on('updatedFeedback', (fb) => {
        loadPublicStats();
    });

    socket.on('deletedFeedback', (id) => {
        loadPublicStats();
    });

    socket.on('upvoteUpdated', (data) => {
        // Sync public feed vote counts immediately
        const idx = publicFeedbacks.findIndex(item => item._id === data.id);
        if (idx !== -1) {
            publicFeedbacks[idx].upvotes = data.upvotes;
            renderPublicFeedbackFeed();
        }
    });

    socket.on('newAnnouncement', (ann) => {
        playChime();
        showToast(`📢 Pengumuman Baru: "${ann.title}"`, 'info');
        loadAnnouncements();
    });

    socket.on('newPoll', (poll) => {
        playChime();
        showToast('🗳️ OSIS menerbitkan polling baru! Ayo berikan suaramu.', 'info');
        renderPollCard(poll);
    });

    socket.on('updatedPoll', (poll) => {
        renderPollCard(poll);
    });
}

// Fetch and render OSIS announcements
async function loadAnnouncements() {
    const container = document.getElementById('announcements-container');
    if (!container) return;

    try {
        const res = await fetch('/api/announcements');
        const announcements = await res.json();
        
        if (announcements.length === 0) {
            container.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1rem 0;">Belum ada pengumuman resmi dari OSIS.</div>`;
            return;
        }

        container.innerHTML = announcements.map(ann => `
            <div class="ann-card">
                <div class="ann-header">
                    <span class="ann-title">${escapeHTML(ann.title)}</span>
                    <span class="ann-time">📅 ${formatDate(ann.timestamp)}</span>
                </div>
                <div class="ann-content">${escapeHTML(ann.content)}</div>
            </div>
        `).join('');
    } catch (e) {
        container.innerHTML = `<div style="color: var(--color-fasilitas); font-size: 0.85rem; text-align: center; padding: 1rem 0;">Gagal memuat pengumuman.</div>`;
    }
}

// Fetch and render Quick Polls
async function loadActivePoll() {
    try {
        const res = await fetch('/api/polls');
        const poll = await res.json();
        renderPollCard(poll);
    } catch (e) {
        const container = document.getElementById('poll-container');
        if (container) container.innerHTML = `<div style="color: var(--color-fasilitas); font-size: 0.85rem; text-align: center; padding: 1rem 0;">Gagal memuat polling.</div>`;
    }
}

function getVotedPolls() {
    try {
        return JSON.parse(localStorage.getItem(POLLED_LOCAL_KEY) || '{}');
    } catch (e) {
        return {};
    }
}

function renderPollCard(poll) {
    const container = document.getElementById('poll-container');
    if (!container) return;

    if (!poll) {
        container.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1rem 0;">Tidak ada polling aktif minggu ini.</div>`;
        return;
    }

    const votedPolls = getVotedPolls();
    const hasVoted = votedPolls[poll._id] !== undefined;
    const totalVotes = poll.options.reduce((sum, opt) => sum + opt.votes, 0);

    let html = `<h4 class="poll-question">${escapeHTML(poll.question)}</h4>`;
    html += `<div class="poll-options">`;

    poll.options.forEach((opt, idx) => {
        const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
        const isSelected = votedPolls[poll._id] === idx;
        
        if (hasVoted) {
            html += `
                <div class="poll-opt-btn" style="cursor: default; pointer-events: none; border-color: ${isSelected ? 'var(--accent-secondary)' : 'var(--border-color)'}">
                    <div class="poll-opt-fill" style="width: ${pct}%;"></div>
                    <span class="poll-opt-text" style="color: ${isSelected ? '#f5d0fe' : 'var(--text-main)'}">
                        ${isSelected ? '✅ ' : ''}${escapeHTML(opt.text)}
                    </span>
                    <span class="poll-opt-stats">${pct}% (${opt.votes} suara)</span>
                </div>
            `;
        } else {
            html += `
                <button class="poll-opt-btn" onclick="castPollVote('${poll._id}', ${idx})">
                    <span class="poll-opt-text">${escapeHTML(opt.text)}</span>
                    <span class="poll-opt-stats">Pilih</span>
                </button>
            `;
        }
    });

    html += `</div>`;

    if (hasVoted) {
        html += `<div class="poll-voted-badge">💜 Terima kasih! Pilihan Anda telah tercatat. Total: ${totalVotes} suara.</div>`;
    }

    container.innerHTML = html;
}

window.castPollVote = async function(pollId, optionIndex) {
    try {
        const res = await fetch(`/api/polls/${pollId}/vote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ optionIndex })
        });
        
        if (res.ok) {
            const updatedPoll = await res.json();
            const votedPolls = getVotedPolls();
            votedPolls[pollId] = optionIndex;
            localStorage.setItem(POLLED_LOCAL_KEY, JSON.stringify(votedPolls));
            renderPollCard(updatedPoll);
            showToast('Suaramu berhasil direkam!', 'success');
        } else {
            showToast('Gagal memproses voting.', 'error');
        }
    } catch (e) {
        showToast('Koneksi gagal saat voting.', 'error');
    }
};

// ==========================================
// OSIS MONITORING DASHBOARD (dashboard.html)
// ==========================================
function checkAdminAuth() {
    const token = sessionStorage.getItem(AUTH_KEY);
    const authOverlay = document.getElementById('auth-overlay');
    if (!authOverlay) return;

    if (!token) {
        authOverlay.classList.add('active');
        document.getElementById('passcode-input').focus();
    } else {
        authOverlay.classList.remove('active');
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const input = document.getElementById('passcode-input');
    const errorMsg = document.getElementById('auth-error');
    
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ passcode: input.value })
        });
        
        if (res.ok) {
            const data = await res.json();
            sessionStorage.setItem(AUTH_KEY, data.token);
            document.getElementById('auth-overlay').classList.remove('active');
            showToast('Login Administrator OSIS berhasil!', 'success');
            initDashboardView();
        } else {
            errorMsg.style.display = 'block';
            input.classList.add('error');
            input.value = '';
            input.focus();
            setTimeout(() => input.classList.remove('error'), 500);
        }
    } catch (err) {
        showToast('Gagal terhubung ke server login.', 'error');
    }
}

async function handleLogout() {
    try {
        await adminFetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    
    sessionStorage.removeItem(AUTH_KEY);
    checkAdminAuth();
    showToast('Anda telah keluar dari sesi administrator.', 'info');
}

// Fetch all feedbacks from MongoDB
async function loadFeedbacksFromDB() {
    try {
        const res = await adminFetch('/api/feedbacks');
        dashboardFeedbacks = await res.json();
        renderFeedbackList();
    } catch (e) {
        showToast('Gagal mengambil data masukan dari MongoDB.', 'error');
    }
}

// Render feedback statistics and Chart.js category doughnut chart
function renderAnalyticsAndChart() {
    const feedbacks = dashboardFeedbacks;
    
    // Counts
    const total = feedbacks.length;
    const pending = feedbacks.filter(f => f.status === 'pending').length;
    const active = feedbacks.filter(f => f.status === 'active').length;
    const resolved = feedbacks.filter(f => f.status === 'resolved').length;
    
    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-pending').textContent = pending;
    document.getElementById('stat-active').textContent = active;
    document.getElementById('stat-resolved').textContent = resolved;

    // Categories breakdown data
    const categories = ['fasilitas', 'kegiatan', 'kurikulum', 'pelayanan', 'lainnya'];
    const counts = categories.map(cat => feedbacks.filter(f => f.category === cat).length);
    
    // Render ChartJS
    const ctx = document.getElementById('categoryChart');
    if (!ctx) return;

    if (categoryChartInstance) {
        categoryChartInstance.data.datasets[0].data = counts;
        categoryChartInstance.update();
    } else {
        categoryChartInstance = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Fasilitas', 'Kegiatan', 'Kurikulum', 'Pelayanan', 'Lainnya'],
                datasets: [{
                    data: counts,
                    backgroundColor: [
                        categoryColors.fasilitas,
                        categoryColors.kegiatan,
                        categoryColors.kurikulum,
                        categoryColors.pelayanan,
                        categoryColors.lainnya
                    ],
                    borderWidth: 2,
                    borderColor: '#0b0f1d',
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false 
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return ` ${context.label}: ${context.raw} laporan`;
                            }
                        }
                    }
                },
                cutout: '65%'
            }
        });
    }
}

function renderFeedbackList() {
    const stream = document.getElementById('feedback-stream');
    if (!stream) return;
    
    renderAnalyticsAndChart();

    let filtered = dashboardFeedbacks.filter(item => {
        const matchesSearch = item.name.toLowerCase().includes(currentFilters.search.toLowerCase()) || 
                              item.message.toLowerCase().includes(currentFilters.search.toLowerCase()) ||
                              (item.notes && item.notes.toLowerCase().includes(currentFilters.search.toLowerCase()));
        
        const matchesCategory = currentFilters.category === 'all' || item.category === currentFilters.category;
        const matchesStatus = currentFilters.status === 'all' || item.status === currentFilters.status;
        
        return matchesSearch && matchesCategory && matchesStatus;
    });

    // Apply Priority/Date sorting
    if (currentFilters.sort === 'votes-desc') {
        filtered.sort((a, b) => b.upvotes - a.upvotes || new Date(b.timestamp) - new Date(a.timestamp));
    } else {
        filtered.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    }

    if (filtered.length === 0) {
        stream.innerHTML = `
            <div class="empty-placeholder">
                <span class="empty-icon">📂</span>
                <p class="empty-text">Tidak ada kritik atau saran yang ditemukan.</p>
                <small style="color: var(--text-muted);">Coba ubah filter atau kata kunci pencarian Anda.</small>
            </div>
        `;
        return;
    }

    stream.innerHTML = filtered.map(item => {
        const firstLetter = item.name.charAt(0).toUpperCase();
        const isAnonClass = item.isAnonymous ? 'style="color: var(--text-muted); opacity: 0.8;"' : '';
        const hasNotes = item.notes && item.notes.trim().length > 0;
        
        return `
            <div class="feedback-card" id="card-${item._id}">
                <div class="feedback-header">
                    <div class="user-info">
                        <div class="user-avatar" ${item.isAnonymous ? 'style="background: rgba(148, 163, 184, 0.1); color: var(--text-muted);"' : ''}>
                            ${item.isAnonymous ? '?' : firstLetter}
                        </div>
                        <div class="user-details">
                            <span class="user-name" ${isAnonClass}>${item.name}</span>
                            <span class="feedback-time">🕒 ${formatDate(item.timestamp)}</span>
                        </div>
                    </div>
                    <div class="feedback-meta-badges">
                        <span class="badge badge-${item.category}">${item.category}</span>
                        <span class="badge badge-${item.status}">${translateStatus(item.status)}</span>
                        ${item.isPublic ? '' : '<span class="badge" style="background: rgba(245,158,11,0.12); color: #fde047; border: 1px solid rgba(245,158,11,0.25);">🔒 Privat</span>'}
                        ${item.upvotes > 0 ? `<span class="badge" style="background: rgba(217, 70, 239, 0.08); color: #f0abfc; border: 1px solid rgba(217, 70, 239, 0.15);">🔥 ${item.upvotes} Dukungan</span>` : ''}
                    </div>
                </div>
                <div class="feedback-body">${escapeHTML(item.message)}</div>
                
                ${hasNotes ? `
                    <div class="admin-notes-section">
                        <div class="admin-notes-header">Respon OSIS:</div>
                        <div class="admin-notes-content">${escapeHTML(item.notes)}</div>
                    </div>
                ` : ''}

                <div class="feedback-actions">
                    <span class="action-label">Tindakan:</span>
                    
                    <select class="filter-select" style="padding: 0.4rem 1.75rem 0.4rem 0.75rem; font-size: 0.8rem; height: 32px;" 
                            onchange="updateItemStatus('${item._id}', this.value)">
                        <option value="pending" ${item.status === 'pending' ? 'selected' : ''}>Belum Dibaca</option>
                        <option value="active" ${item.status === 'active' ? 'selected' : ''}>Dalam Proses</option>
                        <option value="resolved" ${item.status === 'resolved' ? 'selected' : ''}>Selesai</option>
                    </select>

                    <button class="btn btn-secondary" style="padding: 0.4rem 0.75rem; font-size: 0.8rem; height: 32px;" 
                            onclick="openNotesModal('${item._id}')">
                        💬 Respon
                    </button>

                    <button class="btn btn-danger" style="padding: 0.4rem 0.75rem; font-size: 0.8rem; height: 32px;" 
                            onclick="deleteFeedback('${item._id}')">
                        🗑️ Hapus
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

window.updateItemStatus = async function(id, status) {
    try {
        const res = await adminFetch(`/api/feedbacks/${id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });
        if (res.ok) {
            showToast('Status berhasil diperbarui.', 'success');
        }
    } catch (e) {
        showToast('Kesalahan koneksi saat memperbarui status.', 'error');
    }
};

window.deleteFeedback = async function(id) {
    if (confirm('Apakah Anda yakin ingin menghapus kritik/saran ini secara permanen dari database MongoDB?')) {
        try {
            const res = await adminFetch(`/api/feedbacks/${id}`, { method: 'DELETE' });
            if (res.ok) {
                showToast('Kritik/saran berhasil dihapus.', 'success');
            }
        } catch (e) {
            showToast('Kesalahan koneksi saat menghapus.', 'error');
        }
    }
};

window.openNotesModal = function(id) {
    editingFeedbackId = id;
    const item = dashboardFeedbacks.find(f => f._id === id);
    if (!item) return;

    const textarea = document.getElementById('note-textarea');
    textarea.value = item.notes || '';
    
    document.getElementById('notes-modal-overlay').classList.add('active');
    textarea.focus();
};

window.closeNotesModal = function() {
    document.getElementById('notes-modal-overlay').classList.remove('active');
    editingFeedbackId = null;
};

window.saveNotes = async function() {
    if (!editingFeedbackId) return;
    const noteText = document.getElementById('note-textarea').value.trim();
    
    try {
        const res = await adminFetch(`/api/feedbacks/${editingFeedbackId}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ notes: noteText })
        });
        
        if (res.ok) {
            window.closeNotesModal();
            showToast('Tanggapan berhasil disimpan.', 'success');
        }
    } catch (e) {
        showToast('Kesalahan koneksi saat menyimpan respon.', 'error');
    }
};

function translateStatus(status) {
    switch (status) {
        case 'pending': return 'Belum Dibaca';
        case 'active': return 'Diproses';
        case 'resolved': return 'Selesai';
        default: return status;
    }
}

// Export reports to CSV
function exportToCSV() {
    if (dashboardFeedbacks.length === 0) {
        showToast('Tidak ada data untuk diekspor.', 'error');
        return;
    }
    
    let csvContent = 'ID;Tanggal;Kategori;Nama;Tipe Nama;Isi Pesan;Status;Tipe Visibilitas;Jumlah Dukungan;Respon OSIS\r\n';
    
    dashboardFeedbacks.forEach(f => {
        const dateStr = formatDate(f.timestamp);
        const nameType = f.isAnonymous ? 'Anonim' : 'Nama Lengkap';
        const cleanMsg = f.message.replace(/[\r\n]+/g, ' ').replace(/"/g, '""');
        const cleanNotes = (f.notes || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '""');
        const visType = f.isPublic ? 'Publik' : 'Privat';
        
        csvContent += `"${f._id}";"${dateStr}";"${f.category}";"${f.name}";"${nameType}";"${cleanMsg}";"${translateStatus(f.status)}";"${visType}";"${f.upvotes}";"${cleanNotes}"\r\n`;
    });
    
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Laporan_Buka_Suara_MongoDB_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    showToast('Laporan MongoDB berhasil diunduh sebagai CSV.', 'success');
}

// Initialize Dashboard View Elements
function initDashboardView() {
    const stream = document.getElementById('feedback-stream');
    if (!stream) return; 

    loadFeedbacksFromDB();

    const searchBar = document.getElementById('search-bar');
    searchBar.addEventListener('input', (e) => {
        currentFilters.search = e.target.value;
        renderFeedbackList();
    });

    const catFilter = document.getElementById('filter-category');
    catFilter.addEventListener('change', (e) => {
        currentFilters.category = e.target.value;
        renderFeedbackList();
    });

    const statusFilter = document.getElementById('filter-status');
    statusFilter.addEventListener('change', (e) => {
        currentFilters.status = e.target.value;
        renderFeedbackList();
    });

    // Sorting dropdown filter
    const sortFilter = document.getElementById('filter-sort');
    sortFilter.addEventListener('change', (e) => {
        currentFilters.sort = e.target.value;
        renderFeedbackList();
    });

    const exportBtn = document.getElementById('export-btn');
    if (exportBtn) exportBtn.addEventListener('click', exportToCSV);

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);

    const audioToggle = document.getElementById('audio-notify');
    if (audioToggle) {
        audioToggle.addEventListener('change', (e) => {
            audioEnabled = e.target.checked;
        });
    }

    // Announcement Publisher Form
    const annForm = document.getElementById('announcement-form');
    if (annForm) {
        annForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const titleInput = document.getElementById('ann-title');
            const contentInput = document.getElementById('ann-content');
            
            const payload = {
                title: titleInput.value.trim(),
                content: contentInput.value.trim()
            };
            
            try {
                const res = await adminFetch('/api/announcements', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                
                if (res.ok) {
                    titleInput.value = '';
                    contentInput.value = '';
                    showToast('Pengumuman resmi OSIS berhasil diterbitkan!', 'success');
                }
            } catch (err) {}
        });
    }

    // Poll Creator Form
    const pollForm = document.getElementById('poll-form');
    if (pollForm) {
        pollForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const questionInput = document.getElementById('poll-question');
            const optionInputs = Array.from(document.querySelectorAll('.poll-opt-input'));
            
            const options = optionInputs
                .map(opt => opt.value.trim())
                .filter(val => val.length > 0);
            
            if (options.length < 2) {
                showToast('Polling membutuhkan minimal 2 opsi.', 'error');
                return;
            }

            const payload = {
                question: questionInput.value.trim(),
                options: options
            };

            try {
                const res = await adminFetch('/api/polls', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (res.ok) {
                    questionInput.value = '';
                    optionInputs.forEach(opt => opt.value = '');
                    showToast('Polling baru berhasil diterbitkan!', 'success');
                }
            } catch (err) {}
        });
    }

    // Dashboard-specific WebSocket handlers
    socket.on('userTyping', (data) => {
        const typersDiv = document.getElementById('active-typers');
        if (!typersDiv) return;
        
        if (data.list.length > 0) {
            typersDiv.innerHTML = data.list.map(name => `
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem;">
                    <span class="online-pulse-dot" style="animation-duration: 1.2s; background-color: var(--accent-primary); box-shadow: 0 0 5px var(--accent-primary);"></span>
                    <span style="font-weight: 600; color: var(--text-main);">${escapeHTML(name)}</span> sedang menulis...
                </div>
            `).join('');
        } else {
            typersDiv.innerHTML = `<span style="font-style: italic; opacity: 0.65;">Tidak ada siswa mengetik...</span>`;
        }
    });

    socket.on('userStoppedTyping', (data) => {
        const typersDiv = document.getElementById('active-typers');
        if (!typersDiv) return;
        
        if (data.list.length > 0) {
            typersDiv.innerHTML = data.list.map(name => `
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem;">
                    <span class="online-pulse-dot" style="animation-duration: 1.2s; background-color: var(--accent-primary); box-shadow: 0 0 5px var(--accent-primary);"></span>
                    <span style="font-weight: 600; color: var(--text-main);">${escapeHTML(name)}</span> sedang menulis...
                </div>
            `).join('');
        } else {
            typersDiv.innerHTML = `<span style="font-style: italic; opacity: 0.65;">Tidak ada siswa mengetik...</span>`;
        }
    });

    // Real-time operations on feed
    socket.on('newFeedback', (fb) => {
        dashboardFeedbacks.unshift(fb);
        renderFeedbackList();
        if (audioEnabled) playChime();
        showToast('Ada kritik/saran masuk baru secara real-time!', 'info');
    });

    socket.on('updatedFeedback', (fb) => {
        const idx = dashboardFeedbacks.findIndex(item => item._id === fb._id);
        if (idx !== -1) {
            dashboardFeedbacks[idx] = fb;
            renderFeedbackList();
        }
    });

    socket.on('deletedFeedback', (id) => {
        dashboardFeedbacks = dashboardFeedbacks.filter(item => item._id !== id);
        renderFeedbackList();
    });

    socket.on('upvoteUpdated', (data) => {
        const idx = dashboardFeedbacks.findIndex(item => item._id === data.id);
        if (idx !== -1) {
            dashboardFeedbacks[idx].upvotes = data.upvotes;
            renderFeedbackList();
        }
    });
}

// Page load router
document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('feedback-form')) {
        initStudentForm();
    }
    
    if (document.getElementById('auth-overlay')) {
        const loginForm = document.getElementById('login-form');
        loginForm.addEventListener('submit', handleLogin);
        checkAdminAuth();
        
        if (sessionStorage.getItem(AUTH_KEY)) {
            initDashboardView();
        }
    }
});
