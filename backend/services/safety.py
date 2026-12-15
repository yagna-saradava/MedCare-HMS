import re
from typing import Any

from models.enums import appt_status

ALLOWED_STATUS_TRANSITIONS: dict[appt_status, set[appt_status]] = {
    appt_status.future: {appt_status.waiting},
    appt_status.waiting: {appt_status.called, appt_status.ongoing},
    appt_status.called: {appt_status.ongoing, appt_status.waiting},
    appt_status.ongoing: {appt_status.done_consultation, appt_status.called},
    appt_status.done_consultation: {appt_status.done},
    appt_status.done: set(),
}


def validate_status_transition(
    current_status: appt_status,
    target_status: appt_status,
    allow_override: bool = False,
) -> tuple[bool, str | None]:
    """Validate appointment status workflow transitions."""
    if current_status == target_status:
        return True, None

    if current_status == appt_status.done:
        return (
            False,
            "Completed appointments ('done') are finalized and cannot transition backwards.",
        )

    allowed = ALLOWED_STATUS_TRANSITIONS.get(current_status, set())
    if target_status in allowed:
        return True, None

    # Staff emergency override: allow marking 'done' before doctor submits prescription
    if (
        allow_override
        and target_status == appt_status.done
        and current_status in {appt_status.waiting, appt_status.called, appt_status.ongoing}
    ):
        return True, None

    return (
        False,
        f"Invalid workflow transition: '{current_status.value}' -> '{target_status.value}'.",
    )


def validate_phone_number(contact: str | None) -> tuple[bool, str]:
    """Clean and validate contact phone number if provided."""
    if not contact or not contact.strip():
        return True, ""
    cleaned = re.sub(r"[\s\-()]+", "", contact.strip())
    if not re.fullmatch(r"\+?\d{10,15}", cleaned):
        return (
            False,
            "Contact number must contain 10 to 15 digits (optional leading '+').",
        )
    return True, cleaned


PPI_KEYWORDS = (
    "pantoprazole",
    "omeprazole",
    "rabeprazole",
    "esomeprazole",
    "lansoprazole",
    "dexlansoprazole",
)
NSAID_KEYWORDS = (
    "ibuprofen",
    "diclofenac",
    "aceclofenac",
    "naproxen",
    "ketorolac",
    "piroxicam",
    "etoricoxib",
    "mefenamic",
    "indomethacin",
    "aspirin",
)
ANTICOAG_KEYWORDS = ("warfarin", "clopidogrel", "apixaban", "rivaroxaban", "dabigatran", "heparin")
STEROID_KEYWORDS = ("prednisolone", "prednisone", "methylprednisolone", "dexamethasone", "hydrocortisone")
QT_RISK_KEYWORDS = ("ondansetron", "azithromycin", "ciprofloxacin", "levofloxacin", "moxifloxacin", "fluconazole", "erythromycin")
FLUOROQUINOLONE_KEYWORDS = ("ciprofloxacin", "levofloxacin", "ofloxacin", "norfloxacin", "moxifloxacin")
PARACETAMOL_KEYWORDS = ("paracetamol", "acetaminophen")


def _matches_any(text: str, keywords: tuple[str, ...]) -> str | None:
    low = text.lower()
    for kw in keywords:
        if kw in low:
            return kw
    return None


