from pydantic import BaseModel, ConfigDict

from models.enums import appt_status, case_type, gender


class patientQueue(BaseModel):
    id: int
    appointment_id: int | None = None
    full_name: str
    complaints: str | None = ""
    case_type: case_type
    appointment_status: appt_status
    age: int
    gender: gender
    contact: str | None = None
    location: str | None = None
    appointment_date: str | None = None
    diagnosis: str | None = None
    prescribed_medicines: list[dict] | None = None
    additional_notes: str | None = None

    model_config = ConfigDict(from_attributes=True)
