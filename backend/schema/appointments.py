from pydantic import BaseModel, ConfigDict

from models.enums import appt_status, case_type


class appointmentsQueue(BaseModel):
    id: int
    appointment_id: int | None = None
    full_name: str
    age: int
    gender: str | None = None
    contact: str | None = None
    location: str | None = None
    appointment_date: str | None = None
    case_type: case_type
    appointment_status: appt_status
    complaints: str | None = ""
    diagnosis: str | None = None
    prescribed_medicines: list[dict] | None = None
    fees: float | None = None
    payment_status: str | None = "pending"
    payment_mode: str | None = "pending"

    model_config = ConfigDict(from_attributes=True)
