# Hospital Management Web App — Full Development Plan

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [Database Schema](#3-database-schema)
4. [Business Logic Rules](#4-business-logic-rules)
5. [Backend API Design](#5-backend-api-design)
6. [Frontend Pages & Components](#6-frontend-pages--components)
7. [Feature Deep-Dives](#7-feature-deep-dives)
8. [Development Phases](#8-development-phases)
9. [Edge Cases & Validations](#9-edge-cases--validations)
10. [Folder Structure](#10-folder-structure)

---

## 1. Project Overview

A role-based hospital management web application for a clinic/hospital with two user types: **Doctors** and **Staff (Receptionist)**. It manages patient appointments, prescriptions, logs, and staff records.

### Core Flows

```
User visits site
    └─> Login page
            ├─> [Doctor] ──> Doctor Dashboard (today's queue, prescription writer)
            └─> [Staff]  ──> Receptionist Dashboard (patient DB, appointment booking)
```

---

## 2. Tech Stack

### Recommended Stack

| Layer       | Technology                          | Reason                                     |
|-------------|-------------------------------------|--------------------------------------------|
| Frontend    | HTML + CSS + Vanilla JS (or React)  | Lightweight; prescription page needs custom print layout |
| Backend     | Python + FastAPI                    | Fast, async-ready, clean REST APIs          |
| Database    | PostgreSQL                          | Relational, supports NULL constraints well  |
| Auth        | JWT (JSON Web Tokens)               | Stateless, role-based redirection           |
| Print       | Browser `window.print()` + CSS `@media print` | Native, no extra library needed  |
| Hosting     | Koyeb (backend) + Netlify (frontend) + Neon (PostgreSQL) | Free-tier permanent stack |

### Key Libraries

- **Backend:** `fastapi`, `uvicorn`, `psycopg2` / `asyncpg`, `passlib[bcrypt]`, `python-jose` (JWT)
- **Frontend:** No heavy framework required; optionally `Alpine.js` for reactivity

---

## 3. Database Schema

### Table 1 — `user_roles`
> Only doctors and staff. Maps username to role.

```sql
CREATE TABLE user_roles (
    username    VARCHAR(50) PRIMARY KEY,
    role        VARCHAR(20) NOT NULL CHECK (role IN ('doctor', 'staff'))
);
```

---

### Table 2 — `user_details`
> Full profile of every doctor and staff member.

```sql
CREATE TABLE user_details (
    username        VARCHAR(50) PRIMARY KEY REFERENCES user_roles(username) ON DELETE CASCADE,
    password_hash   TEXT NOT NULL,
    dob             DATE NOT NULL,
    age             INT NOT NULL,
    sex             VARCHAR(10) CHECK (sex IN ('male', 'female', 'other')),
    salary          NUMERIC(10, 2),          -- NULL for master admin
    admission_date  DATE NOT NULL,           -- date they joined the hospital
    qualifications  TEXT,
    active_hours    VARCHAR(50)              -- e.g. "9AM–5PM, Mon–Sat"
);
```

> **Note:** `salary` is `NULL` for the master admin account only.

---

### Table 3 — `patients`
> All patient records and appointment tracking.

```sql
CREATE TYPE case_type    AS ENUM ('new', 'old', 'exclusive');
CREATE TYPE appt_status  AS ENUM ('future', 'waiting', 'ongoing', 'done');

CREATE TABLE patients (
    id                  SERIAL PRIMARY KEY,
    full_name           VARCHAR(100) NOT NULL,
    age                 INT NOT NULL,
    sex                 VARCHAR(10) CHECK (sex IN ('male', 'female', 'other')),
    first_registration  DATE NOT NULL DEFAULT CURRENT_DATE,
    case_type           case_type,                  -- NULL allowed for exclusive
    fees                NUMERIC(8, 2),
    contact             VARCHAR(15),
    location            VARCHAR(100),               -- village/city name
    appointment_date    TIMESTAMP NOT NULL,
    appointment_status  appt_status NOT NULL DEFAULT 'waiting',
    complaints          TEXT
);
```

> **See Section 4** for `case_type` and `fees` auto-calculation logic.

---

### Table 4 — `logs`
> Immutable record written when a patient is marked **done**.

```sql
CREATE TABLE logs (
    id                  SERIAL PRIMARY KEY,
    log_date            TIMESTAMP NOT NULL DEFAULT NOW(),
    patient_id          INT REFERENCES patients(id),
    patient_name        VARCHAR(100) NOT NULL,
    diagnosis           TEXT,
    prescribed_medicines JSONB,    -- structured medicine list (see Section 7)
    tests_or_procedures TEXT
);
```

> `prescribed_medicines` stores the prescription as a JSON array so it's queryable and printable. Example structure shown in Section 7.

---

### Master Admin Record (Seed Data)

```sql
INSERT INTO user_roles   VALUES ('admin', 'staff');
INSERT INTO user_details VALUES ('admin', '<bcrypt_hash>', '1980-01-01', 44, 'male', NULL, '2020-01-01', 'Master Admin', '24/7');
```

---

## 4. Business Logic Rules

### 4.1 Case Type Logic

This is determined **at registration time** and **re-evaluated** on every new appointment booking.

```
Is patient marked as exclusive?
    YES → case_type = NULL, fees = 0 (or custom)

Is this the patient's FIRST EVER registration?
    YES → case_type = 'new', charge new-case fees

Has it been ≤ 3 months since first_registration?
    YES → case_type = 'old', charge old-case fees

Has it been > 3 months since first_registration?
    YES → case_type = 'new' again (case renewed), update first_registration = today
          charge new-case fees
```

**Implementation Note:** Keep a `first_registration` date in the patients table. On every new appointment insert, run a check:
```python
from datetime import date
from dateutil.relativedelta import relativedelta

def compute_case_type(first_reg: date, is_exclusive: bool) -> str | None:
    if is_exclusive:
        return None  # exclusive
    months_diff = relativedelta(date.today(), first_reg).months + \
                  relativedelta(date.today(), first_reg).years * 12
    if months_diff == 0:
        return "new"  # very first visit
    elif months_diff <= 3:
        return "old"
    else:
        # Reset: treat as new case, update first_registration
        return "new"
```

---

### 4.2 Appointment Status Logic

| Status    | Condition                                                              |
|-----------|------------------------------------------------------------------------|
| `future`  | Appointment date is a future date (booked by phone in advance)        |
| `waiting` | Appointment is today, not yet called in                               |
| `ongoing` | Receptionist marked them as currently with the doctor                 |
| `done`    | Receptionist marked done after payment; triggers log write            |

**Auto-transition rule:** At midnight (or on first request of the day), any `future` appointment whose date is now today should automatically flip to `waiting`. This can be a scheduled job or a lazy-check on API call.

---

### 4.3 Fees Logic

Maintain a config table or a constants file:

```python
FEES = {
    "new":       200,   # example amounts
    "old":       100,
    "exclusive":   0,
}
```

When `case_type` is computed, set `fees` automatically. Receptionist can override if needed.

---

### 4.4 Login Flow

```
POST /auth/login { username, password }
    1. Query user_roles WHERE username = ? → get role
    2. If not found → 401 Unauthorized
    3. Query user_details WHERE username = ? → get password_hash
    4. bcrypt.verify(input_password, password_hash)
    5. If mismatch → 401 Unauthorized
    6. Issue JWT: { sub: username, role: role, exp: +8h }
    7. Return { token, role }

Frontend:
    - Store JWT in memory (or httpOnly cookie)
    - role == 'doctor' → redirect to /doctor
    - role == 'staff'  → redirect to /staff
```

---

## 5. Backend API Design

All routes are prefixed with `/api`. Protected routes require `Authorization: Bearer <token>`.

### Auth

| Method | Endpoint        | Access  | Description               |
|--------|-----------------|---------|---------------------------|
| POST   | `/auth/login`   | Public  | Login, returns JWT + role |
| POST   | `/auth/logout`  | Auth    | Invalidate session        |

---

### Doctor Routes

| Method | Endpoint                          | Access  | Description                                      |
|--------|-----------------------------------|---------|--------------------------------------------------|
| GET    | `/doctor/queue`                   | Doctor  | Today's waiting + ongoing appointments           |
| GET    | `/doctor/drugs/search?q=`         | Doctor  | Search medicine by name                          |
| GET    | `/doctor/drugs/{drug_id}/dosages` | Doctor  | Get preset dosage categories for a drug          |
| POST   | `/doctor/prescription`            | Doctor  | Save prescription (writes to logs table)         |

---

### Staff / Receptionist Routes

| Method | Endpoint                            | Access | Description                                          |
|--------|-------------------------------------|--------|------------------------------------------------------|
| GET    | `/staff/patients`                   | Staff  | All patients with optional `?status=` filter         |
| POST   | `/staff/patients`                   | Staff  | Register a new patient + appointment                 |
| PATCH  | `/staff/patients/{id}/status`       | Staff  | Update appointment_status (waiting/ongoing/done)     |
| GET    | `/staff/logs`                       | Staff  | View all logs                                        |

---

### Shared / Admin Routes

| Method | Endpoint              | Access  | Description                |
|--------|-----------------------|---------|----------------------------|
| GET    | `/users`              | Admin   | List all staff/doctors     |
| POST   | `/users`              | Admin   | Add a new staff/doctor     |
| DELETE | `/users/{username}`   | Admin   | Remove a user              |

---

## 6. Frontend Pages & Components

### 6.1 Login Page (`/`)

- Centered card with hospital name/logo
- Fields: Username, Password
- On submit: POST `/auth/login`
- On success: redirect based on role
- On failure: show inline error message
- No "forgot password" needed (admin resets manually)

---

### 6.2 Doctor Dashboard (`/doctor`)

#### Layout

```
┌─────────────────────────────────────────────────────────┐
│  [Hospital Name]                          [Logout]       │
├───────────────────────┬─────────────────────────────────┤
│  TODAY'S QUEUE        │  PRESCRIPTION WRITER             │
│  ─────────────────    │  ──────────────────────────────  │
│  1. Ramu (waiting)    │  Patient: Ramu Patel             │
│  2. Sita (ongoing) ●  │  Complaints: Fever, headache     │
│  3. Arjun (waiting)   │                                  │
│                       │  🔍 Search Drug: [__________]   │
│  [Select Patient]     │                                  │
│                       │  Dosage Category: [Dropdown ▼]  │
│                       │  ○ Child <3yr                    │
│                       │  ○ Teen (3–17)                   │
│                       │  ○ Adult                         │
│                       │  ○ Senior                        │
│                       │  ○ Custom                        │
│                       │                                  │
│                       │  [+ Add to Prescription]         │
│                       │                                  │
│                       │  ─── PRESCRIPTION PREVIEW ───    │
│                       │  [Table renders here]            │
│                       │                                  │
│                       │  Additional Comments:            │
│                       │  [_________________________]     │
│                       │                                  │
│                       │  [🗑 Clear All]  [🖨 Print]     │
└───────────────────────┴─────────────────────────────────┘
```

#### Queue Panel
- Fetched from `GET /doctor/queue` on page load
- Auto-refreshes every 30 seconds (or uses WebSocket)
- Each queue item shows: Name, complaint summary, status badge
- Clicking a patient loads their info into the prescription writer
- Patients with `done` status disappear from the list

#### Drug Search
- Debounced input (300ms delay before API call)
- Returns drug name + available preset dosage templates
- Clicking a result populates the dosage form

#### Dosage Form (per drug added)
- **Category dropdown:** Child <3yr / Teen 3–17 / Adult / Senior / Custom
- Each category pre-fills the grid below:

| Field              | Options                                     |
|--------------------|---------------------------------------------|
| Morning (Take?)    | Take (1) / Not Take (0)                    |
| Afternoon (Take?)  | Take (1) / Not Take (0)                    |
| Evening (Take?)    | Take (1) / Not Take (0)                    |
| When (per slot)    | Before Meal / After Meal                   |
| Dosage (per slot)  | Amount in mL (syrup) or count (tablets)    |

---

### 6.3 Prescription Preview (on Doctor Page)

Rendered as a printable div. For each added medicine:

```
┌──────────────┬───────────┬─────────────┬───────────┐
│  Drug Name   │  Morning  │  Afternoon  │  Evening  │
├──────────────┼───────────┼─────────────┼───────────┤
│ Take/Not Take│     1     │      0      │     1     │
│ When         │After Meal │      -      │After Meal │
│ Dosage       │  10 mL    │      -      │  10 mL    │
└──────────────┴───────────┴─────────────┴───────────┘
```

- Multiple drugs stack vertically
- Space below table for handwritten comments + doctor's signature
- **Print button** triggers `window.print()` — a `@media print` CSS rule hides everything except the prescription div

---

### 6.4 Receptionist Dashboard (`/staff`)

#### Layout

```
┌────────────────────────────────────────────────────────────┐
│  [Hospital Name]                               [Logout]     │
├────────────────────────────────────────────────────────────┤
│  [+ Add New Patient]      Filter: [All ▼][Waiting][Done]   │
├────────────────────────────────────────────────────────────┤
│ # │ Name        │ Age │ Case  │ Status  │ Complaints │ Act  │
│ 1 │ Ramu Patel  │ 34  │ old   │ waiting │ Fever      │ [▶▶] │
│ 2 │ Sita Devi   │ 28  │ new   │ ongoing │ Cough      │ [✓]  │
│ 3 │ Arjun K.    │ 45  │ excl. │ done    │ Checkup    │  -   │
└────────────────────────────────────────────────────────────┘
```

#### Actions per patient row
- **▶ (Ongoing):** Mark patient as currently in consultation → status = `ongoing`
- **✓ (Done):** Mark patient as done → status = `done` → triggers log write → patient disappears from active view
- Filters: `All`, `Waiting`, `Ongoing`, `Done`

#### Add New Patient Modal/Form

Fields:
- Full Name `*`
- Age `*`
- Sex `*`
- Contact
- Location (village/city)
- Is Exclusive? (checkbox) — if checked, case_type = null, fees = 0
- Appointment Date & Time `*`
- Complaints (text area)
- Appointment Type: Today / Future

On submit: POST `/staff/patients`
- Backend auto-computes case_type and fees
- If appointment_date is today → status = `waiting`
- If appointment_date is future → status = `future`

---

## 7. Feature Deep-Dives

### 7.1 Prescription JSON Structure (stored in logs.prescribed_medicines)

```json
[
  {
    "drug_name": "Paracetamol 500mg",
    "form": "tablet",
    "morning":   { "take": 1, "when": "after meal", "dosage": "1 tablet" },
    "afternoon": { "take": 0, "when": null,          "dosage": null       },
    "evening":   { "take": 1, "when": "after meal",  "dosage": "1 tablet" }
  },
  {
    "drug_name": "Amoxicillin Syrup",
    "form": "syrup",
    "morning":   { "take": 1, "when": "before meal", "dosage": "10 mL" },
    "afternoon": { "take": 1, "when": "before meal", "dosage": "10 mL" },
    "evening":   { "take": 1, "when": "before meal", "dosage": "10 mL" }
  }
]
```

---

### 7.2 Preset Dosage Categories (Drug DB Table)

Add a 5th helper table `drug_dosages` (not part of original 4 but a supporting config table):

```sql
CREATE TABLE drug_dosages (
    id          SERIAL PRIMARY KEY,
    drug_name   VARCHAR(100) NOT NULL,
    category    VARCHAR(20)  NOT NULL,  -- 'child', 'teen', 'adult', 'senior'
    form        VARCHAR(20)  NOT NULL,  -- 'tablet', 'syrup', 'capsule'
    morning_take     BOOLEAN DEFAULT TRUE,
    morning_when     VARCHAR(20),
    morning_dosage   VARCHAR(20),
    afternoon_take   BOOLEAN DEFAULT FALSE,
    afternoon_when   VARCHAR(20),
    afternoon_dosage VARCHAR(20),
    evening_take     BOOLEAN DEFAULT TRUE,
    evening_when     VARCHAR(20),
    evening_dosage   VARCHAR(20)
);
```

Doctors can add custom presets via a "Save as Preset" option.

---

### 7.3 Log Write on Mark Done (Critical Trigger)

When receptionist hits **Done** for a patient:

```
PATCH /staff/patients/{id}/status  { status: "done", diagnosis, tests }
    Backend:
        1. Update patients SET appointment_status = 'done'
        2. Fetch last prescription from in-memory/session or doctor has already POSTed it
        3. INSERT INTO logs (log_date, patient_id, patient_name, diagnosis,
                             prescribed_medicines, tests_or_procedures)
        4. Return 200 OK
```

> **Design Decision:** Doctor saves prescription via `POST /doctor/prescription` when done with the patient. This sets a `prescription_ready` flag on the patient row. When receptionist marks done, the backend reads this saved prescription and finalizes the log.

---

### 7.4 Print Layout (CSS)

```css
@media print {
  body > *:not(#prescription-area) {
    display: none !important;
  }
  #prescription-area {
    display: block;
    width: 100%;
    font-size: 12pt;
  }
  .no-print {
    display: none !important;
  }
}
```

Print area includes:
- Hospital name + logo header
- Patient name, age, sex, date
- Prescription table (all drugs)
- Doctor's notes area (blank lines for handwriting)
- Signature line at bottom

---

### 7.5 Future → Waiting Auto-Transition

Two approaches (pick one):

**Option A — Lazy Check (Simpler):**
On every `GET /staff/patients` or `GET /doctor/queue`, the backend runs:
```sql
UPDATE patients
SET appointment_status = 'waiting'
WHERE appointment_status = 'future'
  AND DATE(appointment_date) = CURRENT_DATE;
```

**Option B — Scheduled Job (Cleaner):**
Use APScheduler in FastAPI to run the update daily at midnight:
```python
from apscheduler.schedulers.asyncio import AsyncIOScheduler
scheduler = AsyncIOScheduler()
scheduler.add_job(flip_future_to_waiting, 'cron', hour=0, minute=0)
```

---

## 8. Development Phases

### Phase 1 — Foundation (Week 1)
- [ ] Initialize FastAPI project with folder structure
- [ ] Set up PostgreSQL on Neon, write schema migrations
- [ ] Implement `/auth/login` with bcrypt + JWT
- [ ] Seed master admin user
- [ ] Set up Netlify frontend with login page HTML/CSS
- [ ] Test login → JWT → role redirect

---

### Phase 2 — Receptionist Core (Week 2)
- [ ] Build `GET /staff/patients` with status filters
- [ ] Build `POST /staff/patients` (new patient registration)
- [ ] Implement case_type + fees auto-calculation logic
- [ ] Build `PATCH /staff/patients/{id}/status`
- [ ] Wire up Receptionist Dashboard frontend
- [ ] Test: add patient → mark ongoing → mark done → verify log written

---

### Phase 3 — Doctor Core (Week 3)
- [ ] Build `GET /doctor/queue` (today's waiting + ongoing)
- [ ] Build drug search endpoint + seed some drugs
- [ ] Build `GET /doctor/drugs/{id}/dosages`
- [ ] Build prescription writer UI (drug search + dosage form + preview table)
- [ ] Build `POST /doctor/prescription`
- [ ] Test: full prescription write → save → print preview

---

### Phase 4 — Print & Logs (Week 4)
- [ ] Finalize print CSS for prescription layout
- [ ] Ensure log write on done is atomic (use DB transaction)
- [ ] Auto-transition future → waiting (lazy check or cron)
- [ ] Build basic logs viewer for staff
- [ ] End-to-end test: full patient journey

---

### Phase 5 — Polish & Deploy (Week 5)
- [ ] Input validation (all forms)
- [ ] Error handling (expired JWT, network errors, 404s)
- [ ] Loading states and empty states in UI
- [ ] Mobile responsiveness (at least receptionist page)
- [ ] Deploy backend to Koyeb
- [ ] Deploy frontend to Netlify
- [ ] Connect Neon PostgreSQL
- [ ] Final walkthrough and smoke test

---

## 9. Edge Cases & Validations

| Scenario                                               | Handling                                                              |
|--------------------------------------------------------|-----------------------------------------------------------------------|
| Doctor logs in from two tabs                           | JWT is stateless; both tabs work independently                        |
| Receptionist marks patient done before prescription    | Warn: "Prescription not yet submitted by doctor." Allow override.    |
| Patient with same name registered twice                | Use `id` as primary key, not name; warn staff of potential duplicate |
| case_type renewal: exactly 3 months                    | Use `<=` for old case (3 months inclusive = old)                     |
| Exclusive patient fee override                         | Staff can manually set fees; backend defaults to 0 for exclusive     |
| Future appointment not attended                        | Staff can mark as `cancelled` (add to enum if needed)                |
| Drug not found in search                               | Allow doctor to type custom drug name + enter dosage manually        |
| Two patients `ongoing` simultaneously                  | Allowed (hospital may have multiple consultation rooms)              |
| JWT expired mid-session                                | Redirect to login with message "Session expired"                     |
| Salary column for master admin                         | DB allows NULL; admin creation script explicitly passes `None`       |

---

## 10. Folder Structure

```
hospital-management/
├── backend/
│   ├── main.py                    # FastAPI app entry point
│   ├── config.py                  # DB URL, JWT secret, fee constants
│   ├── database.py                # DB connection pool (asyncpg)
│   ├── models/
│   │   ├── user.py                # Pydantic models for user
│   │   └── patient.py             # Pydantic models for patient, log
│   ├── routes/
│   │   ├── auth.py                # /auth/login, /auth/logout
│   │   ├── doctor.py              # /doctor/* routes
│   │   └── staff.py               # /staff/* routes
│   ├── services/
│   │   ├── case_logic.py          # case_type + fees computation
│   │   ├── log_writer.py          # atomic log write on done
│   │   └── scheduler.py           # APScheduler future→waiting job
│   └── requirements.txt
│
├── frontend/
│   ├── index.html                 # Login page
│   ├── doctor.html                # Doctor dashboard
│   ├── staff.html                 # Receptionist dashboard
│   ├── css/
│   │   ├── main.css
│   │   └── print.css              # @media print styles
│   └── js/
│       ├── auth.js                # Login, JWT storage, redirect
│       ├── doctor.js              # Queue polling, prescription writer
│       └── staff.js               # Patient table, add modal, mark done
│
├── db/
│   └── schema.sql                 # All CREATE TABLE statements
│
└── README.md
```

---

## Quick Reference: Status Flow Diagram

```
New Appointment Booked
        │
        ├─── Date is TODAY ──────────────> [waiting]
        │                                      │
        └─── Date is FUTURE ──> [future]       │ Receptionist clicks ▶
                                    │          ▼
                     Midnight/     │       [ongoing]  ← Patient in room
                     lazy check    │          │
                                   ▼          │ Doctor writes prescription
                              [waiting]       │ Receptionist clicks ✓
                                              ▼
                                          [done]  → LOG WRITTEN → disappears from queue
```

---

*Plan version 1.0 — ready for implementation.*
