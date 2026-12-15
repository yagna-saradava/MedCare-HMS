# MedCare HMS — Satopath Gastro & Liver Hospital

A modern, full-stack Hospital Management System powered by a **Python FastAPI** backend and a **React + TypeScript + Tailwind CSS** frontend, with PostgreSQL persistence, WebSocket real-time synchronization, OpenFDA-backed drug search with cache-aware suggestions, and comprehensive clinical & billing safety checks.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons |
| Backend | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy, Pydantic v2, PyJWT, bcrypt, httpx |
| Database | PostgreSQL (Neon) / SQLite (isolated test runs) |
| Real-Time Sync | FastAPI WebSockets with role-verified JWT handshakes & auto-reconnect |
| Drug Catalog | 658 curated clinical/gastro + OpenFDA (`docs/fields.pdf` schema) medications + live OpenFDA & NIH RxTerms fallback |
| Printing | Native browser `window.print()` with `@media print` A4 Rx & Receipt layouts |

## Key Features & Safety Upgrades

1. **Modern React SPA (Legacy HTML/CSS/JS Removed)**
   - Single-page React application under `frontend/` with typed API & WebSocket clients, role-protected routes (`/login`, `/doctor`, `/staff`), toast notifications, and confirmation dialogs.
2. **Python-Only FastAPI Backend with Strict RBAC**
   - All doctor and staff HTTP & WebSocket endpoints enforce JWT verification and role checks (`doctor` vs `staff`).
3. **Full OpenFDA + Clinical Drug Library & Cache-Aware Suggestions**
   - Seeded with 658 drugs (`backend/data/drug_library.json`) combining essential primary-care & gastroenterology/hepatology formularies with OpenFDA Drug Label API fields (`docs/fields.pdf`) and live OpenFDA / NIH NLM RxTerms lookup fallback.
   - Cache-aware ranking combines server-side `drug_search_stats` (search/selection frequency + exponential recency decay) and client-side `localStorage` LRU cache so recently and frequently prescribed drugs surface immediately at the top.
4. **Comprehensive Clinical & Workflow Safety Checks**
   - **Dosage completeness:** Blocks adding any drug if all time slots are `Skip (0)` or if any `Take (1)` slot has an empty, whitespace, or non-positive dosage.
   - **Duplicate & clinical alerts:** Blocks duplicate exact medications in a prescription; flags duplicate therapeutic classes (PPIs, NSAIDs, Paracetamol), high-signal drug-drug interactions (e.g., Domperidone + QT-prolonging drugs, Omeprazole + Clopidogrel, NSAID + Anticoagulant/Steroid, Sucralfate absorption spacing), and pediatric/geriatric age mismatches.
   - **Workflow state machine:** Prevents prescribing before consultation is `ongoing`, guards against unsaved draft loss when switching patients, prevents duplicate active same-day patient registrations, enforces non-negative fees, and prevents duplicate consultation logs on checkout.

## Running Locally

### 1. Backend (Python + FastAPI)

```bash
cd backend
uv sync
uv run python migrate_and_init.py
uv run uvicorn main:app --reload --port 8000
```

### 2. Frontend (Vite Dev Server)

```bash
cd frontend
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Vite automatically proxies `/api/*` (HTTP + WebSocket) to FastAPI at `127.0.0.1:8000`.

### 3. Single-Server Production Mode

```bash
cd frontend && npm run build
cd ../backend && uv run uvicorn main:app --host 0.0.0.0 --port 8000
```

When `frontend/dist/` exists, FastAPI serves the compiled React SPA directly at [http://127.0.0.1:8000](http://127.0.0.1:8000).

## Verification & Tests

```bash
cd backend
uv run ruff check .
uv run pytest -v

cd ../frontend
npm run build
```
