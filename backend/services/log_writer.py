from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from models.appointments import appointments
from models.enums import appt_status
from models.logs import logs
from models.patients import patients


def write_consultation_log(
    db: Session,
    appointment_id: int,
    diagnosis: str | None = None,
    tests_or_procedures: str | None = None,
    prescribed_medicines: list[dict[str, Any]] | None = None,
) -> logs:
    """Atomically creates an immutable consultation log and marks the appointment done.

    Guards against duplicate log creation if an appointment is already marked done.
    """
    appmt: Any = (
        db.query(appointments).filter(appointments.id == appointment_id).first()
    )
    if not appmt:
        raise ValueError(f"Appointment with ID {appointment_id} not found.")

    if appmt.appointment_status == appt_status.done:
        existing_log = (
            db.query(logs)
            .filter(logs.patient_id == appmt.patient_id)
            .order_by(logs.id.desc())
            .first()
        )
        if existing_log:
            return existing_log

    patient: Any = db.query(patients).filter(patients.id == appmt.patient_id).first()
    patient_name = patient.full_name if patient else f"Patient #{appmt.patient_id}"

    final_diagnosis = diagnosis if diagnosis is not None else appmt.diagnosis
    final_tests = (
        tests_or_procedures
        if tests_or_procedures is not None
        else appmt.additional_notes
    )
    final_prescriptions = (
        prescribed_medicines
        if prescribed_medicines is not None
        else appmt.prescribed_medicines
    )
    final_fees = getattr(appmt, "fees", 0.0)
    final_payment_mode = getattr(appmt, "payment_mode", "cash")

    log_entry = logs(
        log_date=datetime.now(UTC),
        patient_id=appmt.patient_id,
        patient_name=patient_name,
        diagnosis=final_diagnosis,
        prescribed_medicines=final_prescriptions,
        tests_or_procedures=final_tests,
        fees=final_fees,
        payment_mode=final_payment_mode,
    )
    db.add(log_entry)

    appmt.appointment_status = appt_status.done
    db.flush()

    return log_entry
