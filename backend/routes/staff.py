import asyncio
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from broadcast_helper import broadcast_queue_and_appts
from database import getDb, queryDBforAppts, verifyToken
from models.appointments import appointments
from models.enums import appt_status, case_type, role
from models.enums import gender as gender_enum
from models.logs import logs
from models.patients import patients
from routes.auth import require_role
from schema.appointments import appointmentsQueue
from services.case_logic import compute_case_type_and_fee, months_between
from services.log_writer import write_consultation_log
from services.safety import validate_phone_number, validate_status_transition
from websocket_manager import manager

router = APIRouter()

ALLOWED_PAYMENT_MODES = {"cash", "upi", "card", "waived"}
ALLOWED_PAYMENT_STATUSES = {"pending", "paid", "waived"}


class PatientRegistrationPayload(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    age: int = Field(..., ge=0, le=130)
    gender: str = Field(..., description="male, female, other")
    contact: str | None = ""
    location: str | None = ""
    case_category: str = "auto"  # "auto", "old", "new", "exclusive"
    is_exclusive: bool = False
    appointment_date: datetime | None = None
    is_future: bool = False
    complaints: str | None = ""
    fee_override: Decimal | None = Field(default=None, ge=0, le=100000)
    payment_mode: str | None = None
    payment_status: str | None = None
    allow_duplicate: bool = False

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Patient full name must be at least 2 characters.")
        return cleaned


class StatusUpdatePayload(BaseModel):
    status: str
    diagnosis: str | None = None
    tests_or_procedures: str | None = None
    override_no_prescription: bool = False


class FinanceUpdatePayload(BaseModel):
    fees: Decimal | None = Field(default=None, ge=0, le=100000)
    payment_mode: str | None = None
    payment_status: str | None = None


class CheckoutPayload(BaseModel):
    payment_mode: str = "cash"  # cash, upi, card, waived
    fees: Decimal | None = Field(default=None, ge=0, le=100000)
    mark_done: bool = True
    diagnosis: str | None = None
    tests_or_procedures: str | None = None
    override_no_prescription: bool = False


@router.get("/api/staff/patients")
def getStaffAppointmentsRest(
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    appts = queryDBforAppts(db)
    return {
        "appts": jsonable_encoder([appointmentsQueue(**row_dict) for row_dict in appts])
    }


@router.get("/api/staff/patients/detect-case")
def detectPatientCase(
    contact: str = Query("", description="Phone number"),
    full_name: str = Query("", description="Patient full name"),
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    existing = None
    ok_phone, clean_contact = validate_phone_number(contact)
    if clean_contact:
        existing = (
            db.query(patients)
            .filter(patients.contact == clean_contact)
            .first()
        )
    elif contact and contact.strip():
        existing = (
            db.query(patients)
            .filter(patients.contact == contact.strip())
            .first()
        )
    if not existing and full_name and full_name.strip():
        existing = (
            db.query(patients)
            .filter(func.lower(patients.full_name) == full_name.strip().lower())
            .first()
        )

    today = date.today()
    if existing:
        c_type, fee, _ = compute_case_type_and_fee(
            first_registration=existing.first_registration,
            is_exclusive=False,
            as_of_date=today,
        )
        m_diff = months_between(existing.first_registration or today, today)
        if c_type == case_type.old:
            reason = f"Existing patient (Registered on {existing.first_registration}, ~{m_diff} mo ago ≤ 3 mo) -> Old Case (₹600)"
        else:
            reason = f"Existing patient (Registered on {existing.first_registration}, ~{m_diff} mo ago > 3 mo renewal) -> New Case (₹1200)"

        active_today = (
            db.query(appointments)
            .filter(
                appointments.patient_id == existing.id,
                appointments.appointment_status.in_(
                    [
                        appt_status.waiting,
                        appt_status.called,
                        appt_status.ongoing,
                        appt_status.done_consultation,
                    ]
                ),
            )
            .first()
        )

        return {
            "found": True,
            "patient_id": existing.id,
            "full_name": existing.full_name,
            "contact": existing.contact,
            "age": existing.age,
            "gender": (
                existing.gender.value
                if hasattr(existing.gender, "value")
                else str(existing.gender)
            ),
            "location": existing.location,
            "first_registration": (
                str(existing.first_registration)
                if existing.first_registration
                else None
            ),
            "detected_case": c_type.value,
            "fee": float(fee),
            "reason": reason,
            "has_active_appointment": active_today is not None,
            "active_status": (
                active_today.appointment_status.value
                if active_today and hasattr(active_today.appointment_status, "value")
                else None
            ),
        }

    return {
        "found": False,
        "detected_case": "new",
        "fee": 1200.0,
        "reason": "New patient (no prior records found) -> New Case (₹1200)",
        "has_active_appointment": False,
        "active_status": None,
    }


@router.post("/api/staff/patients")
async def registerPatient(
    payload: PatientRegistrationPayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    try:
        gen = gender_enum(payload.gender.lower())
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid gender. Allowed: male, female, other",
        )

    phone_ok, clean_contact = validate_phone_number(payload.contact)
    if not phone_ok:
        raise HTTPException(status_code=400, detail=clean_contact)

    existing_patient = None
    if clean_contact:
        existing_patient = (
            db.query(patients)
            .filter(patients.contact == clean_contact)
            .first()
        )
    elif payload.full_name:
        existing_patient = (
            db.query(patients)
            .filter(
                func.lower(patients.full_name) == payload.full_name.lower(),
                patients.age == payload.age,
            )
            .first()
        )

    # Duplicate active appointment safety check
    if existing_patient and not payload.allow_duplicate and not payload.is_future:
        active_today = (
            db.query(appointments)
            .filter(
                appointments.patient_id == existing_patient.id,
                appointments.appointment_status.in_(
                    [
                        appt_status.waiting,
                        appt_status.called,
                        appt_status.ongoing,
                        appt_status.done_consultation,
                    ]
                ),
            )
            .first()
        )
        if active_today:
            st_val = (
                active_today.appointment_status.value
                if hasattr(active_today.appointment_status, "value")
                else str(active_today.appointment_status)
            )
            raise HTTPException(
                status_code=409,
                detail=f"Patient '{existing_patient.full_name}' already has an active appointment (#{active_today.id}, status: {st_val}). Confirm duplicate registration if a second visit is intended.",
            )

    today_date = date.today()
    appt_time = payload.appointment_date or datetime.now(UTC)
    if payload.is_future:
        if not payload.appointment_date:
            raise HTTPException(
                status_code=400,
                detail="Scheduled date & time is required for a future appointment.",
            )
        target_d = payload.appointment_date.date()
        if target_d < today_date:
            raise HTTPException(
                status_code=400,
                detail="Future appointment date cannot be in the past.",
            )
    appt_d = appt_time.date() if isinstance(appt_time, datetime) else today_date

    cat = (payload.case_category or "auto").strip().lower()
    if cat not in {"auto", "old", "new", "exclusive"}:
        raise HTTPException(status_code=400, detail="Invalid case category.")
    is_excl = (cat == "exclusive") or payload.is_exclusive

    if is_excl:
        computed_case = case_type.exclusive
        computed_fee = (
            Decimal(str(payload.fee_override))
            if payload.fee_override is not None
            else Decimal("0.00")
        )
        updated_reg = (
            getattr(existing_patient, "first_registration", None) or appt_d
            if existing_patient
            else appt_d
        )
        final_payment_status = "waived"
        final_payment_mode = "waived"
    elif cat == "old":
        computed_case = case_type.old
        computed_fee = (
            Decimal(str(payload.fee_override))
            if payload.fee_override is not None
            else Decimal("600.00")
        )
        updated_reg = (
            getattr(existing_patient, "first_registration", None) or appt_d
            if existing_patient
            else appt_d
        )
        final_payment_status = payload.payment_status or "pending"
        final_payment_mode = payload.payment_mode or "pending"
    elif cat == "new":
        computed_case = case_type.new
        computed_fee = (
            Decimal(str(payload.fee_override))
            if payload.fee_override is not None
            else Decimal("1200.00")
        )
        updated_reg = appt_d
        final_payment_status = payload.payment_status or "pending"
        final_payment_mode = payload.payment_mode or "pending"
    else:  # "auto"
        existing_reg = (
            getattr(existing_patient, "first_registration", None)
            if existing_patient
            else None
        )
        computed_case, computed_fee, updated_reg = compute_case_type_and_fee(
            first_registration=existing_reg,
            is_exclusive=False,
            fee_override=payload.fee_override,
            as_of_date=appt_d,
        )
        if computed_case == case_type.exclusive:
            final_payment_status = "waived"
            final_payment_mode = "waived"
        else:
            final_payment_status = payload.payment_status or "pending"
            final_payment_mode = payload.payment_mode or "pending"

    if existing_patient:
        patient_obj: Any = existing_patient
        patient_obj.first_registration = updated_reg
        if payload.location and payload.location.strip():
            patient_obj.location = payload.location.strip()
    else:
        patient_obj = patients(
            full_name=payload.full_name,
            age=payload.age,
            gender=gen,
            contact=clean_contact,
            location=payload.location.strip() if payload.location else "",
            first_registration=updated_reg,
        )
        db.add(patient_obj)
        db.flush()

    target_date = appt_time.date() if isinstance(appt_time, datetime) else today_date
    if payload.is_future and target_date > today_date:
        initial_status = appt_status.future
    else:
        initial_status = appt_status.waiting

    # Normalize naive UTC datetime for PostgreSQL TIMESTAMP column
    if isinstance(appt_time, datetime) and appt_time.tzinfo is not None:
        appt_time_naive = appt_time.astimezone(UTC).replace(tzinfo=None)
    else:
        appt_time_naive = appt_time

    new_appointment = appointments(
        patient_id=patient_obj.id,
        appointment_date=appt_time_naive,
        appointment_status=initial_status,
        case_type=computed_case,
        fees=computed_fee,
        payment_status=final_payment_status,
        payment_mode=final_payment_mode,
        complaints=(payload.complaints or "").strip(),
    )
    db.add(new_appointment)
    db.commit()

    await broadcast_queue_and_appts(db)

    return {
        "status": "success",
        "patient_id": patient_obj.id,
        "appointment_id": new_appointment.id,
        "full_name": patient_obj.full_name,
        "case_type": computed_case.value,
        "fees": float(computed_fee),
        "payment_status": final_payment_status,
        "payment_mode": final_payment_mode,
        "appointment_status": initial_status.value,
    }


@router.post("/api/staff/patients/{appointment_id}/checkout")
async def checkoutAppointment(
    appointment_id: int,
    payload: CheckoutPayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    appmt: Any = (
        db.query(appointments).filter(appointments.id == appointment_id).first()
    )
    if not appmt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    pm = payload.payment_mode.strip().lower()
    if pm not in ALLOWED_PAYMENT_MODES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid payment mode '{pm}'. Allowed: cash, upi, card, waived.",
        )

    allowed_statuses = [appt_status.done_consultation, appt_status.done]
    if payload.override_no_prescription:
        allowed_statuses.extend([appt_status.waiting, appt_status.called, appt_status.ongoing])

    if appmt.appointment_status not in allowed_statuses:
        curr_status = (
            appmt.appointment_status.value
            if hasattr(appmt.appointment_status, "value")
            else str(appmt.appointment_status)
        )
        raise HTTPException(
            status_code=400,
            detail=f"Fee collection requires completed consultation (current status: {curr_status}). Confirm override if patient is checking out without a doctor prescription.",
        )

    was_already_done = appmt.appointment_status == appt_status.done
    if was_already_done and appmt.payment_status in {"paid", "waived"}:
        raise HTTPException(
            status_code=400,
            detail="This appointment has already been checked out and paid.",
        )

    appmt.appointment_date = datetime.now()

    if pm == "waived" or appmt.case_type == case_type.exclusive:
        appmt.payment_mode = "waived"
        appmt.payment_status = "waived"
        if payload.fees is not None:
            appmt.fees = payload.fees
        elif appmt.case_type == case_type.exclusive:
            appmt.fees = Decimal("0.00")
    else:
        appmt.payment_mode = pm
        appmt.payment_status = "paid"
        if payload.fees is not None:
            appmt.fees = payload.fees

    if payload.mark_done and not was_already_done:
        write_consultation_log(
            db=db,
            appointment_id=int(appmt.id),
            diagnosis=payload.diagnosis,
            tests_or_procedures=payload.tests_or_procedures,
        )

    db.commit()
    await broadcast_queue_and_appts(db)

    patient: Any = db.query(patients).filter(patients.id == appmt.patient_id).first()
    patient_name = patient.full_name if patient else f"Patient #{appmt.patient_id}"

    return {
        "status": "success",
        "appointment_id": appmt.id,
        "patient_name": patient_name,
        "invoice_no": f"INV-{appmt.id:04d}",
        "fees": float(appmt.fees),
        "payment_mode": appmt.payment_mode,
        "payment_status": appmt.payment_status,
        "appointment_status": (
            appmt.appointment_status.value
            if hasattr(appmt.appointment_status, "value")
            else str(appmt.appointment_status)
        ),
    }


@router.get("/api/staff/finance/summary")
def getFinanceSummary(
    timeframe: str = Query("all", description="all, today, week, month"),
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    today = date.today()
    month_start = today - timedelta(days=30)
    week_start = today - timedelta(days=7)

    rows = (
        db.execute(
            select(
                appointments.id.label("appointment_id"),
                appointments.patient_id,
                patients.full_name,
                appointments.appointment_date,
                appointments.case_type,
                appointments.fees,
                appointments.payment_status,
                appointments.payment_mode,
                appointments.appointment_status,
            )
            .join(patients, appointments.patient_id == patients.id)
            .order_by(appointments.appointment_date.desc())
        )
        .mappings()
        .all()
    )

    filtered_rows = []
    total_rev = Decimal("0.00")
    pending_rev = Decimal("0.00")
    today_rev = Decimal("0.00")
    month_rev = Decimal("0.00")

    new_count, new_sum = 0, Decimal("0.00")
    old_count, old_sum = 0, Decimal("0.00")
    excl_count, excl_sum = 0, Decimal("0.00")

    mode_breakdown = {
        "cash": {"count": 0, "amount": 0.0},
        "upi": {"count": 0, "amount": 0.0},
        "card": {"count": 0, "amount": 0.0},
        "waived": {"count": 0, "amount": 0.0},
        "pending": {"count": 0, "amount": 0.0},
    }

    for r in rows:
        appt_dt = r["appointment_date"]
        if isinstance(appt_dt, datetime):
            appt_d = appt_dt.astimezone().date() if appt_dt.tzinfo is not None else appt_dt.date()
        elif isinstance(appt_dt, date):
            appt_d = appt_dt
        else:
            appt_d = today

        is_today = (appt_d == today) or (
            isinstance(appt_dt, datetime)
            and (
                appt_dt.date() == today
                or (appt_dt.tzinfo and appt_dt.astimezone().date() == today)
            )
        )
        fee_val = Decimal(str(r["fees"] or 0))
        p_status = (r["payment_status"] or "pending").lower()
        is_paid = p_status == "paid"

        if is_paid:
            if is_today:
                today_rev += fee_val
            if appt_d >= month_start:
                month_rev += fee_val

        matches = (
            (timeframe == "today" and is_today)
            or (timeframe == "week" and appt_d >= week_start)
            or (timeframe == "month" and appt_d >= month_start)
            or (timeframe == "all")
        )

        if matches:
            c_type = (
                r["case_type"].value
                if hasattr(r["case_type"], "value")
                else str(r["case_type"]).lower()
            )

            if is_paid:
                total_rev += fee_val
                if c_type == "new":
                    new_count += 1
                    new_sum += fee_val
                elif c_type == "old":
                    old_count += 1
                    old_sum += fee_val
                elif c_type == "exclusive":
                    excl_count += 1
                    excl_sum += fee_val

                pm = (r["payment_mode"] or "cash").lower()
                if pm not in mode_breakdown:
                    mode_breakdown[pm] = {"count": 0, "amount": 0.0}
                mode_breakdown[pm]["count"] += 1
                mode_breakdown[pm]["amount"] += float(fee_val)
            elif p_status == "waived":
                if c_type == "exclusive":
                    excl_count += 1
                elif c_type == "new":
                    new_count += 1
                elif c_type == "old":
                    old_count += 1
                mode_breakdown["waived"]["count"] += 1
            else:
                pending_rev += fee_val
                if c_type == "new":
                    new_count += 1
                elif c_type == "old":
                    old_count += 1
                elif c_type == "exclusive":
                    excl_count += 1
                mode_breakdown["pending"]["count"] += 1
                mode_breakdown["pending"]["amount"] += float(fee_val)

            filtered_rows.append(
                {
                    "appointment_id": r["appointment_id"],
                    "invoice_no": f"INV-{r['appointment_id']:04d}",
                    "patient_id": r["patient_id"],
                    "patient_name": r["full_name"],
                    "date": r["appointment_date"].isoformat(),
                    "case_type": c_type,
                    "fees": float(fee_val),
                    "payment_status": p_status,
                    "payment_mode": r["payment_mode"] or "pending",
                    "appointment_status": (
                        r["appointment_status"].value
                        if hasattr(r["appointment_status"], "value")
                        else str(r["appointment_status"])
                    ),
                }
            )

    return {
        "summary": {
            "total_revenue": float(total_rev),
            "pending_revenue": float(pending_rev),
            "today_revenue": float(today_rev),
            "month_revenue": float(month_rev),
            "total_transactions": len(filtered_rows),
            "new_cases": {"count": new_count, "revenue": float(new_sum)},
            "old_cases": {"count": old_count, "revenue": float(old_sum)},
            "exclusive_cases": {"count": excl_count, "revenue": float(excl_sum)},
            "payment_modes": mode_breakdown,
        },
        "transactions": filtered_rows,
    }


@router.patch("/api/staff/finance/{appointment_id}")
async def updateAppointmentFinance(
    appointment_id: int,
    payload: FinanceUpdatePayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    appmt: Any = (
        db.query(appointments).filter(appointments.id == appointment_id).first()
    )
    if not appmt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    if payload.fees is not None:
        appmt.fees = payload.fees
    if payload.payment_mode is not None:
        pm = payload.payment_mode.strip().lower()
        if pm not in ALLOWED_PAYMENT_MODES | {"pending"}:
            raise HTTPException(status_code=400, detail="Invalid payment mode")
        appmt.payment_mode = pm
    if payload.payment_status is not None:
        ps = payload.payment_status.strip().lower()
        if ps not in ALLOWED_PAYMENT_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid payment status")
        appmt.payment_status = ps

    db.commit()
    await broadcast_queue_and_appts(db)

    return {
        "status": "success",
        "appointment_id": appmt.id,
        "fees": float(appmt.fees),
        "payment_mode": appmt.payment_mode,
        "payment_status": appmt.payment_status,
    }


@router.get("/api/staff/logs")
def getConsultationLogs(
    limit: int = Query(50, ge=1, le=200),
    q: str = Query("", description="Optional patient or diagnosis search"),
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    query = db.query(logs)
    if q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            (logs.patient_name.ilike(term)) | (logs.diagnosis.ilike(term))
        )
    entries = query.order_by(logs.log_date.desc()).limit(limit).all()
    return {
        "logs": [
            {
                "id": entry.id,
                "log_date": entry.log_date.isoformat(),
                "patient_id": entry.patient_id,
                "patient_name": entry.patient_name,
                "diagnosis": entry.diagnosis,
                "prescribed_medicines": entry.prescribed_medicines,
                "tests_or_procedures": entry.tests_or_procedures,
                "fees": float(entry.fees or 0.0),
                "payment_mode": entry.payment_mode or "cash",
            }
            for entry in entries
        ]
    }


@router.patch("/api/staff/patients/{appointment_id}/status")
async def updateAppointmentStatus(
    appointment_id: int,
    payload: StatusUpdatePayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["staff"])),
):
    appmt: Any = (
        db.query(appointments).filter(appointments.id == appointment_id).first()
    )
    if not appmt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    try:
        new_status = appt_status(payload.status)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid appointment status")

    ok, err_msg = validate_status_transition(
        current_status=appmt.appointment_status,
        target_status=new_status,
        allow_override=payload.override_no_prescription,
    )
    if not ok:
        raise HTTPException(status_code=400, detail=err_msg)

    if new_status == appt_status.done:
        write_consultation_log(
            db=db,
            appointment_id=int(appmt.id),
            diagnosis=payload.diagnosis,
            tests_or_procedures=payload.tests_or_procedures,
        )
    else:
        appmt.appointment_status = new_status

    db.commit()
    await broadcast_queue_and_appts(db)

    return {
        "status": "success",
        "appointment_id": appmt.id,
        "new_status": new_status.value,
    }


@router.websocket("/api/staff/patients")
async def getAppointmentsList(websocket: WebSocket, db: Session = Depends(getDb)):
    await websocket.accept()
    await manager.connect(websocket=websocket, rl=role.staff)
    try:
        firstMessage = await asyncio.wait_for(websocket.receive_json(), timeout=5.0)
        token = firstMessage.get("token")
        if not token:
            await websocket.close(code=1008, reason="Missing Token, Please Login first")
            manager.disconnect(websocket=websocket, rl=role.staff)
            return

        payload = verifyToken(token)
        if payload == "Token expired":
            await websocket.close(code=1008, reason="Token Expired, Please Login again")
            manager.disconnect(websocket=websocket, rl=role.staff)
            return
        if payload == "Invalid Token" or not isinstance(payload, dict):
            await websocket.close(code=1008, reason="Invalid Token")
            manager.disconnect(websocket=websocket, rl=role.staff)
            return

        user_role = payload.get("role")
        if user_role != "staff":
            await websocket.close(code=1008, reason="Unauthorized: Staff role required")
            manager.disconnect(websocket=websocket, rl=role.staff)
            return

        while True:
            data = await websocket.receive_json()
            query = data.get("query")

            if query == "getAppts":
                await broadcast_queue_and_appts(db)

            elif query == "changeStatus":
                newStatus = data.get("status")
                target_patient = data.get("patient")
                target_appt_id = data.get("appointment_id")
                allow_override = bool(data.get("override_no_prescription", False))

                appmt_query = db.query(appointments)
                if target_appt_id:
                    appmnt: Any = appmt_query.filter(
                        appointments.id == target_appt_id
                    ).first()
                else:
                    appmnt = (
                        appmt_query.filter(appointments.patient_id == target_patient)
                        .order_by(appointments.id.desc())
                        .first()
                    )

                if appmnt:
                    try:
                        enum_status = appt_status(newStatus)
                        ok, err_msg = validate_status_transition(
                            current_status=appmnt.appointment_status,
                            target_status=enum_status,
                            allow_override=allow_override,
                        )
                        if not ok:
                            await websocket.send_json(
                                {"query": "error", "detail": err_msg}
                            )
                            continue

                        if enum_status == appt_status.done:
                            appmnt.appointment_date = datetime.now()
                            chosen_pm = data.get("payment_mode")
                            if chosen_pm:
                                appmnt.payment_mode = chosen_pm.lower()
                                if (
                                    chosen_pm.lower() == "waived"
                                    or appmnt.case_type == case_type.exclusive
                                ):
                                    appmnt.payment_status = "waived"
                                else:
                                    appmnt.payment_status = "paid"
                            elif appmnt.case_type == case_type.exclusive:
                                appmnt.payment_mode = "waived"
                                appmnt.payment_status = "waived"
                            write_consultation_log(db=db, appointment_id=int(appmnt.id))
                        else:
                            appmnt.appointment_status = enum_status

                        db.commit()
                        await broadcast_queue_and_appts(db)
                    except ValueError:
                        await websocket.send_json(
                            {"query": "error", "detail": f"Invalid status: {newStatus}"}
                        )

    except TimeoutError:
        await websocket.close(code=1008, reason="Authentication Timeout")
        manager.disconnect(websocket=websocket, rl=role.staff)
    except WebSocketDisconnect:
        manager.disconnect(websocket=websocket, rl=role.staff)