def evaluate_prescription_safety(
    medications: list[dict[str, Any]],
    patient_age: int | None = None,
    dosage_category: str | None = None,
) -> dict[str, Any]:
    """Evaluate clinical safety warnings (interactions, class duplication, age checks).

    Returns:
      {
        "warnings": [{"severity": "high"|"medium", "code": str, "title": str, "message": str}],
        "has_high_risk": bool,
      }
    """
    warnings: list[dict[str, str]] = []
    names = [str(m.get("drug_name", "")).strip() for m in medications if m.get("drug_name")]
    low_names = [n.lower() for n in names]

    # 1. Duplicate therapeutic classes (PPI, NSAID, Paracetamol)
    ppis = [n for n in names if _matches_any(n, PPI_KEYWORDS)]
    if len(ppis) > 1:
        warnings.append(
            {
                "severity": "medium",
                "code": "DUPLICATE_PPI",
                "title": "Duplicate Proton Pump Inhibitor (PPI)",
                "message": f"Multiple PPIs selected ({', '.join(ppis)}). Verify if dual acid suppression is intentional.",
            }
        )

    nsaids = [n for n in names if _matches_any(n, NSAID_KEYWORDS)]
    if len(nsaids) > 1:
        warnings.append(
            {
                "severity": "high",
                "code": "DUPLICATE_NSAID",
                "title": "Duplicate NSAID Therapy",
                "message": f"Combining NSAIDs ({', '.join(nsaids)}) substantially increases GI bleeding and nephrotoxicity risk.",
            }
        )

    para_meds = [n for n in names if _matches_any(n, PARACETAMOL_KEYWORDS)]
    if len(para_meds) > 1:
        warnings.append(
            {
                "severity": "high",
                "code": "DUPLICATE_ACETAMINOPHEN",
                "title": "Duplicate Paracetamol / Acetaminophen",
                "message": f"Multiple acetaminophen-containing drugs ({', '.join(para_meds)}) increase hepatotoxicity risk (max 4g/day).",
            }
        )

    # 2. High-signal drug-drug interactions
    has_domperidone = any("domperidone" in n for n in low_names)
    qt_co = [n for n in names if _matches_any(n, QT_RISK_KEYWORDS)]
    if has_domperidone and qt_co:
        warnings.append(
            {
                "severity": "high",
                "code": "QT_PROLONGATION",
                "title": "Additive QT-Prolongation Risk",
                "message": f"Domperidone combined with {', '.join(qt_co)} may prolong QT interval. Monitor or consider alternative.",
            }
        )

    has_clopidogrel = any("clopidogrel" in n for n in low_names)
    cyp2c19_ppi = [n for n in names if "omeprazole" in n.lower() or "esomeprazole" in n.lower()]
    if has_clopidogrel and cyp2c19_ppi:
        warnings.append(
            {
                "severity": "high",
                "code": "PPI_CLOPIDOGREL",
                "title": "CYP2C19 Interaction (Clopidogrel + Omeprazole/Esomeprazole)",
                "message": "Omeprazole/Esomeprazole reduces Clopidogrel activation. Consider switching to Pantoprazole.",
            }
        )

    anticoags_or_steroids = [
        n for n in names if _matches_any(n, ANTICOAG_KEYWORDS) or _matches_any(n, STEROID_KEYWORDS)
    ]
    if nsaids and anticoags_or_steroids:
        warnings.append(
            {
                "severity": "high",
                "code": "GI_BLEED_RISK",
                "title": "High Gastrointestinal Bleeding Risk",
                "message": f"NSAID ({', '.join(nsaids)}) with {', '.join(anticoags_or_steroids)} raises GI bleed risk. Ensure PPI coverage.",
            }
        )

    has_sucralfate = any("sucralfate" in n for n in low_names)
    sucralfate_inter = [
        n
        for n in names
        if _matches_any(n, FLUOROQUINOLONE_KEYWORDS + ("doxycycline", "levothyroxine", "digoxin"))
    ]
    if has_sucralfate and sucralfate_inter:
        warnings.append(
            {
                "severity": "medium",
                "code": "SUCRALFATE_ABSORPTION",
                "title": "Drug Absorption Spacing Required",
                "message": f"Sucralfate binds {', '.join(sucralfate_inter)} in the GI tract. Separate administration by at least 2 hours.",
            }
        )

    # 3. Age-based safety checks
    if patient_age is not None:
        if patient_age < 3 and dosage_category in {"adult", "senior"}:
            warnings.append(
                {
                    "severity": "high",
                    "code": "AGE_PRESET_MISMATCH_INFANT",
                    "title": "Pediatric Age Mismatch (<3 yrs)",
                    "message": f"Patient is {patient_age} yrs old, but '{dosage_category}' preset is active. Verify weight-based pediatric dosing.",
                }
            )
        elif patient_age >= 65 and dosage_category == "child":
            warnings.append(
                {
                    "severity": "medium",
                    "code": "AGE_PRESET_MISMATCH_SENIOR",
                    "title": "Senior Age Mismatch",
                    "message": f"Patient is {patient_age} yrs old, but 'child' preset is selected.",
                }
            )

        if patient_age < 12:
            if any("aspirin" in n for n in low_names):
                warnings.append(
                    {
                        "severity": "high",
                        "code": "PEDIATRIC_REYE",
                        "title": "Pediatric Aspirin Contraindication",
                        "message": "Aspirin is generally contraindicated in children <12 yrs due to Reye's syndrome risk.",
                    }
                )
            fq = [n for n in names if _matches_any(n, FLUOROQUINOLONE_KEYWORDS)]
            if fq:
                warnings.append(
                    {
                        "severity": "high",
                        "code": "PEDIATRIC_FLUOROQUINOLONE",
                        "title": "Pediatric Fluoroquinolone Caution",
                        "message": f"{', '.join(fq)} should be avoided in children unless no safe alternative exists.",
                    }
                )

        if patient_age >= 65 and nsaids:
            warnings.append(
                {
                    "severity": "medium",
                    "code": "GERIATRIC_NSAID",
                    "title": "Geriatric NSAID Caution (65+ yrs)",
                    "message": f"NSAIDs ({', '.join(nsaids)}) carry elevated GI ulcer, renal, and CV risk in patients aged {patient_age}.",
                }
            )

    return {
        "warnings": warnings,
        "has_high_risk": any(w["severity"] == "high" for w in warnings),
    }
