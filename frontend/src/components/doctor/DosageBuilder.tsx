import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Info,
  Plus,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type {
  CategoryPreset,
  DosageCategory,
  DoseSlot,
  DrugPresetResponse,
  MealTiming,
  PrescribedDrug,
} from '../../types/hms';
import { validateDrugDraft } from '../../utils/prescriptionSafety';

interface DosageBuilderProps {
  drugName: string;
  presetData: DrugPresetResponse | null;
  category: DosageCategory;
  onCategoryChange: (cat: DosageCategory) => void;
  disabled?: boolean;
  existingDrugs: PrescribedDrug[];
  editingIndex: number | null;
  editingDrug: PrescribedDrug | null;
  onCancelEdit: () => void;
  onSubmitDrug: (drug: PrescribedDrug, editIndex: number | null) => void;
}

const DEFAULT_SLOT_TAKE = (dose: string): DoseSlot => ({
  take: 1,
  when: 'after',
  dosage: dose,
});

const DEFAULT_SLOT_SKIP: DoseSlot = {
  take: 0,
  when: null,
  dosage: null,
};

const QUICK_DOSES_BY_FORM: Record<string, string[]> = {
  tablet: ['1/2 tablet', '1 tablet', '2 tablets'],
  capsule: ['1 capsule', '2 capsules'],
  syrup: ['2.5 mL', '5 mL', '10 mL', '15 mL'],
  drops: ['0.5 mL', '1 mL', '5 drops'],
  sachet: ['1/2 sachet', '1 sachet'],
  inhaler: ['1 puff', '2 puffs'],
  injection: ['1 ampoule', '1 vial'],
  ointment: ['Apply thin layer'],
};

