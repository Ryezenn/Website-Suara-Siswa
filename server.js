const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI;
const ADMIN_PASSCODE = process.env.ADMIN_PASSCODE || 'osis2026';

// Server-side active session token cache
const activeSessions = new Set();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Connect to MongoDB
mongoose.connect(MONGODB_URI)
    .then(() => {
        console.log('Successfully connected to MongoDB Atlas database.');
        seedDefaultData();
    })
    .catch((err) => {
        console.error('Error connecting to MongoDB:', err);
    });

// ==========================================
// SCHEMAS & MODELS
// ==========================================

const feedbackSchema = new mongoose.Schema({
    name: { type: String, required: true },
    isAnonymous: { type: Boolean, default: false },
    category: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, default: 'pending', enum: ['pending', 'active', 'resolved'] },
    notes: { type: String, default: '' },
    isPublic: { type: Boolean, default: true },
    upvotes: { type: Number, default: 0 },
    timestamp: { type: Date, default: Date.now }
});
const Feedback = mongoose.model('Feedback', feedbackSchema);

const pollSchema = new mongoose.Schema({
    question: { type: String, required: true },
    options: [{
        text: { type: String, required: true },
        votes: { type: Number, default: 0 }
    }],
    active: { type: Boolean, default: true },
    timestamp: { type: Date, default: Date.now }
});
const Poll = mongoose.model('Poll', pollSchema);

const announcementSchema = new mongoose.Schema({
    title: { type: String, required: true },
    content: { type: String, required: true },
    timestamp: { type: Date, default: Date.now }
});
const Announcement = mongoose.model('Announcement', announcementSchema);

// ==========================================
// SEED DEFAULT DATA
// ==========================================
async function seedDefaultData() {
    try {
        const feedbackCount = await Feedback.countDocuments();
        if (feedbackCount === 0) {
            console.log('Seeding sample feedbacks into database...');
            const sampleFeedbacks = [
                {
                    name: 'Reza Pratama',
                    isAnonymous: false,
                    category: 'fasilitas',
                    message: 'Wastafel dekat kantin sebelah barat bocor sudah 3 hari, mohon segera diperbaiki ya Kak OSIS, karena airnya menggenang dan membuat jalanan licin.',
                    status: 'active',
                    notes: 'Sudah dikoordinasikan dengan pihak Sarpras sekolah untuk perbaikan pipa.',
                    isPublic: true,
                    upvotes: 14,
                    timestamp: new Date(Date.now() - 2 * 3600000)
                },
                {
                    name: 'Siswa Kelas X',
                    isAnonymous: true,
                    category: 'kurikulum',
                    message: 'Apakah bisa koordinasi tugas antar guru diperbaiki? Minggu ini hampir semua mata pelajaran memberikan tugas kelompok dengan deadline yang bersamaan.',
                    status: 'pending',
                    notes: '',
                    isPublic: true,
                    upvotes: 21,
                    timestamp: new Date(Date.now() - 3600000)
                },
                {
                    name: 'Amelia Wahyuni',
                    isAnonymous: false,
                    category: 'kegiatan',
                    message: 'Saran untuk acara Pensi (Pentas Seni) semester depan kalau bisa mengundang guest star band lokal daerah kita biar seru dan anggarannya tidak terlalu membengkak.',
                    status: 'resolved',
                    notes: 'Saran disetujui dalam rapat pleno OSIS. Kita akan mengundang band lokal ternama.',
                    isPublic: true,
                    upvotes: 5,
                    timestamp: new Date(Date.now() - 30 * 60000)
                },
                {
                    name: 'Siswa Anonim',
                    isAnonymous: true,
                    category: 'pelayanan',
                    message: 'Pelayanan petugas perpustakaan sudah ramah sekali, tapi jika memungkinkan jam bukanya diperpanjang sampai jam 16.00 agar kami bisa mengerjakan tugas di perpus sepulang sekolah.',
                    status: 'active',
                    notes: 'Sedang didiskusikan dengan Kepala Perpustakaan mengenai penyesuaian jam kerja petugas.',
                    isPublic: true,
                    upvotes: 8,
                    timestamp: new Date(Date.now() - 10 * 60000)
                }
            ];
            await Feedback.insertMany(sampleFeedbacks);
            console.log('Sample feedbacks seeded successfully.');
        }

        const pollCount = await Poll.countDocuments();
        if (pollCount === 0) {
            console.log('Seeding initial poll...');
            const samplePoll = new Poll({
                question: 'Menurutmu, apa topik utama yang harus dibahas pada Rapat Evaluasi Bulanan OSIS?',
                options: [
                    { text: 'Peningkatan Fasilitas Kelas (AC & LCD)', votes: 12 },
                    { text: 'Variasi Kegiatan Ekstrakurikuler', votes: 8 },
                    { text: 'Kualitas Menu & Kebersihan Kantin', votes: 15 },
                    { text: 'Peningkatan Kecepatan WiFi Sekolah', votes: 21 }
                ],
                active: true
            });
            await samplePoll.save();
            console.log('Initial poll seeded.');
        }

        const annCount = await Announcement.countDocuments();
        if (annCount === 0) {
            console.log('Seeding initial announcement...');
            const sampleAnn = new Announcement({
                title: 'Aspirasi Pipa Wastafel Bocor Selesai Ditindaklanjuti',
                content: 'Halo teman-teman! Mengenai laporan tentang wastafel kantin sebelah barat yang bocor, perbaikan pipa telah selesai dilakukan pagi ini oleh divisi Sarpras sekolah. Kini area tersebut sudah bersih dan aman dilalui. Terima kasih atas suara aktif kalian!'
            });
            await sampleAnn.save();
            console.log('Initial announcement seeded.');
        }
    } catch (e) {
        console.error('Error seeding data:', e);
    }
}

