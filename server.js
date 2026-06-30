'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || 'certichain-student-demo-secret-change-me';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'certichain.db');
const UPLOAD_DIR = path.join(__dirname, 'uploads', 'certificates');
const DEMO_CERTIFICATE_PATH = path.join(__dirname, 'demo', 'sample-certificate.txt');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      institution TEXT NOT NULL,
      contact TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      country TEXT NOT NULL,
      license_number TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('issuer', 'verifier', 'admin')),
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      issuer_id TEXT NOT NULL,
      institution TEXT NOT NULL,
      student_name TEXT NOT NULL,
      student_id TEXT NOT NULL,
      program TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      expiry_date TEXT,
      file_name TEXT NOT NULL,
      stored_file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL CHECK (status IN ('valid', 'revoked')) DEFAULT 'valid',
      blockchain_transaction TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('crypto', 'card')),
      fee REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (issuer_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS verification_records (
      id TEXT PRIMARY KEY,
      certificate_id TEXT,
      method TEXT NOT NULL CHECK (method IN ('id', 'file', 'qr')),
      result TEXT NOT NULL CHECK (result IN ('valid', 'revoked', 'invalid', 'not-found')),
      calculated_hash TEXT,
      verifier_user_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (certificate_id) REFERENCES certificates(id),
      FOREIGN KEY (verifier_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      certificate_id TEXT,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('documentation', 'verification')),
      payment_method TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('completed', 'failed')) DEFAULT 'completed',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (certificate_id) REFERENCES certificates(id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_certificates_issuer ON certificates(issuer_id);
    CREATE INDEX IF NOT EXISTS idx_certificates_hash ON certificates(file_hash);
    CREATE INDEX IF NOT EXISTS idx_verifications_certificate ON verification_records(certificate_id);
    CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
  `);

  const insertSetting = db.prepare(`
    INSERT INTO settings (setting_key, setting_value)
    VALUES (?, ?)
    ON CONFLICT(setting_key) DO NOTHING
  `);
  insertSetting.run('documentation_fee', '10');
  insertSetting.run('verification_fee', '3');

  seedUser({
    id: 'USR-ADMIN',
    institution: 'CertiChain Administration',
    contact: 'Platform Admin',
    email: 'admin@certichain.demo',
    password: 'admin123',
    country: 'Jordan',
    license: 'ADMIN-001',
    role: 'admin',
    status: 'approved'
  });

  seedUser({
    id: 'USR-DEMO-ISSUER',
    institution: 'Example University',
    contact: 'Demo Officer',
    email: 'issuer@certichain.demo',
    password: 'issuer123',
    country: 'Jordan',
    license: 'UNI-2026-101',
    role: 'issuer',
    status: 'approved'
  });

  seedUser({
    id: 'USR-DEMO-VERIFIER',
    institution: 'Example Employer',
    contact: 'Verification Officer',
    email: 'verifier@certichain.demo',
    password: 'verifier123',
    country: 'Jordan',
    license: 'EMP-2026-201',
    role: 'verifier',
    status: 'approved'
  });

  seedCertificate();
}

function seedUser(user) {
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(user.email);
  if (exists) return;
  const passwordHash = bcrypt.hashSync(user.password, 10);
  db.prepare(`
    INSERT INTO users (
      id, institution, contact, email, password_hash,
      country, license_number, role, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    user.id,
    user.institution,
    user.contact,
    user.email,
    passwordHash,
    user.country,
    user.license,
    user.role,
    user.status
  );
}

function seedCertificate() {
  const exists = db.prepare('SELECT id FROM certificates WHERE id = ?').get('CERT-2026-1001');
  if (exists) return;
  if (!fs.existsSync(DEMO_CERTIFICATE_PATH)) return;

  const content = fs.readFileSync(DEMO_CERTIFICATE_PATH);
  const hash = sha256(content);
  const storedName = 'demo-sample-certificate.txt';
  fs.copyFileSync(DEMO_CERTIFICATE_PATH, path.join(UPLOAD_DIR, storedName));

  db.prepare(`
    INSERT INTO certificates (
      id, issuer_id, institution, student_name, student_id, program,
      issue_date, expiry_date, file_name, stored_file_name, file_hash,
      status, blockchain_transaction, payment_method, fee
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'CERT-2026-1001',
    'USR-DEMO-ISSUER',
    'Example University',
    'Sara Ahmad',
    '20201001',
    'Bachelor of Computer Science',
    '2026-05-15',
    '',
    'sample-certificate.txt',
    storedName,
    hash,
    'valid',
    createTransactionHash(),
    'crypto',
    10
  );

  db.prepare(`
    INSERT INTO payments (
      id, user_id, certificate_id, payment_type,
      payment_method, amount, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    createId('PAY'),
    'USR-DEMO-ISSUER',
    'CERT-2026-1001',
    'documentation',
    'crypto',
    10,
    'completed'
  );
}

initializeDatabase();

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: false
}));
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/demo', express.static(path.join(__dirname, 'demo')));

