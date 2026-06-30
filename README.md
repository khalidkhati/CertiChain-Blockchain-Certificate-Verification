# CertiChain — Phase III: Project Backend API

**Student:** Khaled Moataz Al-Khatib  
**Student ID:** 120220617  
**Course:** Blockchain  
**Project:** Certificate Verification Platform

## Project Description

CertiChain is a student full-stack project for registering and verifying certificate records. The backend stores users, certificates, payments, and verification history in a SQLite database. When an issuing institution uploads a certificate, the server calculates its SHA-256 hash and stores the hash with the certificate record. During file verification, the server calculates the uploaded file hash again and compares it with the stored hash.

The blockchain transaction shown by the demo is simulated. This phase focuses on a complete Node.js backend API and database connection.

## Technologies

- Node.js 22 or newer
- Express.js
- SQLite using the built-in `node:sqlite` module
- JSON Web Tokens (JWT)
- bcrypt password hashing
- Multer file upload
- HTML, CSS, and JavaScript frontend

No frontend compilation is required.

## How to Run

1. Install **Node.js 22 or newer**.
2. Open a terminal inside the project folder.
3. Run:

```bash
npm install
npm start
```

4. Open this address in the browser:

```text
http://localhost:3000
```

Do not open `public/index.html` directly. The website must be opened through the Node.js server so the frontend can call the API.

## Demo Accounts

### Administrator
- Email: `admin@certichain.demo`
- Password: `admin123`
- Role: Platform Administrator

### Approved Issuing Entity
- Email: `issuer@certichain.demo`
- Password: `issuer123`
- Role: Certificate Issuing Entity

### Verification Entity
- Email: `verifier@certichain.demo`
- Password: `verifier123`
- Role: Verification Requesting Entity

## Demo Certificate

- Certificate ID: `CERT-2026-1001`
- Status: Valid
- Sample file: `demo/sample-certificate.txt`

The same sample file can be downloaded from the Verify page and uploaded to demonstrate file-hash verification.

## Main Backend Features

- Register issuer and verifier accounts
- Secure login using bcrypt and JWT
- Administrator approval for issuing institutions
- SQLite database storage
- Upload certificate files
- Server-side SHA-256 hash generation
- Simulated blockchain transaction hash
- Verify by certificate ID
- Verify by uploaded file
- Simulated QR code verification
- Valid, revoked, invalid, and not-found results
- Revoke or restore certificate records
- Documentation and verification payment records
- Administrator statistics and fee settings
- Frontend connected to the backend API

## Database Tables

- `users`
- `certificates`
- `verification_records`
- `payments`
- `settings`

The database file is created automatically at:

```text
data/certichain.db
```

To reset the project, stop the server and delete that database file. The default demo data will be created again on the next start.

## API Summary

### Public and Authentication

- `GET /api/health`
- `GET /api/settings/public`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`

### Certificates

- `GET /api/certificates/mine`
- `POST /api/certificates`
- `PATCH /api/certificates/:id/status`

### Verification

- `POST /api/verify/id`
- `POST /api/verify/file`
- `POST /api/verify/qr`

### Administrator

- `GET /api/admin/stats`
- `GET /api/admin/users`
- `PATCH /api/admin/users/:id/status`
- `GET /api/admin/certificates`
- `GET /api/admin/payments`
- `GET /api/admin/settings`
- `PUT /api/admin/settings`

## Testing

After installing the packages, run:

```bash
npm test
```

The test checks server startup, login, SQLite data, certificate retrieval, file verification, ID verification, and administrator statistics.