// ==========================================
// SECURITY MIDDLEWARE & AUTH ROUTES
// ==========================================

function requireAdmin(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Akses ditolak. Token tidak ditemukan.' });
    }
    
    const token = authHeader.split(' ')[1];
    if (!activeSessions.has(token)) {
        return res.status(401).json({ error: 'Sesi kedaluwarsa atau token tidak valid.' });
    }
    
    next();
}

app.post('/api/auth/login', (req, res) => {
    const { passcode } = req.body;
    if (passcode === ADMIN_PASSCODE) {
        const token = 'token_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
        activeSessions.add(token);
        res.json({ success: true, token });
    } else {
        res.status(401).json({ success: false, error: 'Passcode salah' });
    }
});

app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        activeSessions.delete(token);
    }
    res.json({ success: true });
});

// ==========================================
// HTTP REST ROUTES
// ==========================================

app.get('/api/feedbacks', async (req, res) => {
    try {
        const feedbacks = await Feedback.find().sort({ timestamp: -1 });
        res.json(feedbacks);
    } catch (e) {
        res.status(500).json({ error: 'Server error fetching feedbacks' });
    }
});

app.post('/api/feedbacks', async (req, res) => {
    try {
        const { name, isAnonymous, category, message, isPublic } = req.body;
        if (!message || message.trim().length < 10) {
            return res.status(400).json({ error: 'Message must be at least 10 characters' });
        }
        
        const newFeedback = new Feedback({
            name: isAnonymous ? 'Siswa Anonim' : name.trim(),
            isAnonymous,
            category,
            message: message.trim(),
            status: 'pending',
            notes: '',
            isPublic: isPublic !== undefined ? isPublic : true,
            upvotes: 0,
            timestamp: new Date()
        });

        await newFeedback.save();
        io.emit('newFeedback', newFeedback);
        res.status(201).json(newFeedback);
    } catch (e) {
        res.status(500).json({ error: 'Server error saving feedback' });
    }
});

// POST upvote feedback
app.post('/api/feedbacks/:id/upvote', async (req, res) => {
    try {
        const { id } = req.params;
        const updated = await Feedback.findByIdAndUpdate(id, { $inc: { upvotes: 1 } }, { new: true });
        if (!updated) {
            return res.status(404).json({ error: 'Feedback not found' });
        }
        
        io.emit('upvoteUpdated', { id: updated._id, upvotes: updated.upvotes });
        res.json(updated);
    } catch (e) {
        res.status(500).json({ error: 'Server error processing upvote' });
    }
});

// PUT update feedback status/notes (Protected)
app.put('/api/feedbacks/:id/status', requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { status, notes } = req.body;
        
        const updateData = {};
        if (status) updateData.status = status;
        if (notes !== undefined) {
            updateData.notes = notes;
            const currentItem = await Feedback.findById(id);
            if (currentItem && currentItem.status === 'pending' && notes.trim().length > 0) {
                updateData.status = 'active';
            }
        }

        const updatedFeedback = await Feedback.findByIdAndUpdate(id, updateData, { new: true });
        if (!updatedFeedback) {
            return res.status(404).json({ error: 'Feedback not found' });
        }
        
        io.emit('updatedFeedback', updatedFeedback);
        res.json(updatedFeedback);
    } catch (e) {
        res.status(500).json({ error: 'Server error updating feedback' });
    }
});

