import os
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

# Point tests at an isolated temporary SQLite DB before importing backend modules
TEST_DB = Path(__file__).resolve().parent / "test_hms.sqlite"
if TEST_DB.exists():
    TEST_DB.unlink()
os.environ["DB_URL"] = f"sqlite:///{TEST_DB}"
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-only-32plus-bytes"

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import bcrypt  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from config import Base, SessionLocal, engine  # noqa: E402
from main import app  # noqa: E402
from models.enums import gender, role  # noqa: E402
from models.user_details import user_details  # noqa: E402
from models.user_roles import user_roles  # noqa: E402
from services.drug_service import (  # noqa: E402
    ensure_drug_library_seeded,
    invalidate_drug_query_cache,
)
from services.safety import evaluate_prescription_safety  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        for uname, pwd, rl, qual in [
            ("doctor", "doctor123", role.doctor, "Dr. Vimal Saradava"),
            ("staff", "staff123", role.staff, "Reception Staff"),
        ]:
            if not db.query(user_roles).filter_by(username=uname).first():
                db.add(user_roles(username=uname, role=rl))
                db.flush()
                pw_hash = bcrypt.hashpw(pwd.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                db.add(
                    user_details(
                        username=uname,
                        password_hash=pw_hash,
                        dob=date(1985, 1, 1),
                        age=40,
                        salary=50000,
                        admission_date=date(2023, 1, 1),
                        gender=gender.male,
                        qualifications=qual,
                        active_hours="9AM-5PM",
                    )
                )
        db.commit()
        ensure_drug_library_seeded(db)
    finally:
        db.close()
    yield
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, username: str, password: str) -> str:
    res = client.post("/api/auth/login", data={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_rbac_blocks_unauthenticated_and_wrong_role(client: TestClient):
    assert client.get("/api/doctor/queue").status_code == 401
    assert client.get("/api/staff/patients").status_code == 401
    assert client.get("/api/doctor/drugs/search?q=para").status_code == 401

    staff_tok = _login(client, "staff", "staff123")
    doc_tok = _login(client, "doctor", "doctor123")

    # Staff cannot access doctor routes; doctor cannot access staff routes
    assert (
        client.get("/api/doctor/queue", headers={"Authorization": f"Bearer {staff_tok}"}).status_code
        == 403
    )
    assert (
        client.get("/api/staff/patients", headers={"Authorization": f"Bearer {doc_tok}"}).status_code
        == 403
    )


def test_drug_library_and_cache_aware_suggestions(client: TestClient):
    invalidate_drug_query_cache()
    doc_tok = _login(client, "doctor", "doctor123")
    headers = {"Authorization": f"Bearer {doc_tok}"}

    # Health reports full drug library
    health = client.get("/api/health").json()
    assert health["drug_library_count"] >= 500

    # Common search 'para' should include Paracetamol 500mg/650mg near top
    res = client.get("/api/doctor/drugs/search?q=para&remote=false", headers=headers)
    assert res.status_code == 200
    drugs = res.json()["drugs"]
    assert any("Paracetamol" in d for d in drugs[:5]), drugs

    # Selecting an uncommon drug (or specific drug) boosts it to the top of empty/matching cache suggestions
    sel_drug = "Rifaximin 550mg"
    for _ in range(3):
        sel = client.post(
            "/api/doctor/drugs/select",
            json={"drug_name": sel_drug},
            headers=headers,
        )
        assert sel.status_code == 200

    # Empty query (on input focus) should surface frequently & recently selected drug first!
    recent_res = client.get("/api/doctor/drugs/search?q=&remote=false", headers=headers)
    assert recent_res.status_code == 200
    suggestions = recent_res.json()["suggestions"]
    assert suggestions[0]["drug_name"] == sel_drug
    assert suggestions[0]["cache_badge"] in {"frequent", "recent"}


def test_prescription_safety_rejects_empty_dosages_and_invalid_states(client: TestClient):
    staff_tok = _login(client, "staff", "staff123")
    doc_tok = _login(client, "doctor", "doctor123")
    staff_h = {"Authorization": f"Bearer {staff_tok}"}
    doc_h = {"Authorization": f"Bearer {doc_tok}"}

    # Register a valid patient
    reg = client.post(
        "/api/staff/patients",
        json={
            "full_name": "Safety Test Patient",
            "age": 45,
            "gender": "male",
            "contact": "9876500111",
            "location": "Rajkot",
            "case_category": "auto",
            "complaints": "Acidity",
        },
        headers=staff_h,
    )
    assert reg.status_code == 200, reg.text
    appt_id = reg.json()["appointment_id"]
    pat_id = reg.json()["patient_id"]

    # Duplicate active registration should be blocked with 409 unless allow_duplicate=True
    dup = client.post(
        "/api/staff/patients",
        json={
            "full_name": "Safety Test Patient",
            "age": 45,
            "gender": "male",
            "contact": "9876500111",
            "complaints": "Duplicate attempt",
        },
        headers=staff_h,
    )
    assert dup.status_code == 409

    # Reject invalid phone number
    bad_phone = client.post(
        "/api/staff/patients",
        json={
            "full_name": "Bad Phone",
            "age": 30,
            "gender": "female",
            "contact": "123",
        },
        headers=staff_h,
    )
    assert bad_phone.status_code == 400

    # Reject past date on future booking
    yesterday = (datetime.now() - timedelta(days=1)).isoformat()
    past_future = client.post(
        "/api/staff/patients",
        json={
            "full_name": "Past Future",
            "age": 30,
            "gender": "female",
            "contact": "9876500222",
            "is_future": True,
            "appointment_date": yesterday,
        },
        headers=staff_h,
    )
    assert past_future.status_code == 400

    # Doctor cannot save prescription while patient is still 'waiting'
    premature_rx = client.post(
        "/api/doctor/prescription",
        json={
            "patient_id": pat_id,
            "appointment_id": appt_id,
            "diagnosis": "GERD",
            "prescriptions": [
                {
                    "drug_name": "Pantoprazole 40mg",
                    "form": "tablet",
                    "morning": {"take": 1, "when": "before", "dosage": "1 tablet"},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                }
            ],
        },
        headers=doc_h,
    )
    assert premature_rx.status_code == 400

    # Move waiting -> called -> ongoing
    assert (
        client.post(
            f"/api/doctor/appointments/{appt_id}/status",
            json={"status": "called"},
            headers=doc_h,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/doctor/appointments/{appt_id}/status",
            json={"status": "ongoing"},
            headers=doc_h,
        ).status_code
        == 200
    )

    # Empty dosage when take=1 MUST fail validation (422)
    empty_dose_rx = client.post(
        "/api/doctor/prescription",
        json={
            "patient_id": pat_id,
            "appointment_id": appt_id,
            "diagnosis": "GERD",
            "prescriptions": [
                {
                    "drug_name": "Pantoprazole 40mg",
                    "form": "tablet",
                    "morning": {"take": 1, "when": "before", "dosage": "   "},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                }
            ],
        },
        headers=doc_h,
    )
    assert empty_dose_rx.status_code == 422

    # All 3 slots set to 0 (Not Take) MUST fail validation (422)
    zero_slots_rx = client.post(
        "/api/doctor/prescription",
        json={
            "patient_id": pat_id,
            "appointment_id": appt_id,
            "diagnosis": "GERD",
            "prescriptions": [
                {
                    "drug_name": "Pantoprazole 40mg",
                    "form": "tablet",
                    "morning": {"take": 0, "when": None, "dosage": None},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                }
            ],
        },
        headers=doc_h,
    )
    assert zero_slots_rx.status_code == 422

    # Duplicate drug in same prescription MUST fail validation (422)
    dup_drug_rx = client.post(
        "/api/doctor/prescription",
        json={
            "patient_id": pat_id,
            "appointment_id": appt_id,
            "diagnosis": "GERD",
            "prescriptions": [
                {
                    "drug_name": "Pantoprazole 40mg",
                    "form": "tablet",
                    "morning": {"take": 1, "when": "before", "dosage": "1 tablet"},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                },
                {
                    "drug_name": "pantoprazole 40mg",
                    "form": "tablet",
                    "morning": {"take": 1, "when": "before", "dosage": "1 tablet"},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                },
            ],
        },
        headers=doc_h,
    )
    assert dup_drug_rx.status_code == 422

    # Valid prescription succeeds
    ok_rx = client.post(
        "/api/doctor/prescription",
        json={
            "patient_id": pat_id,
            "appointment_id": appt_id,
            "diagnosis": "GERD",
            "prescriptions": [
                {
                    "drug_name": "Pantoprazole 40mg",
                    "form": "tablet",
                    "duration_days": 14,
                    "morning": {"take": 1, "when": "before", "dosage": "1 tablet"},
                    "afternoon": {"take": 0, "when": None, "dosage": None},
                    "evening": {"take": 0, "when": None, "dosage": None},
                }
            ],
            "additional_comments": "Avoid spicy food",
        },
        headers=doc_h,
    )
    assert ok_rx.status_code == 200, ok_rx.text

    # Checkout succeeds once, and double-checkout is blocked (no duplicate logs)
    co1 = client.post(
        f"/api/staff/patients/{appt_id}/checkout",
        json={"payment_mode": "upi", "fees": 1200, "mark_done": True},
        headers=staff_h,
    )
    assert co1.status_code == 200
    co2 = client.post(
        f"/api/staff/patients/{appt_id}/checkout",
        json={"payment_mode": "upi", "fees": 1200, "mark_done": True},
        headers=staff_h,
    )
    assert co2.status_code == 400


def test_clinical_interaction_and_age_safety_rules():
    report = evaluate_prescription_safety(
        medications=[
            {"drug_name": "Domperidone 10mg"},
            {"drug_name": "Ondansetron 4mg"},
            {"drug_name": "Ibuprofen 400mg"},
            {"drug_name": "Diclofenac Sodium 50mg"},
        ],
        patient_age=70,
        dosage_category="adult",
    )
    codes = {w["code"] for w in report["warnings"]}
    assert "QT_PROLONGATION" in codes
    assert "DUPLICATE_NSAID" in codes
    assert "GERIATRIC_NSAID" in codes
    assert report["has_high_risk"] is True