const certificateStorage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, UPLOAD_DIR),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname).slice(0, 12);
    callback(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${extension}`);
  }
});

const certificateUpload = multer({
  storage: certificateStorage,
  limits: { fileSize: 10 * 1024 * 1024 }
});

const verificationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

function createId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function createCertificateId() {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const number = crypto.randomInt(1000, 10000);
    const id = `CERT-${year}-${number}`;
    if (!db.prepare('SELECT id FROM certificates WHERE id = ?').get(id)) return id;
  }
  return `CERT-${year}-${Date.now()}`;
}

function createTransactionHash() {
  return `0x${crypto.randomBytes(32).toString('hex')}`;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function numberSetting(key, fallback) {
  const row = db.prepare('SELECT setting_value FROM settings WHERE setting_key = ?').get(key);
  const value = Number(row?.setting_value);
  return Number.isFinite(value) ? value : fallback;
}

function publicUser(row) {
  return {
    id: row.id,
    institution: row.institution,
    contact: row.contact,
    email: row.email,
    country: row.country,
    license: row.license_number,
    role: row.role,
    status: row.status,
    createdAt: row.created_at
  };
}

function certificateFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    issuerId: row.issuer_id,
    issuerEmail: row.issuer_email,
    institution: row.institution,
    studentName: row.student_name,
    studentId: row.student_id,
    program: row.program,
    issueDate: row.issue_date,
    expiryDate: row.expiry_date || '',
    fileName: row.file_name,
    hash: row.file_hash,
    status: row.status,
    transaction: row.blockchain_transaction,
    paymentMethod: row.payment_method,
    fee: Number(row.fee),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const certificateSelect = `
  SELECT c.*, u.email AS issuer_email
  FROM certificates c
  JOIN users u ON u.id = c.issuer_id
`;

function issueToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    JWT_SECRET,
    { expiresIn: '8h' }
  );
}

function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return next();
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (user) req.user = user;
  } catch (_error) {
    // Public routes continue without an authenticated user.
  }
  return next();
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication is required.' });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user) return res.status(401).json({ message: 'The user account no longer exists.' });
    if (user.status !== 'approved') {
      return res.status(403).json({ message: 'This account is not approved.' });
    }
    req.user = user;
    return next();
  } catch (_error) {
    return res.status(401).json({ message: 'The login session is invalid or expired.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

function requiredString(value, fieldName, maxLength = 200) {
  const normalized = String(value ?? '').trim();
  if (!normalized) throw new Error(`${fieldName} is required.`);
  if (normalized.length > maxLength) throw new Error(`${fieldName} is too long.`);
  return normalized;
}

function recordVerification({ certificate, method, result, calculatedHash, userId }) {
  db.prepare(`
    INSERT INTO verification_records (
      id, certificate_id, method, result, calculated_hash, verifier_user_id
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    createId('VRF'),
    certificate?.id || null,
    method,
    result,
    calculatedHash || null,
    userId || null
  );

  const fee = numberSetting('verification_fee', 3);
  db.prepare(`
    INSERT INTO payments (
      id, user_id, certificate_id, payment_type,
      payment_method, amount, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    createId('PAY'),
    userId || null,
    certificate?.id || null,
    'verification',
    'demo',
    fee,
    'completed'
  );
  return fee;
}

function verificationPayload(certificate, result, message, verificationFee, calculatedHash = null) {
  return {
    result,
    message,
    verificationFee,
    calculatedHash,
    certificate: certificate ? certificateFromRow(certificate) : null
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', project: 'CertiChain', phase: 3, database: 'SQLite' });
});

app.get('/api/settings/public', (_req, res) => {
  res.json({
    documentationFee: numberSetting('documentation_fee', 10),
    verificationFee: numberSetting('verification_fee', 3)
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const role = String(req.body.role || '');
    if (!['issuer', 'verifier'].includes(role)) {
      return res.status(400).json({ message: 'Please select a valid account type.' });
    }

    const institution = requiredString(req.body.institution, 'Institution name');
    const contact = requiredString(req.body.contact, 'Contact person');
    const email = requiredString(req.body.email, 'Email address').toLowerCase();
    const password = String(req.body.password || '');
    const country = requiredString(req.body.country, 'Country');
    const license = requiredString(req.body.license, 'License number');

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must contain at least 6 characters.' });
    }
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return res.status(409).json({ message: 'This email address is already registered.' });
    }

    const id = createId('USR');
    const status = role === 'issuer' ? 'pending' : 'approved';
    const passwordHash = await bcrypt.hash(password, 10);

    db.prepare(`
      INSERT INTO users (
        id, institution, contact, email, password_hash,
        country, license_number, role, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, institution, contact, email, passwordHash, country, license, role, status);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return res.status(201).json({
      message: role === 'issuer'
        ? 'Account created. The institution is waiting for administrator approval.'
        : 'Account created successfully. You can now log in.',
      user: publicUser(user)
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const role = String(req.body.role || '');
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND role = ?').get(email, role);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ message: 'Incorrect login information.' });
  }
  if (user.status !== 'approved') {
    return res.status(403).json({
      message: user.status === 'pending'
        ? 'This account is still waiting for administrator approval.'
        : 'This account was rejected by the administrator.'
    });
  }

  return res.json({
    message: 'Login successful.',
    token: issueToken(user),
    user: publicUser(user)
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get('/api/certificates/mine', requireAuth, requireRole('issuer'), (req, res) => {
  const rows = db.prepare(`${certificateSelect} WHERE c.issuer_id = ? ORDER BY c.created_at DESC`).all(req.user.id);
  res.json({ certificates: rows.map(certificateFromRow) });
});

app.post(
  '/api/certificates',
  requireAuth,
  requireRole('issuer'),
  certificateUpload.single('certificateFile'),
  (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: 'Please choose a certificate file.' });

      const studentName = requiredString(req.body.studentName, 'Student name');
      const studentId = requiredString(req.body.studentId, 'Student ID');
      const program = requiredString(req.body.program, 'Program');
      const issueDate = requiredString(req.body.issueDate, 'Issue date', 20);
      const expiryDate = String(req.body.expiryDate || '').trim();
      const paymentMethod = String(req.body.paymentMethod || '');
      if (!['crypto', 'card'].includes(paymentMethod)) {
        throw new Error('Please select a valid payment method.');
      }

      const fileBuffer = fs.readFileSync(req.file.path);
      const fileHash = sha256(fileBuffer);
      if (db.prepare('SELECT id FROM certificates WHERE file_hash = ?').get(fileHash)) {
        fs.unlinkSync(req.file.path);
        return res.status(409).json({ message: 'This certificate file is already registered.' });
      }

      const certificateId = createCertificateId();
      const fee = numberSetting('documentation_fee', 10);
      const transaction = createTransactionHash();

      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare(`
          INSERT INTO certificates (
            id, issuer_id, institution, student_name, student_id,
            program, issue_date, expiry_date, file_name, stored_file_name,
            file_hash, status, blockchain_transaction, payment_method, fee
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          certificateId,
          req.user.id,
          req.user.institution,
          studentName,
          studentId,
          program,
          issueDate,
          expiryDate,
          req.file.originalname,
          req.file.filename,
          fileHash,
          'valid',
          transaction,
          paymentMethod,
          fee
        );

        db.prepare(`
          INSERT INTO payments (
            id, user_id, certificate_id, payment_type,
            payment_method, amount, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          createId('PAY'),
          req.user.id,
          certificateId,
          'documentation',
          paymentMethod,
          fee,
          'completed'
        );
        db.exec('COMMIT;');
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }

      const row = db.prepare(`${certificateSelect} WHERE c.id = ?`).get(certificateId);
      return res.status(201).json({
        message: 'Certificate registered successfully.',
        certificate: certificateFromRow(row)
      });
    } catch (error) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({ message: error.message || 'Certificate registration failed.' });
    }
  }
);

app.patch('/api/certificates/:id/status', requireAuth, requireRole('issuer', 'admin'), (req, res) => {
  const status = String(req.body.status || '');
  if (!['valid', 'revoked'].includes(status)) {
    return res.status(400).json({ message: 'Status must be valid or revoked.' });
  }

  const row = db.prepare(`${certificateSelect} WHERE c.id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ message: 'Certificate not found.' });
  if (req.user.role === 'issuer' && row.issuer_id !== req.user.id) {
    return res.status(403).json({ message: 'You can only update your own certificates.' });
  }

  db.prepare(`
    UPDATE certificates
    SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(status, req.params.id);
  const updated = db.prepare(`${certificateSelect} WHERE c.id = ?`).get(req.params.id);
  return res.json({ message: `Certificate is now ${status}.`, certificate: certificateFromRow(updated) });
});

app.post('/api/verify/id', optionalAuth, (req, res) => {
  const code = String(req.body.certificateId || '').trim();
  if (!code) return res.status(400).json({ message: 'Certificate ID is required.' });
  const row = db.prepare(`${certificateSelect} WHERE lower(c.id) = lower(?)`).get(code);
  const result = row ? row.status : 'not-found';
  const fee = recordVerification({ certificate: row, method: 'id', result, userId: req.user?.id });
  if (!row) {
    return res.json(verificationPayload(null, 'not-found', 'No blockchain record was found for this certificate.', fee));
  }
  return res.json(verificationPayload(
    row,
    row.status,
    row.status === 'valid'
      ? 'The certificate matches the registered blockchain record.'
      : 'The certificate was revoked by the issuing institution.',
    fee
  ));
});

app.post('/api/verify/qr', optionalAuth, (req, res) => {
  const code = String(req.body.qrCode || '').trim();
  if (!code) return res.status(400).json({ message: 'QR certificate code is required.' });
  const row = db.prepare(`${certificateSelect} WHERE lower(c.id) = lower(?)`).get(code);
  const result = row ? row.status : 'not-found';
  const fee = recordVerification({ certificate: row, method: 'qr', result, userId: req.user?.id });
  if (!row) {
    return res.json(verificationPayload(null, 'not-found', 'The simulated QR code does not match a registered certificate.', fee));
  }
  return res.json(verificationPayload(
    row,
    row.status,
    row.status === 'valid'
      ? 'The simulated QR code points to a valid certificate record.'
      : 'The simulated QR code points to a revoked certificate.',
    fee
  ));
});

app.post('/api/verify/file', optionalAuth, verificationUpload.single('certificateFile'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Please choose a certificate file.' });
  const fileHash = sha256(req.file.buffer);
  const row = db.prepare(`${certificateSelect} WHERE c.file_hash = ?`).get(fileHash);
  const result = row ? row.status : 'invalid';
  const fee = recordVerification({
    certificate: row,
    method: 'file',
    result,
    calculatedHash: fileHash,
    userId: req.user?.id
  });
  if (!row) {
    return res.json(verificationPayload(
      null,
      'invalid',
      'The uploaded file hash does not match any registered certificate.',
      fee,
      fileHash
    ));
  }
  return res.json(verificationPayload(
    row,
    row.status,
    row.status === 'valid'
      ? 'The uploaded file hash matches the blockchain record.'
      : 'The file matches a certificate that has been revoked.',
    fee,
    fileHash
  ));
});

app.get('/api/admin/stats', requireAuth, requireRole('admin'), (_req, res) => {
  const users = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  const institutions = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'issuer'").get().count;
  const certificates = db.prepare('SELECT COUNT(*) AS count FROM certificates').get().count;
  const revenue = db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE status = 'completed'").get().total;
  const verifications = db.prepare('SELECT COUNT(*) AS count FROM verification_records').get().count;
  res.json({ users, institutions, certificates, revenue: Number(revenue), verifications });
});

app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
  const users = db.prepare("SELECT * FROM users WHERE role <> 'admin' ORDER BY created_at DESC").all();
  res.json({ users: users.map(publicUser) });
});

