import jwt
from fastapi import Depends
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from config import ALGO, SECRET_KEY, SessionLocal
from models.appointments import appointments
from models.enums import appt_status
from models.patients import patients
from services.schedular import auto_transition_future_to_waiting


def getDb():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def verifyToken(token: str):
    try:
        decoded_token = jwt.decode(token, SECRET_KEY, algorithms=[ALGO])
        return decoded_token
    except jwt.ExpiredSignatureError:
        return "Token expired"
    except jwt.PyJWTError:
        return "Invalid Token"


def queryDBforAppts(db: Session = Depends(getDb)):
    """Fetch full ordered appointment list for staff after lazy future->waiting check."""
    try:
        updated = auto_transition_future_to_waiting(db)
        if updated > 0:
            db.commit()
    except Exception as e:
        print("Scheduler auto-transition notice:", e)

    rows = (
        db.execute(
            select(
                patients.id,
                appointments.id.label("appointment_id"),
                patients.full_name,
                patients.age,
                patients.gender,
                patients.contact,
                patients.location,
                appointments.appointment_date,
                appointments.case_type,
                appointments.appointment_status,
                appointments.complaints,
                appointments.diagnosis,
                appointments.prescribed_medicines,
                appointments.fees,
                appointments.payment_status,
                appointments.payment_mode,
            )
            .join(patients, appointments.patient_id == patients.id)
            .order_by(
                case(
                    (
                        appointments.appointment_status
                        == appt_status.done_consultation,
                        1,
                    ),
                    (appointments.appointment_status == appt_status.ongoing, 2),
                    (appointments.appointment_status == appt_status.called, 3),
                    (appointments.appointment_status == appt_status.waiting, 4),
                    (appointments.appointment_status == appt_status.future, 5),
                    else_=6,
                ),
                appointments.appointment_date.asc(),
            )
        )
        .mappings()
        .all()
    )
    return [
        {
            **dict(r),
            "gender": (
                r["gender"].value
                if hasattr(r["gender"], "value")
                else str(r["gender"])
            ),
            "appointment_date": (
                r["appointment_date"].isoformat()
                if r["appointment_date"]
                else None
            ),
        }
        for r in rows
    ]


def queryDBforQueue(db: Session = Depends(getDb)):
    """Fetch active today queue (waiting, called, ongoing) for doctor console."""
    try:
        updated = auto_transition_future_to_waiting(db)
        if updated > 0:
            db.commit()
    except Exception as e:
        print("Scheduler auto-transition notice:", e)

    rows = (
        db.execute(
            select(
                patients.id,
                appointments.id.label("appointment_id"),
                patients.full_name,
                appointments.complaints,
                appointments.case_type,
                appointments.appointment_status,
                patients.age,
                patients.gender,
                patients.contact,
                patients.location,
                appointments.appointment_date,
                appointments.diagnosis,
                appointments.prescribed_medicines,
                appointments.additional_notes,
            )
            .join(patients, appointments.patient_id == patients.id)
            .filter(
                (appointments.appointment_status == appt_status.waiting)
                | (appointments.appointment_status == appt_status.called)
                | (appointments.appointment_status == appt_status.ongoing)
            )
            .order_by(
                case(
                    (appointments.appointment_status == appt_status.ongoing, 1),
                    (appointments.appointment_status == appt_status.called, 2),
                    (appointments.appointment_status == appt_status.waiting, 3),
                    else_=4,
                ),
                appointments.appointment_date.asc(),
            )
        )
        .mappings()
        .all()
    )
    return [
        {
            **dict(r),
            "appointment_date": (
                r["appointment_date"].isoformat()
                if r["appointment_date"]
                else None
            ),
        }
        for r in rows
    ]
