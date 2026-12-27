# MockTest Pro — Secure PDF-Based Examination Platform

A production-quality, full-stack online examination platform where administrators upload original question-paper PDFs that automatically become mock tests, and students solve questions in their physical notebooks inside a distraction-free, lockdown-enforced PDF viewer.

## Architecture & Tech Stack

### Frontend (`/frontend`)
- **React 18 + Vite + TypeScript**
- **Tailwind CSS** (Linear/Vercel-inspired light & dark themes, orange `#F97316` primary accent)
- **React Router v7** (Role-based protected routes for Admin & Student portals)
- **PDF.js (`pdfjs-dist`)** (Authenticated canvas rendering — no download button, original layout & equations preserved)
- **Socket.IO Client** (Real-time admin proctoring monitor & instant student unlock notifications)
- **Lucide React** icons

### Backend (`/backend`)
- **Node.js + Express + TypeScript**
- **MongoDB + Mongoose** (7 schemas: `User`, `Test`, `TestAttempt`, `ViolationLog`, `AdminAuditLog`, `TestCategory`, `Session`)
- **JWT + HTTP-only Cookies** (`bcryptjs` password hashing, revocable `Session` store)
- **Socket.IO** (Authenticated rooms: `admin:monitor` and `student:<id>`)
- **Multer + `pdf-lib`** (Private PDF storage, `%PDF-` magic-byte validation, page count & metadata extraction, SHA-256 integrity hash)
- **Helmet, CORS, Express Rate Limit, Zod**

---

## Core Features

1. **PDF Upload & Automatic Mock Test Creation**
   - Drag-and-drop PDF upload with client-side & server-side validation.
   - Extracts page count, file size, SHA-256 checksum, and PDF metadata (`title`, `author`, `subject`).
   - Preserves original PDF formatting, diagrams, tables, and mathematical equations.
   - Supports draft, publish, schedule, duplicate, PDF replacement, and deletion.
   - Private file storage (`backend/storage/pdfs`); PDFs are never exposed via public URLs.

2. **Server-Controlled Countdown Timer**
   - Remaining time is computed authoritatively on the backend using `lastResumedAt` and `remainingSeconds`.
   - Browser refreshes or closing the browser cannot reset or manipulate the timer.
   - Locked attempts freeze remaining time; admin unlock restores exact remaining time and last PDF page.
   - Expired attempts automatically submit on the server.

3. **Browser Lockdown & Violation Logging**
   - Fullscreen enforcement & exit detection (`fullscreenchange`).
   - Tab switching detection via Page Visibility API (`visibilitychange`).
   - Window focus/blur monitoring (`blur` warnings before lock).
   - Back navigation interception (`popstate`).
   - Disabled context menu, copy/cut/paste, and print/save shortcuts inside the exam viewer.
   - Real-time violation logging and automatic attempt locking.

4. **Admin Live Monitoring & Lock/Unlock Control**
   - Live Socket.IO dashboard showing active examinees, current PDF page, fullscreen status, live countdown, and security event stream.
   - Dedicated Locked Attempts view to inspect violation logs, unlock & restore attempts, or cancel/terminate attempts with full `AdminAuditLog` trails.

---

## Security Limitations & Kiosk Mode Recommendation

> **Important:** A standard web browser cannot prevent OS-level shortcuts (e.g., `Alt+Tab`, `PrintScreen`), external cameras/phones, or separate devices. This platform implements the strongest practical browser-based detection (`visibilitychange`, `fullscreenchange`, `blur`, `popstate`, authenticated `no-store` PDF streaming, and server-side state enforcement). For high-stakes proctored environments, pair this web app with a managed **OS Kiosk Mode** (e.g., ChromeOS Kiosk / Windows Assigned Access) or a dedicated desktop wrapper (Electron/Tauri).

---

## Local Development Setup

### Prerequisites
- **Node.js** >= 20
- **MongoDB** running locally on `127.0.0.1:27017` (or a MongoDB Atlas URI)

### 1. Configure Environment
Copy `.env.example` to `.env` in the project root and set secure values:
```bash
cp .env.example .env
```
Required variables in `.env`:
- `MONGODB_URI` — MongoDB connection string
- `JWT_SECRET` — Strong 64+ character random secret
- `ADMIN_EMAIL` & `ADMIN_PASSWORD` — Initial admin account created automatically on first run

### 2. Install Dependencies
```bash
npm run install:all
```

### 3. Run in Development Mode
Starts both the Express/Socket.IO API (`http://localhost:5000`) and Vite React frontend (`http://localhost:5173`):
```bash
npm run dev
```

### 4. Run Automated Integration Tests
```bash
npm test
```

### 5. Production Build & Start
```bash
npm run build
NODE_ENV=production npm start
```
In production (`NODE_ENV=production`), the backend serves the compiled `frontend/dist` static bundle alongside `/api` and Socket.IO on `PORT`.

### 6. Render Deployment
Use the included [render.yaml](render.yaml) or configure your Render Web Service with:
- **Root Directory**: `.`
- **Build Command**: `npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Environment Variables**: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `FRONTEND_URL`