app.patch('/api/admin/users/:id/status', requireAuth, requireRole('admin'), (req, res) => {
  const status = String(req.body.status || '');
  if (!['pending', 'approved', 'rejected'].includes(status)) {
    return res.status(400).json({ message: 'Invalid account status.' });
  }
  const user = db.prepare("SELECT * FROM users WHERE id = ? AND role <> 'admin'").get(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, req.params.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  res.json({ message: `${updated.institution} status changed to ${status}.`, user: publicUser(updated) });
});

app.get('/api/admin/certificates', requireAuth, requireRole('admin'), (_req, res) => {
  const rows = db.prepare(`${certificateSelect} ORDER BY c.created_at DESC`).all();
  res.json({ certificates: rows.map(certificateFromRow) });
});

app.get('/api/admin/payments', requireAuth, requireRole('admin'), (_req, res) => {
  const payments = db.prepare(`
    SELECT p.*, u.email AS user_email
    FROM payments p
    LEFT JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at DESC
    LIMIT 200
  `).all();
  res.json({ payments });
});

app.get('/api/admin/settings', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({
    documentationFee: numberSetting('documentation_fee', 10),
    verificationFee: numberSetting('verification_fee', 3)
  });
});

app.put('/api/admin/settings', requireAuth, requireRole('admin'), (req, res) => {
  const documentationFee = Number(req.body.documentationFee);
  const verificationFee = Number(req.body.verificationFee);
  if (!Number.isFinite(documentationFee) || documentationFee < 0 ||
      !Number.isFinite(verificationFee) || verificationFee < 0) {
    return res.status(400).json({ message: 'Fees must be valid non-negative numbers.' });
  }

  const update = db.prepare(`
    INSERT INTO settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(setting_key) DO UPDATE SET
      setting_value = excluded.setting_value,
      updated_at = CURRENT_TIMESTAMP
  `);
  update.run('documentation_fee', String(documentationFee));
  update.run('verification_fee', String(verificationFee));
  res.json({ message: 'Fee settings saved.', documentationFee, verificationFee });
});

app.use('/api', (req, res) => {
  res.status(404).json({ message: `API route not found: ${req.method} ${req.originalUrl}` });
});

app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res, next) => {
  if (req.method === 'GET') {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  return next();
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE' ? 'The file exceeds the 10 MB limit.' : error.message });
  }
  return res.status(500).json({ message: 'An unexpected server error occurred.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`CertiChain is running at http://localhost:${PORT}`);
    console.log(`Database: ${DB_PATH}`);
  });
}

module.exports = { app, db };