export function DosageBuilder({
  drugName,
  presetData,
  category,
  onCategoryChange,
  disabled = false,
  existingDrugs,
  editingIndex,
  editingDrug,
  onCancelEdit,
  onSubmitDrug,
}: DosageBuilderProps) {
  const [form, setForm] = useState('tablet');
  const [durationDays, setDurationDays] = useState<string>('5');
  const [morning, setMorning] = useState<DoseSlot>(DEFAULT_SLOT_TAKE('1 tablet'));
  const [afternoon, setAfternoon] = useState<DoseSlot>(DEFAULT_SLOT_SKIP);
  const [evening, setEvening] = useState<DoseSlot>(DEFAULT_SLOT_TAKE('1 tablet'));
  const [showErrors, setShowErrors] = useState(false);
  const [showFdaInfo, setShowFdaInfo] = useState(false);

  // Apply drug preset when presetData or category changes (unless editing an existing item)
  useEffect(() => {
    if (editingDrug) {
      setForm(editingDrug.form || 'tablet');
      setDurationDays(
        editingDrug.duration_days ? String(editingDrug.duration_days) : ''
      );
      setMorning(editingDrug.morning);
      setAfternoon(editingDrug.afternoon);
      setEvening(editingDrug.evening);
      setShowErrors(false);
      return;
    }

    if (!presetData) return;
    const catPreset: CategoryPreset | undefined =
      presetData.presets?.[category] || presetData.presets?.adult;
    if (!catPreset) {
      setForm(presetData.form || 'tablet');
      return;
    }

    setForm(catPreset.form || presetData.form || 'tablet');
    setMorning({
      take: catPreset.morning_take === 'take' ? 1 : 0,
      when: catPreset.morning_take === 'take' ? catPreset.morning_when : null,
      dosage: catPreset.morning_take === 'take' ? catPreset.morning_dosage : null,
    });
    setAfternoon({
      take: catPreset.afternoon_take === 'take' ? 1 : 0,
      when: catPreset.afternoon_take === 'take' ? catPreset.afternoon_when : null,
      dosage: catPreset.afternoon_take === 'take' ? catPreset.afternoon_dosage : null,
    });
    setEvening({
      take: catPreset.evening_take === 'take' ? 1 : 0,
      when: catPreset.evening_take === 'take' ? catPreset.evening_when : null,
      dosage: catPreset.evening_take === 'take' ? catPreset.evening_dosage : null,
    });
    setShowErrors(false);
  }, [presetData, category, editingDrug]);

  const parsedDuration =
    durationDays.trim() === '' ? null : Number.parseInt(durationDays, 10);

  const validation = validateDrugDraft({
    drugName,
    morning,
    afternoon,
    evening,
    durationDays: parsedDuration,
    existingDrugs,
    editingIndex,
  });

  const updateSlot = (
    setter: React.Dispatch<React.SetStateAction<DoseSlot>>,
    patch: Partial<DoseSlot>
  ) => {
    setter((prev) => {
      const next: DoseSlot = { ...prev, ...patch };
      if (patch.take === 0) {
        return { take: 0, when: null, dosage: null };
      }
      if (patch.take === 1) {
        return {
          take: 1,
          when: prev.when || 'after',
          dosage: prev.dosage || '',
        };
      }
      return next;
    });
  };

  const handleAddClick = () => {
    setShowErrors(true);
    if (!validation.valid) return;

    const payload: PrescribedDrug = {
      drug_name: drugName.trim().replace(/\s+/g, ' '),
      form,
      duration_days: parsedDuration,
      morning:
        morning.take === 1
          ? {
              take: 1,
              when: morning.when || 'after',
              dosage: (morning.dosage || '').trim(),
            }
          : DEFAULT_SLOT_SKIP,
      afternoon:
        afternoon.take === 1
          ? {
              take: 1,
              when: afternoon.when || 'after',
              dosage: (afternoon.dosage || '').trim(),
            }
          : DEFAULT_SLOT_SKIP,
      evening:
        evening.take === 1
          ? {
              take: 1,
              when: evening.when || 'after',
              dosage: (evening.dosage || '').trim(),
            }
          : DEFAULT_SLOT_SKIP,
    };

    onSubmitDrug(payload, editingIndex);
    setShowErrors(false);
  };

  const fda = presetData?.openfda_data;
  const hasFdaDetails = Boolean(
    fda &&
      (fda.boxed_warning ||
        fda.warnings ||
        fda.contraindications ||
        fda.drug_interactions ||
        fda.indications_and_usage ||
        fda.dosage_and_administration)
  );

  const quickDoses = QUICK_DOSES_BY_FORM[form] || QUICK_DOSES_BY_FORM.tablet;

  const slotsConfig: Array<{
    key: 'morning' | 'afternoon' | 'evening';
    label: string;
    slot: DoseSlot;
    setter: React.Dispatch<React.SetStateAction<DoseSlot>>;
    error?: string;
  }> = [
    {
      key: 'morning',
      label: 'Morning',
      slot: morning,
      setter: setMorning,
      error: validation.errors.morning,
    },
    {
      key: 'afternoon',
      label: 'Afternoon',
      slot: afternoon,
      setter: setAfternoon,
      error: validation.errors.afternoon,
    },
    {
      key: 'evening',
      label: 'Evening',
      slot: evening,
      setter: setEvening,
      error: validation.errors.evening,
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header Row: Category & Form & Duration */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Category Preset:
          </span>
          {(
            [
              ['adult', 'Adult'],
              ['child', 'Child (<3yr)'],
              ['teen', 'Teen (3–17)'],
              ['senior', 'Senior'],
              ['custom', 'Custom'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              disabled={disabled}
              onClick={() => onCategoryChange(val)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                category === val
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <label className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            Form:
            <select
              disabled={disabled}
              value={form}
              onChange={(e) => setForm(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
            >
              <option value="tablet">Tablet</option>
              <option value="capsule">Capsule</option>
              <option value="syrup">Syrup / Suspension</option>
              <option value="drops">Drops</option>
              <option value="sachet">Sachet / Powder</option>
              <option value="inhaler">Inhaler</option>
              <option value="injection">Injection</option>
              <option value="ointment">Ointment / Gel</option>
            </select>
          </label>

          <label className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            Days:
            <input
              type="number"
              min={1}
              max={365}
              disabled={disabled}
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              placeholder="e.g. 5"
              className="w-16 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>
      </div>

      {/* OpenFDA Drug Label Reference Banner (from docs/fields.pdf metadata) */}
      {hasFdaDetails && fda && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-indigo-900">
              {fda.boxed_warning ? (
                <ShieldAlert className="h-4 w-4 text-rose-600" />
              ) : (
                <Info className="h-4 w-4 text-indigo-600" />
              )}
              <span>
                OpenFDA Drug Label Info
                {presetData?.drug_class ? ` • ${presetData.drug_class}` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowFdaInfo((prev) => !prev)}
              className="text-indigo-700 font-bold hover:underline cursor-pointer"
            >
              {showFdaInfo ? 'Hide details' : 'View warnings & interactions'}
            </button>
          </div>
          {fda.boxed_warning && (
            <p className="mt-1.5 text-rose-800 font-semibold">
              Boxed Warning: {fda.boxed_warning}
            </p>
          )}
          {showFdaInfo && (
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2 text-slate-700 border-t border-indigo-200/70 pt-2.5">
              {fda.indications_and_usage && (
                <div>
                  <span className="font-bold text-indigo-950">Indications: </span>
                  {fda.indications_and_usage}
                </div>
              )}
              {fda.dosage_and_administration && (
                <div>
                  <span className="font-bold text-indigo-950">Dosage &amp; Admin: </span>
                  {fda.dosage_and_administration}
                </div>
              )}
              {fda.warnings && (
                <div>
                  <span className="font-bold text-amber-900">Warnings: </span>
                  {fda.warnings}
                </div>
              )}
              {fda.drug_interactions && (
                <div>
                  <span className="font-bold text-rose-900">Interactions: </span>
                  {fda.drug_interactions}
                </div>
              )}
              {fda.contraindications && (
                <div>
                  <span className="font-bold text-rose-900">Contraindications: </span>
                  {fda.contraindications}
                </div>
              )}
              {(fda.pediatric_use || fda.geriatric_use) && (
                <div>
                  <span className="font-bold text-indigo-950">Special Populations: </span>
                  {fda.pediatric_use || fda.geriatric_use}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3-Slot Dosage Matrix */}
      <div className="grid gap-3 md:grid-cols-3">
        {slotsConfig.map(({ key, label, slot, setter, error }) => {
          const active = slot.take === 1;
          const hasSlotError = showErrors && Boolean(error);
          return (
            <div
              key={key}
              className={`rounded-xl border p-3.5 transition ${
                hasSlotError
                  ? 'border-rose-400 bg-rose-50/40'
                  : active
                    ? 'border-sky-200 bg-sky-50/40'
                    : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  {label}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSlot(setter, { take: 1 })}
                    className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    1 • Take
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateSlot(setter, { take: 0 })}
                    className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                      !active
                        ? 'bg-slate-600 text-white'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    0 • Skip
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Meal Timing
                  </label>
                  <select
                    disabled={disabled || !active}
                    value={slot.when || 'after'}
                    onChange={(e) =>
                      updateSlot(setter, { when: e.target.value as MealTiming })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-40 disabled:bg-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="after">After Meal</option>
                    <option value="before">Before Meal</option>
                    <option value="any">Any Time</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Dosage / Amount {active && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="text"
                    disabled={disabled || !active}
                    value={slot.dosage || ''}
                    onChange={(e) =>
                      updateSlot(setter, { dosage: e.target.value })
                    }
                    placeholder={
                      active
                        ? quickDoses[0] || 'e.g. 1 tablet'
                        : 'Not scheduled'
                    }
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-900 disabled:opacity-40 disabled:bg-slate-100 focus:outline-none ${
                      hasSlotError
                        ? 'border-rose-500 bg-white ring-2 ring-rose-500/20'
                        : 'border-slate-300 bg-white focus:border-sky-500'
                    }`}
                  />
                  {active && !disabled && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {quickDoses.map((qd) => (
                        <button
                          key={qd}
                          type="button"
                          onClick={() => updateSlot(setter, { dosage: qd })}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
                        >
                          {qd}
                        </button>
                      ))}
                    </div>
                  )}
                  {hasSlotError && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-600">
                      {error}
                    </p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Validation Error Summary */}
      {showErrors && !validation.valid && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="space-y-0.5 font-medium">
            {validation.errors.drugName && <div>{validation.errors.drugName}</div>}
            {validation.errors.slots && <div>{validation.errors.slots}</div>}
            {validation.errors.duration && <div>{validation.errors.duration}</div>}
            {(validation.errors.morning ||
              validation.errors.afternoon ||
              validation.errors.evening) && (
              <div>Please enter a valid positive dosage for every active slot.</div>
            )}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="text-xs text-slate-500">
          {editingIndex !== null
            ? `Editing medication #${editingIndex + 1}`
            : 'Safety checks enforce non-empty dosages and active slots.'}
        </div>
        <div className="flex items-center gap-2">
          {editingIndex !== null && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Cancel Edit
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={handleAddClick}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
          >
            {editingIndex !== null ? (
              <>
                <Check className="h-4 w-4" /> Update Medication
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" /> Add to Prescription
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
