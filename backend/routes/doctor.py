import asyncio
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
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from broadcast_helper import broadcast_queue_and_appts
from database import getDb, queryDBforQueue, verifyToken
from models.appointments import appointments
from models.enums import appt_status, role
from models.logs import logs
from models.patients import patients
from routes.auth import require_role
from schema.drugs import DrugSelectRequest
from schema.prescriptions import PrescriptionPayload
from schema.queue import patientQueue
from services.drug_service import (
    get_drug_presets_with_metadata,
    record_drug_selection,
    search_drugs_cache_aware,
)
from services.safety import evaluate_prescription_safety, validate_status_transition
from websocket_manager import manager

router = APIRouter()


class DoctorStatusUpdate(BaseModel):
    status: str


class SafetyCheckPayload(BaseModel):
    patient_id: int | None = None
    dosage_category: str | None = "adult"
    prescriptions: list[dict[str, Any]] = Field(default_factory=list)


@router.get("/api/doctor/queue")
def getQueueRest(
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    queue = queryDBforQueue(db)
    return {
        "queue": jsonable_encoder([patientQueue(**row_dict) for row_dict in queue])
    }


@router.get("/api/doctor/drugs/search")
async def searchDrugs(
    q: str = Query("", description="Search term for medication"),
    limit: int = Query(20, ge=1, le=50),
    remote: bool = Query(True, description="Allow live OpenFDA/RxTerms lookup fallback"),
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    items = await search_drugs_cache_aware(
        db=db,
        q=q,
        username=current_user["username"],
        limit=limit,
        allow_remote=remote,
    )
    return {
        "query": q,
        "drugs": [item["drug_name"] for item in items],
        "suggestions": items,
    }


@router.post("/api/doctor/drugs/select")
def markDrugSelected(
    payload: DrugSelectRequest,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    record_drug_selection(
        db=db,
        drug_name=payload.drug_name,
        username=current_user["username"],
    )
    return {"status": "ok", "drug_name": payload.drug_name}


@router.get("/api/doctor/drugs/presets")
def getDrugPresets(
    drug_name: str = Query(..., description="Drug name to retrieve presets for"),
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    return get_drug_presets_with_metadata(db=db, drug_name=drug_name)


@router.post("/api/doctor/prescription/safety-check")
def checkPrescriptionSafety(
    payload: SafetyCheckPayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    pat_age: int | None = None
    if payload.patient_id:
        pat = db.query(patients).filter(patients.id == payload.patient_id).first()
        if pat:
            pat_age = int(pat.age)
    return evaluate_prescription_safety(
        medications=payload.prescriptions,
        patient_age=pat_age,
        dosage_category=payload.dosage_category,
    )


@router.get("/api/doctor/patients/{patient_id}/history")
def getPatientHistory(
    patient_id: int,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    entries = (
        db.query(logs)
        .filter(logs.patient_id == patient_id)
        .order_by(logs.log_date.desc())
        .limit(15)
        .all()
    )
    return {
        "history": [
            {
                "id": e.id,
                "log_date": e.log_date.isoformat(),
                "diagnosis": e.diagnosis,
                "prescribed_medicines": e.prescribed_medicines or [],
                "tests_or_procedures": e.tests_or_procedures,
            }
            for e in entries
        ]
    }


@router.post("/api/doctor/appointments/{appointment_id}/status")
async def doctorChangeStatus(
    appointment_id: int,
    payload: DoctorStatusUpdate,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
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
        allow_override=False,
    )
    if not ok:
        raise HTTPException(status_code=400, detail=err_msg)

    appmt.appointment_status = new_status
    db.commit()
    await broadcast_queue_and_appts(db)

    return {
        "status": "success",
        "appointment_id": appmt.id,
        "new_status": new_status.value,
    }


@router.post("/api/doctor/prescription")
async def savePrescription(
    payload: PrescriptionPayload,
    db: Session = Depends(getDb),
    current_user: dict = Depends(require_role(["doctor"])),
):
    query = db.query(appointments)
    if payload.appointment_id:
        appmt: Any = query.filter(appointments.id == payload.appointment_id).first()
    else:
        appmt = (
            query.filter(appointments.patient_id == payload.patient_id)
            .order_by(appointments.id.desc())
            .first()
        )

    if not appmt:
        raise HTTPException(
            status_code=404, detail="Active appointment not found for this patient."
        )

    if appmt.patient_id != payload.patient_id:
        raise HTTPException(
            status_code=400,
            detail="Appointment does not match selected patient.",
        )

    if appmt.appointment_status != appt_status.ongoing:
        curr = (
            appmt.appointment_status.value
            if hasattr(appmt.appointment_status, "value")
            else str(appmt.appointment_status)
        )
        raise HTTPException(
            status_code=400,
            detail=f"Prescription can only be saved while consultation is 'ongoing' (current status: '{curr}').",
        )

    serialized_meds = [m.model_dump() for m in payload.prescriptions]
    pat = db.query(patients).filter(patients.id == appmt.patient_id).first()
    safety_report = evaluate_prescription_safety(
        medications=serialized_meds,
        patient_age=int(pat.age) if pat else None,
    )

    appmt.diagnosis = payload.diagnosis
    appmt.prescribed_medicines = serialized_meds
    appmt.additional_notes = payload.additional_comments
    appmt.appointment_status = appt_status.done_consultation
    db.commit()

    # Update cache stats for every prescribed drug
    for med in payload.prescriptions:
        record_drug_selection(
            db=db,
            drug_name=med.drug_name,
            username=current_user["username"],
        )

    await broadcast_queue_and_appts(db)

    return {
        "status": "success",
        "message": "Prescription saved and appointment updated to done_consultation",
        "appointment_id": appmt.id,
        "safety_warnings": safety_report["warnings"],
    }


@router.websocket("/api/doctor/queue")
async def getDoctorQueue(websocket: WebSocket, db: Session = Depends(getDb)):
    await websocket.accept()
    await manager.connect(websocket=websocket, rl=role.doctor)
    try:
        firstMessage = await asyncio.wait_for(websocket.receive_json(), timeout=5.0)
        token = firstMessage.get("token")
        if not token:
            await websocket.close(code=1008, reason="Missing Token, Please Login first")
            manager.disconnect(websocket=websocket, rl=role.doctor)
            return

        payload = verifyToken(token)
        if payload == "Token expired":
            await websocket.close(code=1008, reason="Token Expired, Please Login again")
            manager.disconnect(websocket=websocket, rl=role.doctor)
            return
        if payload == "Invalid Token" or not isinstance(payload, dict):
            await websocket.close(code=1008, reason="Invalid Token")
            manager.disconnect(websocket=websocket, rl=role.doctor)
            return

        user_role = payload.get("role")
        if user_role != "doctor":
            await websocket.close(
                code=1008, reason="Unauthorized: Doctor role required"
            )
            manager.disconnect(websocket=websocket, rl=role.doctor)
            return

        while True:
            data = await websocket.receive_json()
            query = data.get("query")

            if query == "getQueue":
                await broadcast_queue_and_appts(db)

            elif query == "changeStatus":
                newStatus = data.get("status")
                target_patient = data.get("patient")
                target_appt_id = data.get("appointment_id")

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
                        enum_target = appt_status(newStatus)
                        ok, err_msg = validate_status_transition(
                            current_status=appmnt.appointment_status,
                            target_status=enum_target,
                            allow_override=False,
                        )
                        if not ok:
                            await websocket.send_json(
                                {"query": "error", "detail": err_msg}
                            )
                            continue
                        appmnt.appointment_status = enum_target
                        db.commit()
                        await broadcast_queue_and_appts(db)
                    except ValueError:
                        await websocket.send_json(
                            {"query": "error", "detail": f"Invalid status: {newStatus}"}
                        )

    except TimeoutError:
        await websocket.close(code=1008, reason="Authentication Timeout")
        manager.disconnect(websocket=websocket, rl=role.doctor)
    except WebSocketDisconnect:
        manager.disconnect(websocket=websocket, rl=role.doctor)
