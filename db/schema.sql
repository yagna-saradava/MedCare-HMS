CREATE TYPE case_type AS ENUM ('new', 'old', 'exclusive');
CREATE TYPE appt_status AS ENUM ('future', 'waiting', 'ongoing', 'done', 'called', 'done_consultation');
CREATE TYPE role AS ENUM ('doctor', 'staff');
CREATE TYPE gender AS ENUM ('male', 'female', 'other');

CREATE TABLE IF NOT EXISTS user_roles (
    username VARCHAR(100) PRIMARY KEY,
    role role NOT NULL
);

CREATE TABLE IF NOT EXISTS user_details (
    username VARCHAR(100) PRIMARY KEY REFERENCES user_roles(username) ON DELETE CASCADE,
    password_hash TEXT NOT NULL,
    dob DATE NOT NULL,
    age INT NOT NULL,
    salary NUMERIC(10,2),
    admission_date DATE NOT NULL,
    gender gender,
    qualifications TEXT,
    active_hours VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS patients (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    age INT NOT NULL,
    gender gender NOT NULL,
    contact VARCHAR(15),
    location VARCHAR(100),
    first_registration DATE DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS appointments (
    id SERIAL PRIMARY KEY,
    patient_id INT NOT NULL REFERENCES patients(id),
    appointment_date TIMESTAMP NOT NULL DEFAULT NOW(),
    appointment_status appt_status NOT NULL,
    case_type case_type NOT NULL,
    fees NUMERIC(8, 2) NOT NULL,
    payment_status VARCHAR(20) DEFAULT 'paid',
    payment_mode VARCHAR(20) DEFAULT 'cash',
    complaints TEXT,
    diagnosis TEXT,
    prescribed_medicines JSONB,
    additional_notes TEXT
);

CREATE TABLE IF NOT EXISTS logs (
    id SERIAL PRIMARY KEY,
    log_date TIMESTAMP NOT NULL DEFAULT NOW(),
    patient_id INT REFERENCES patients(id),
    patient_name VARCHAR(100) NOT NULL,
    diagnosis TEXT,
    prescribed_medicines JSONB,
    tests_or_procedures TEXT,
    fees NUMERIC(8, 2) DEFAULT 0.00,
    payment_mode VARCHAR(20) DEFAULT 'cash'
);

CREATE TABLE IF NOT EXISTS drug_dosages (
    id SERIAL PRIMARY KEY,
    drug_name VARCHAR(100) NOT NULL,
    category VARCHAR(20) NOT NULL,
    form VARCHAR(20) NOT NULL DEFAULT 'tablet',
    morning_take BOOLEAN DEFAULT TRUE,
    morning_when VARCHAR(20) DEFAULT 'after',
    morning_dosage VARCHAR(50) DEFAULT '1 tablet',
    afternoon_take BOOLEAN DEFAULT FALSE,
    afternoon_when VARCHAR(20) DEFAULT 'after',
    afternoon_dosage VARCHAR(50) DEFAULT '',
    evening_take BOOLEAN DEFAULT TRUE,
    evening_when VARCHAR(20) DEFAULT 'after',
    evening_dosage VARCHAR(50) DEFAULT '1 tablet'
);
