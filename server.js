/**
 * ============================================================================
 * sweetiecherry 🍒 - Local Server with Back-Office API
 * ============================================================================
 * รันด้วยคำสั่ง: node server.js
 * เปิดหน้าเว็บ:  http://localhost:5500/
 * เปิดหลังบ้าน:  http://localhost:5500/admin.html
 *
 * รองรับการแก้ไขและบันทึกลงไฟล์ links.json โดยตรงทันที
 * กำหนดรหัสผ่านหลังบ้านผ่าน environment variable: ADMIN_PASSWORD
 * (ค่าเริ่มต้น: sweetiecherry)
 * ============================================================================
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 5500;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT_DIR = __dirname;
const LINKS_FILE = path.join(ROOT_DIR, 'links.json');
const ADMIN_CONFIG_FILE = path.join(ROOT_DIR, '.admin-config.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function getAdminPassword() {
  if (process.env.ADMIN_PASSWORD) {
    return process.env.ADMIN_PASSWORD;
  }
  try {
    if (fs.existsSync(ADMIN_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(ADMIN_CONFIG_FILE, 'utf8'));
      if (cfg && typeof cfg.password === 'string' && cfg.password.length > 0) {
        return cfg.password;
      }
    }
  } catch {
    // fallback to default
  }
  return 'sweetiecherry@jin2026';
}

function saveAdminPassword(newPassword) {
  fs.writeFileSync(
    ADMIN_CONFIG_FILE,
    JSON.stringify({ password: newPassword, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
}

function createToken() {
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: Date.now() + 1000 * 60 * 60 * 24 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data && data.role === 'admin' && typeof data.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function validateLinksPayload(data) {
  if (!data || typeof data !== 'object') return false;
  if (!data.profile || typeof data.profile !== 'object') return false;
  if (!Array.isArray(data.primaryLinks)) return false;
  return true;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // API: Login
  if (pathname === '/api/auth' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 16 * 1024);
      const inputPwd = typeof body.password === 'string' ? body.password : '';
      if (inputPwd === getAdminPassword()) {
        return sendJson(res, 200, { ok: true, token: createToken(), mode: 'local-file' });
      }
      return sendJson(res, 401, { ok: false, error: 'รหัสผ่านไม่ถูกต้องนะคะ ลองใหม่อีกครั้ง 🍒' });
    } catch {
      return sendJson(res, 400, { ok: false, error: 'ข้อมูลคำขอไม่ถูกต้อง' });
    }
  }

  // API: Verify Session
  if (pathname === '/api/auth/check' && req.method === 'GET') {
    const valid = verifyToken(req.headers.authorization);
    return sendJson(res, valid ? 200 : 401, { ok: valid, mode: 'local-file' });
  }

  // API: Change Password
  if (pathname === '/api/auth/password' && req.method === 'POST') {
    if (!verifyToken(req.headers.authorization)) {
      return sendJson(res, 401, { ok: false, error: 'กรุณาเข้าสู่ระบบใหม่นะคะ' });
    }
    try {
      const body = await readJsonBody(req, 16 * 1024);
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';
      if (currentPassword !== getAdminPassword()) {
        return sendJson(res, 400, { ok: false, error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
      }
      if (newPassword.length < 4) {
        return sendJson(res, 400, { ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร' });
      }
      saveAdminPassword(newPassword);
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 400, { ok: false, error: 'ไม่สามารถเปลี่ยนรหัสผ่านได้' });
    }
  }

  // API: Get links data
  if (pathname === '/api/links' && req.method === 'GET') {
    try {
      const raw = fs.readFileSync(LINKS_FILE, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      return res.end(raw);
    } catch {
      return sendJson(res, 500, { ok: false, error: 'อ่านไฟล์ links.json ไม่สำเร็จ' });
    }
  }

  // API: Save links data
  if (pathname === '/api/links' && req.method === 'POST') {
    if (!verifyToken(req.headers.authorization)) {
      return sendJson(res, 401, { ok: false, error: 'ไม่ได้รับอนุญาต กรุณาเข้าสู่ระบบหลังบ้านก่อนนะคะ' });
    }
    try {
      const body = await readJsonBody(req);
      if (!validateLinksPayload(body)) {
        return sendJson(res, 400, { ok: false, error: 'โครงสร้างข้อมูลไม่ถูกต้อง' });
      }
      const payloadToSave = {
        _guide: 'แก้ไขผ่านหน้าหลังบ้าน (admin.html) หรือแก้ที่ไฟล์นี้โดยตรงได้เลยค่ะ',
        profile: body.profile,
        primaryLinks: body.primaryLinks
      };
      fs.writeFileSync(LINKS_FILE, JSON.stringify(payloadToSave, null, 2) + '\n', 'utf8');
      return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: 'ขนาดไฟล์รูปภาพใหญ่เกินไป กรุณาเลือกรูปที่เล็กลงค่ะ' });
      }
      return sendJson(res, 400, { ok: false, error: 'บันทึกข้อมูลไม่สำเร็จ' });
    }
  }

  // Block hidden dotfiles & server files from public download
  const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (
    cleanRel.startsWith('.') ||
    cleanRel.includes('..') ||
    cleanRel === 'server.js' ||
    cleanRel === 'worker.js' ||
    cleanRel === 'wrangler.jsonc'
  ) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  const filePath = path.join(ROOT_DIR, cleanRel);
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`sweetiecherry server listening on http://${HOST}:${PORT}`);
});
