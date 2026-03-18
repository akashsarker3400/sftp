import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { Client } from 'ssh2';
import multer from 'multer';
import session from 'express-session';
import cors from 'cors';
import fs from 'fs';

const app = express();
const PORT = 3000;

// Setup multer for file uploads
const upload = multer({ dest: 'uploads/' });

app.use(cors());
app.use(express.json());
app.use(session({
    secret: 'sftp-secret-key',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false } // Set to true if using https
}));

// SFTP Connection Map to store active connections per session
const connections: Record<string, Client> = {};

app.post('/api/connect', (req, res) => {
    const { host, port, username, password } = req.body;
    const sessionId = req.sessionID;

    if (connections[sessionId]) {
        connections[sessionId].end();
        delete connections[sessionId];
    }

    const conn = new Client();
    conn.on('ready', () => {
        connections[sessionId] = conn;
        res.json({ success: true, message: 'Connected successfully' });
    }).on('error', (err) => {
        res.status(500).json({ success: false, message: err.message });
    }).connect({
        host,
        port: parseInt(port) || 22,
        username,
        password
    });
});

app.get('/api/list', (req, res) => {
    const sessionId = req.sessionID;
    const conn = connections[sessionId];
    const remotePath = (req.query.path as string) || '/';

    if (!conn) return res.status(401).json({ message: 'Not connected' });

    conn.sftp((err, sftp) => {
        if (err) return res.status(500).json({ message: err.message });
        sftp.readdir(remotePath, (err, list) => {
            if (err) return res.status(500).json({ message: err.message });
            res.json(list.map(item => ({
                name: item.filename,
                type: item.longname.startsWith('d') ? 'directory' : 'file',
                size: item.attrs.size,
                mtime: item.attrs.mtime
            })));
        });
    });
});

app.post('/api/upload', upload.single('file'), (req, res) => {
    const sessionId = req.sessionID;
    const conn = connections[sessionId];
    const remotePath = req.body.path;
    const file = req.file;

    if (!conn || !file) return res.status(400).json({ message: 'Missing connection or file' });

    conn.sftp((err, sftp) => {
        if (err) return res.status(500).json({ message: err.message });
        const fullRemotePath = path.join(remotePath, file.originalname);
        sftp.fastPut(file.path, fullRemotePath, (err) => {
            fs.unlinkSync(file.path); // Clean up local temp file
            if (err) return res.status(500).json({ message: err.message });
            res.json({ success: true });
        });
    });
});

app.get('/api/download', (req, res) => {
    const sessionId = req.sessionID;
    const conn = connections[sessionId];
    const remotePath = req.query.path as string;

    if (!conn || !remotePath) return res.status(400).json({ message: 'Missing connection or path' });

    conn.sftp((err, sftp) => {
        if (err) return res.status(500).json({ message: err.message });
        const fileName = path.basename(remotePath);
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        
        const readStream = sftp.createReadStream(remotePath);
        readStream.pipe(res);
        
        readStream.on('error', (err) => {
            if (!res.headersSent) {
                res.status(500).send(err.message);
            }
        });
    });
});

app.delete('/api/delete', (req, res) => {
    const sessionId = req.sessionID;
    const conn = connections[sessionId];
    const { path: remotePath, type } = req.body;

    if (!conn) return res.status(401).json({ message: 'Not connected' });

    conn.sftp((err, sftp) => {
        if (err) return res.status(500).json({ message: err.message });
        if (type === 'directory') {
            sftp.rmdir(remotePath, (err) => {
                if (err) return res.status(500).json({ message: err.message });
                res.json({ success: true });
            });
        } else {
            sftp.unlink(remotePath, (err) => {
                if (err) return res.status(500).json({ message: err.message });
                res.json({ success: true });
            });
        }
    });
});

app.post('/api/disconnect', (req, res) => {
    const sessionId = req.sessionID;
    if (connections[sessionId]) {
        connections[sessionId].end();
        delete connections[sessionId];
    }
    res.json({ success: true });
});

async function startServer() {
    if (process.env.NODE_ENV !== 'production') {
        const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: 'spa',
        });
        app.use(vite.middlewares);
    } else {
        const distPath = path.join(process.cwd(), 'dist');
        app.use(express.static(distPath));
        app.get('*', (req, res) => {
            res.sendFile(path.join(distPath, 'index.html'));
        });
    }

    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}

startServer();
