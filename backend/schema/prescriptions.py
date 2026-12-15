import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


def _is_valid_dosage_text(val: str) -> bool:
    """Validate that a dosage string is non-empty and not zero/negative."""
    stripped = val.strip()
    if not stripped:
        return False
    # Reject bare zero or negative numbers such as "0", "-1", "0 mg", "-5 ml"
    match = re.match(r"^(-?\d+(?:\.\d+)?)\b", stripped)
    if match:
        num = float(match.group(1))
        if num <= 0:
            return False
    if re.fullmatch(r"[-–—]+", stripped):
        return False
    return True


class DoseSlot(BaseModel):
    take: int = Field(..., ge=0, le=1)
    when: Literal["before", "after", "any"] | None = "after"
    dosage: str | None = None

    @model_validator(mode="after")
    def validate_slot_dosage(self) -> "DoseSlot":
        if self.take == 1:
            if not self.dosage or not _is_valid_dosage_text(self.dosage):
                raise ValueError(
                    "Dosage is required and must be positive whenever a time slot is marked 'Take'."
                )
            self.dosage = self.dosage.strip()
            if self.when is None:
                self.when = "after"
        else:
            self.when = None
            self.dosage = None
        return self


class PrescribedDrugItem(BaseModel):
    drug_name: str = Field(..., min_length=2, max_length=255)
    form: str = Field(default="tablet", max_length=40)
    duration_days: int | None = Field(default=None, ge=1, le=365)
    morning: DoseSlot
    afternoon: DoseSlot
    evening: DoseSlot

    @field_validator("drug_name")
    @classmethod
    def clean_drug_name(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Drug name must be at least 2 characters long.")
        return cleaned

    @model_validator(mode="after")
    def validate_at_least_one_slot(self) -> "PrescribedDrugItem":
        if self.morning.take == 0 and self.afternoon.take == 0 and self.evening.take == 0:
            raise ValueError(
                f"'{self.drug_name}' must have at least one active dose slot (Morning, Afternoon, or Evening)."
            )
        return self


class PrescriptionPayload(BaseModel):
    patient_id: int = Field(..., gt=0)
    appointment_id: int | None = Field(default=None, gt=0)
    diagnosis: str | None = ""
    prescriptions: list[PrescribedDrugItem] = Field(default_factory=list)
    additional_comments: str | None = ""

    @model_validator(mode="after")
    def validate_prescription_safety(self) -> "PrescriptionPayload":
        diag = (self.diagnosis or "").strip()
        self.diagnosis = diag
        self.additional_comments = (self.additional_comments or "").strip()

        if not diag and len(self.prescriptions) == 0:
            raise ValueError(
                "Please enter a clinical diagnosis or add at least one medication before saving."
            )

        seen_names: set[str] = set()
        for med in self.prescriptions:
            key = med.drug_name.lower()
            if key in seen_names:
                raise ValueError(
                    f"Duplicate medication '{med.drug_name}' detected in prescription. Edit the existing entry instead."
                )
            seen_names.add(key)

        return self
