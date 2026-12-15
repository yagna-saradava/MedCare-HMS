export type UserRole = 'doctor' | 'staff';

export type AppointmentStatus =
  | 'future'
  | 'waiting'
  | 'called'
  | 'ongoing'
  | 'done_consultation'
  | 'done';

export type CaseType = 'new' | 'old' | 'exclusive';

export type DosageCategory = 'adult' | 'child' | 'teen' | 'senior' | 'custom';

export type MealTiming = 'before' | 'after' | 'any';

export interface AuthUser {
  username: string;
  role: UserRole;
  qualifications?: string | null;
  active_hours?: string | null;
}

export interface DoseSlot {
  take: 0 | 1;
  when: MealTiming | null;
  dosage: string | null;
}

export interface PrescribedDrug {
  drug_name: string;
  form: string;
  duration_days?: number | null;
  morning: DoseSlot;
  afternoon: DoseSlot;
  evening: DoseSlot;
}

export interface PatientQueueItem {
  id: number;
  appointment_id: number | null;
  full_name: string;
  complaints?: string | null;
  case_type: CaseType;
  appointment_status: AppointmentStatus;
  age: number;
  gender: 'male' | 'female' | 'other';
  contact?: string | null;
  location?: string | null;
  appointment_date?: string | null;
  diagnosis?: string | null;
  prescribed_medicines?: PrescribedDrug[] | null;
  additional_notes?: string | null;
}

export interface StaffAppointmentItem {
  id: number;
  appointment_id: number | null;
  full_name: string;
  age: number;
  gender?: string | null;
  contact?: string | null;
  location?: string | null;
  appointment_date?: string | null;
  case_type: CaseType;
  appointment_status: AppointmentStatus;
  complaints?: string | null;
  diagnosis?: string | null;
  prescribed_medicines?: PrescribedDrug[] | null;
  fees: number | null;
  payment_status: string | null;
  payment_mode: string | null;
}

export interface DrugSearchItem {
  drug_name: string;
  generic_name?: string | null;
  brand_names: string[];
  drug_class?: string | null;
  form: string;
  route?: string | null;
  strengths: string[];
  source: string;
  is_common: boolean;
  search_count: number;
  select_count: number;
  last_used_at?: string | null;
  cache_badge?: 'frequent' | 'recent' | 'common' | 'openfda' | 'rxterms' | string | null;
  cache_score: number;
  has_warnings: boolean;
  warnings_summary?: string | null;
}

export interface OpenFdaData {
  indications_and_usage?: string | null;
  dosage_and_administration?: string | null;
  dosage_forms_and_strengths?: string | null;
  warnings?: string | null;
  boxed_warning?: string | null;
  contraindications?: string | null;
  drug_interactions?: string | null;
  pediatric_use?: string | null;
  geriatric_use?: string | null;
  pregnancy?: string | null;
  rxcui?: string[];
  spl_set_id?: string | null;
}

export interface CategoryPreset {
  form: string;
  morning_take: 'take' | 'nottake';
  morning_when: MealTiming;
  morning_dosage: string;
  afternoon_take: 'take' | 'nottake';
  afternoon_when: MealTiming;
  afternoon_dosage: string;
  evening_take: 'take' | 'nottake';
  evening_when: MealTiming;
  evening_dosage: string;
}

export interface DrugPresetResponse {
  drug_name: string;
  generic_name?: string | null;
  drug_class?: string | null;
  form: string;
  route?: string | null;
  presets: Record<string, CategoryPreset>;
  openfda_data?: OpenFdaData | null;
}

export interface SafetyWarning {
  severity: 'high' | 'medium';
  code: string;
  title: string;
  message: string;
}

export interface PatientHistoryEntry {
  id: number;
  log_date: string;
  diagnosis?: string | null;
  prescribed_medicines: PrescribedDrug[];
  tests_or_procedures?: string | null;
}

export interface DetectCaseResponse {
  found: boolean;
  patient_id?: number;
  full_name?: string;
  contact?: string;
  age?: number;
  gender?: 'male' | 'female' | 'other';
  location?: string;
  first_registration?: string | null;
  detected_case: CaseType;
  fee: number;
  reason: string;
  has_active_appointment: boolean;
  active_status?: AppointmentStatus | null;
}

export interface FinanceTransaction {
  appointment_id: number;
  invoice_no: string;
  patient_id: number;
  patient_name: string;
  date: string;
  case_type: CaseType;
  fees: number;
  payment_status: string;
  payment_mode: string;
  appointment_status: AppointmentStatus;
}

export interface FinanceSummaryResponse {
  summary: {
    total_revenue: number;
    pending_revenue: number;
    today_revenue: number;
    month_revenue: number;
    total_transactions: number;
    new_cases: { count: number; revenue: number };
    old_cases: { count: number; revenue: number };
    exclusive_cases: { count: number; revenue: number };
    payment_modes: Record<string, { count: number; amount: number }>;
  };
  transactions: FinanceTransaction[];
}

export interface ConsultationLog {
  id: number;
  log_date: string;
  patient_id: number | null;
  patient_name: string;
  diagnosis?: string | null;
  prescribed_medicines?: PrescribedDrug[] | null;
  tests_or_procedures?: string | null;
  fees: number;
  payment_mode: string;
}