// DELETE a feedback (Protected)
app.delete('/api/feedbacks/:id', requireAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedFeedback = await Feedback.findByIdAndDelete(id);
        if (!deletedFeedback) {
            return res.status(404).json({ error: 'Feedback not found' });
        }
        
        io.emit('deletedFeedback', id);
        res.json({ success: true, id });
    } catch (e) {
        res.status(500).json({ error: 'Server error deleting feedback' });
    }
});

app.get('/api/polls', async (req, res) => {
    try {
        const poll = await Poll.findOne({ active: true });
        res.json(poll);
    } catch (e) {
        res.status(500).json({ error: 'Server error fetching polls' });
    }
});

app.post('/api/polls/:id/vote', async (req, res) => {
    try {
        const { id } = req.params;
        const { optionIndex } = req.body;
        
        const poll = await Poll.findById(id);
        if (!poll) return res.status(404).json({ error: 'Poll not found' });
        
        if (optionIndex < 0 || optionIndex >= poll.options.length) {
            return res.status(400).json({ error: 'Invalid option index' });
        }
        
        poll.options[optionIndex].votes += 1;
        await poll.save();
        
        io.emit('updatedPoll', poll);
        res.json(poll);
    } catch (e) {
        res.status(500).json({ error: 'Server error processing vote' });
    }
});

// POST create a new poll (Protected)
app.post('/api/polls', requireAdmin, async (req, res) => {
    try {
        const { question, options } = req.body;
        
        await Poll.updateMany({}, { active: false });
        
        const pollOptions = options.map(opt => ({ text: opt, votes: 0 }));
        const newPoll = new Poll({
            question,
            options: pollOptions,
            active: true
        });
        
        await newPoll.save();
        io.emit('newPoll', newPoll);
        res.status(201).json(newPoll);
    } catch (e) {
        res.status(500).json({ error: 'Server error creating poll' });
    }
});

app.get('/api/announcements', async (req, res) => {
    try {
        const announcements = await Announcement.find().sort({ timestamp: -1 }).limit(5);
        res.json(announcements);
    } catch (e) {
        res.status(500).json({ error: 'Server error fetching announcements' });
    }
});

// POST new announcement (Protected)
app.post('/api/announcements', requireAdmin, async (req, res) => {
    try {
        const { title, content } = req.body;
        const newAnn = new Announcement({
            title,
            content,
            timestamp: new Date()
        });
        
        await newAnn.save();
        io.emit('newAnnouncement', newAnn);
        res.status(201).json(newAnn);
    } catch (e) {
        res.status(500).json({ error: 'Server error saving announcement' });
    }
});

// ==========================================
// SOCKET.IO REAL-TIME HUB
// ==========================================
let activeOnlineUsers = 0;
const typingUsers = new Map();

io.on('connection', (socket) => {
    activeOnlineUsers++;
    io.emit('userCountUpdate', { count: activeOnlineUsers });
    socket.emit('typingUsersList', Array.from(typingUsers.values()));

    socket.on('typing', (data) => {
        const displayName = data.isAnonymous ? 'Siswa Anonim' : (data.name || 'Siswa');
        typingUsers.set(socket.id, displayName);
        socket.broadcast.emit('userTyping', {
            id: socket.id,
            name: displayName,
            list: Array.from(typingUsers.values())
        });
    });

    socket.on('stopTyping', () => {
        if (typingUsers.has(socket.id)) {
            typingUsers.delete(socket.id);
            socket.broadcast.emit('userStoppedTyping', {
                id: socket.id,
                list: Array.from(typingUsers.values())
            });
        }
    });

    socket.on('disconnect', () => {
        activeOnlineUsers = Math.max(0, activeOnlineUsers - 1);
        io.emit('userCountUpdate', { count: activeOnlineUsers });
        
        if (typingUsers.has(socket.id)) {
            typingUsers.delete(socket.id);
            socket.broadcast.emit('userStoppedTyping', {
                id: socket.id,
                list: Array.from(typingUsers.values())
            });
        }
    });
});

// Start Server
server.listen(PORT, () => {
    console.log(`Buka Suara Siswa Server listening on http://localhost:${PORT}`);
});
