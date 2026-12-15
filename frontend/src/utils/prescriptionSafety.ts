import type { DosageCategory, DoseSlot, PrescribedDrug, SafetyWarning } from '../types/hms';

export function isValidDosageText(val: string | null | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (/^[-–—]+$/.test(trimmed)) return false;
  const numMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\b/);
  if (numMatch) {
    const parsed = Number.parseFloat(numMatch[1]);
    if (Number.isNaN(parsed) || parsed <= 0) return false;
  }
  return true;
}

export interface DrugDraftValidationResult {
  valid: boolean;
  errors: {
    drugName?: string;
    slots?: string;
    morning?: string;
    afternoon?: string;
    evening?: string;
    duration?: string;
  };
}

export function validateDrugDraft(params: {
  drugName: string;
  morning: DoseSlot;
  afternoon: DoseSlot;
  evening: DoseSlot;
  durationDays?: number | null;
  existingDrugs: PrescribedDrug[];
  editingIndex?: number | null;
}): DrugDraftValidationResult {
  const errors: DrugDraftValidationResult['errors'] = {};
  const cleanName = params.drugName.trim().replace(/\s+/g, ' ');

  if (cleanName.length < 2) {
    errors.drugName = 'Enter a valid medication name (at least 2 characters).';
  } else {
    const dupIdx = params.existingDrugs.findIndex(
      (d, idx) =>
        idx !== params.editingIndex &&
        d.drug_name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dupIdx !== -1) {
      errors.drugName = `"${cleanName}" is already in this prescription. Edit the existing row instead.`;
    }
  }

  if (
    params.morning.take === 0 &&
    params.afternoon.take === 0 &&
    params.evening.take === 0
  ) {
    errors.slots = 'Select "Take" for at least one time slot (Morning, Afternoon, or Evening).';
  }

  if (params.morning.take === 1 && !isValidDosageText(params.morning.dosage)) {
    errors.morning = 'Morning dosage cannot be empty or zero when marked Take.';
  }
  if (params.afternoon.take === 1 && !isValidDosageText(params.afternoon.dosage)) {
    errors.afternoon = 'Afternoon dosage cannot be empty or zero when marked Take.';
  }
  if (params.evening.take === 1 && !isValidDosageText(params.evening.dosage)) {
    errors.evening = 'Evening dosage cannot be empty or zero when marked Take.';
  }

  if (
    params.durationDays !== undefined &&
    params.durationDays !== null &&
    (Number.isNaN(params.durationDays) || params.durationDays < 1 || params.durationDays > 365)
  ) {
    errors.duration = 'Duration must be between 1 and 365 days.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

const PPI_WORDS = ['pantoprazole', 'omeprazole', 'rabeprazole', 'esomeprazole', 'lansoprazole'];
const NSAID_WORDS = ['ibuprofen', 'diclofenac', 'aceclofenac', 'naproxen', 'ketorolac', 'etoricoxib', 'aspirin'];
const QT_WORDS = ['ondansetron', 'azithromycin', 'ciprofloxacin', 'levofloxacin', 'fluconazole'];
const ANTICOAG_STEROID_WORDS = ['warfarin', 'clopidogrel', 'apixaban', 'rivaroxaban', 'aspirin', 'prednisolone', 'dexamethasone'];
const PARA_WORDS = ['paracetamol', 'acetaminophen'];

function hasAny(name: string, list: string[]): boolean {
  const low = name.toLowerCase();
  return list.some((w) => low.includes(w));
}

export function evaluateClientSafetyWarnings(
  drugs: PrescribedDrug[],
  patientAge?: number | null,
  dosageCategory?: DosageCategory
): SafetyWarning[] {
  const warnings: SafetyWarning[] = [];
  const names = drugs.map((d) => d.drug_name);

  const ppis = names.filter((n) => hasAny(n, PPI_WORDS));
  if (ppis.length > 1) {
    warnings.push({
      severity: 'medium',
      code: 'DUPLICATE_PPI',
      title: 'Duplicate Proton Pump Inhibitor',
      message: `Multiple PPIs (${ppis.join(', ')}) selected. Verify dual therapy is intentional.`,
    });
  }

  const nsaids = names.filter((n) => hasAny(n, NSAID_WORDS));
  if (nsaids.length > 1) {
    warnings.push({
      severity: 'high',
      code: 'DUPLICATE_NSAID',
      title: 'Duplicate NSAID Therapy',
      message: `Combining ${nsaids.join(' + ')} elevates GI bleed & renal toxicity risk.`,
    });
  }

  const paras = names.filter((n) => hasAny(n, PARA_WORDS));
  if (paras.length > 1) {
    warnings.push({
      severity: 'high',
      code: 'DUPLICATE_ACETAMINOPHEN',
      title: 'Duplicate Paracetamol Warning',
      message: `Multiple paracetamol sources (${paras.join(', ')}) increase hepatotoxicity risk.`,
    });
  }

  const hasDom = names.some((n) => n.toLowerCase().includes('domperidone'));
  const qtDrugs = names.filter((n) => hasAny(n, QT_WORDS));
  if (hasDom && qtDrugs.length > 0) {
    warnings.push({
      severity: 'high',
      code: 'QT_PROLONGATION',
      title: 'Additive QT-Prolongation Risk',
      message: `Domperidone + ${qtDrugs.join(', ')} may prolong QT interval.`,
    });
  }

  const hasClop = names.some((n) => n.toLowerCase().includes('clopidogrel'));
  const cypPpi = names.filter((n) => /omeprazole|esomeprazole/i.test(n));
  if (hasClop && cypPpi.length > 0) {
    warnings.push({
      severity: 'high',
      code: 'PPI_CLOPIDOGREL',
      title: 'Clopidogrel + CYP2C19 PPI Interaction',
      message: 'Omeprazole/Esomeprazole reduces Clopidogrel efficacy. Prefer Pantoprazole.',
    });
  }

  const bleedCo = names.filter((n) => hasAny(n, ANTICOAG_STEROID_WORDS));
  if (nsaids.length > 0 && bleedCo.length > 0) {
    warnings.push({
      severity: 'high',
      code: 'GI_BLEED_RISK',
      title: 'Elevated GI Bleeding Risk',
      message: `NSAID (${nsaids.join(', ')}) alongside ${bleedCo.join(', ')} warrants PPI gastroprotection.`,
    });
  }

  if (patientAge !== undefined && patientAge !== null) {
    if (patientAge < 3 && (dosageCategory === 'adult' || dosageCategory === 'senior')) {
      warnings.push({
        severity: 'high',
        code: 'AGE_PRESET_MISMATCH_INFANT',
        title: 'Pediatric Age Mismatch (<3 yrs)',
        message: `Patient is ${patientAge} yrs old, while "${dosageCategory}" preset is active.`,
      });
    } else if (patientAge >= 65 && dosageCategory === 'child') {
      warnings.push({
        severity: 'medium',
        code: 'AGE_PRESET_MISMATCH_SENIOR',
        title: 'Senior Age Mismatch',
        message: `Patient is ${patientAge} yrs old, while "child" preset is selected.`,
      });
    }

    if (patientAge < 12 && names.some((n) => n.toLowerCase().includes('aspirin'))) {
      warnings.push({
        severity: 'high',
        code: 'PEDIATRIC_REYE',
        title: 'Pediatric Aspirin Contraindication',
        message: 'Avoid Aspirin in children <12 yrs due to Reye syndrome risk.',
      });
    }

    if (patientAge >= 65 && nsaids.length > 0) {
      warnings.push({
        severity: 'medium',
        code: 'GERIATRIC_NSAID',
        title: 'Geriatric NSAID Precaution (65+ yrs)',
        message: `NSAID use in ${patientAge}-year-old increases GI ulcer and renal risk.`,
      });
    }
  }

  return warnings;
}
