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
from starlette.websockets import WebSocketDisconnect  # noqa: E402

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
                pw_hash = bcrypt.hashpw(
                    pwd.encode("utf-8"), bcrypt.gensalt()
                ).decode("utf-8")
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
    res = client.post(
        "/api/auth/login", data={"username": username, "password": password}
    )
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_rbac_and_spa_serving(client: TestClient):
    assert client.get("/api/doctor/queue").status_code == 401
    assert client.get("/api/staff/patients").status_code == 401
    assert client.get("/api/doctor/drugs/search?q=para").status_code == 401

    staff_tok = _login(client, "staff", "staff123")
    doc_tok = _login(client, "doctor", "doctor123")

    assert (
        client.get(
            "/api/doctor/queue", headers={"Authorization": f"Bearer {staff_tok}"}
        ).status_code
        == 403
    )
    assert (
        client.get(
            "/api/staff/patients", headers={"Authorization": f"Bearer {doc_tok}"}
        ).status_code
        == 403
    )

    me_res = client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {doc_tok}"}
    )
    assert me_res.status_code == 200
    assert me_res.json()["role"] == "doctor"

    # React dist is built in frontend/dist -> root and SPA routes serve index.html
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert '<div id="root"></div>' in root_res.text


def test_drug_library_and_cache_aware_suggestions(client: TestClient):
    invalidate_drug_query_cache()
    doc_tok = _login(client, "doctor", "doctor123")
    headers = {"Authorization": f"Bearer {doc_tok}"}

    health = client.get("/api/health").json()
    assert health["drug_library_count"] >= 500

    res = client.get("/api/doctor/drugs/search?q=para&remote=false", headers=headers)
    assert res.status_code == 200
    drugs = res.json()["drugs"]
    assert any("Paracetamol" in d for d in drugs[:5]), drugs

    sel_drug = "Rifaximin 550mg"
    for _ in range(3):
        sel = client.post(
            "/api/doctor/drugs/select",
            json={"drug_name": sel_drug},
            headers=headers,
        )
        assert sel.status_code == 200

    recent_res = client.get("/api/doctor/drugs/search?q=&remote=false", headers=headers)
    assert recent_res.status_code == 200
    suggestions = recent_res.json()["suggestions"]
    assert suggestions[0]["drug_name"] == sel_drug
    assert suggestions[0]["cache_badge"] in {"frequent", "recent"}

    preset_res = client.get(
        f"/api/doctor/drugs/presets?drug_name={sel_drug}", headers=headers
    )
    assert preset_res.status_code == 200
    assert "adult" in preset_res.json()["presets"]


def test_prescription_safety_and_workflow_guards(client: TestClient):
    staff_tok = _login(client, "staff", "staff123")
    doc_tok = _login(client, "doctor", "doctor123")
    staff_h = {"Authorization": f"Bearer {staff_tok}"}
    doc_h = {"Authorization": f"Bearer {doc_tok}"}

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

    # Duplicate active registration blocked with 409 unless allow_duplicate=True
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

    # Invalid phone rejected
    assert (
        client.post(
            "/api/staff/patients",
            json={
                "full_name": "Bad Phone",
                "age": 30,
                "gender": "female",
                "contact": "123",
            },
            headers=staff_h,
        ).status_code
        == 400
    )

    # Past date on future booking rejected
    yesterday = (datetime.now() - timedelta(days=1)).isoformat()
    assert (
        client.post(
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
        ).status_code
        == 400
    )

    # Early checkout without override rejected
    assert (
        client.post(
            f"/api/staff/patients/{appt_id}/checkout",
            json={"payment_mode": "cash", "fees": 1200, "mark_done": True},
            headers=staff_h,
        ).status_code
        == 400
    )

    # Cannot prescribe while waiting
    assert (
        client.post(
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
        ).status_code
        == 400
    )

    # waiting -> called -> ongoing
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

    # Empty dosage when take=1 -> 422
    assert (
        client.post(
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
        ).status_code
        == 422
    )

    # Zero-dose / negative dose -> 422
    assert (
        client.post(
            "/api/doctor/prescription",
            json={
                "patient_id": pat_id,
                "appointment_id": appt_id,
                "diagnosis": "GERD",
                "prescriptions": [
                    {
                        "drug_name": "Pantoprazole 40mg",
                        "form": "tablet",
                        "morning": {"take": 1, "when": "before", "dosage": "0 tablet"},
                        "afternoon": {"take": 0, "when": None, "dosage": None},
                        "evening": {"take": 0, "when": None, "dosage": None},
                    }
                ],
            },
            headers=doc_h,
        ).status_code
        == 422
    )

    # All 3 slots set to 0 -> 422
    assert (
        client.post(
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
        ).status_code
        == 422
    )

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

    # Checkout succeeds once, double checkout blocked
    assert (
        client.post(
            f"/api/staff/patients/{appt_id}/checkout",
            json={"payment_mode": "upi", "fees": 1200, "mark_done": True},
            headers=staff_h,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/staff/patients/{appt_id}/checkout",
            json={"payment_mode": "upi", "fees": 1200, "mark_done": True},
            headers=staff_h,
        ).status_code
        == 400
    )

    # Cannot transition backwards from 'done'
    assert (
        client.patch(
            f"/api/staff/patients/{appt_id}/status",
            json={"status": "waiting"},
            headers=staff_h,
        ).status_code
        == 400
    )

    # Doctor patient history now includes completed consultation log
    hist = client.get(f"/api/doctor/patients/{pat_id}/history", headers=doc_h)
    assert hist.status_code == 200
    assert len(hist.json()["history"]) >= 1


def test_websocket_auth_and_live_sync(client: TestClient):
    doc_tok = _login(client, "doctor", "doctor123")
    staff_tok = _login(client, "staff", "staff123")

    # Wrong role on doctor websocket gets closed with 1008
    with client.websocket_connect("/api/doctor/queue") as ws_bad:
        ws_bad.send_json({"type": "authenticate", "token": staff_tok})
        # Server closes connection with 1008
        with pytest.raises(WebSocketDisconnect):
            ws_bad.receive_json()

    # Valid doctor websocket receives updatedQueue
    with client.websocket_connect("/api/doctor/queue") as ws_doc:
        ws_doc.send_json({"type": "authenticate", "token": doc_tok})
        ws_doc.send_json({"query": "getQueue"})
        msg = ws_doc.receive_json()
        assert msg["query"] == "updatedQueue"
        assert isinstance(msg["queue"], list)

    # Valid staff websocket receives updatedAppts
    with client.websocket_connect("/api/staff/patients") as ws_staff:
        ws_staff.send_json({"type": "authenticate", "token": staff_tok})
        ws_staff.send_json({"query": "getAppts"})
        msg = ws_staff.receive_json()
        assert msg["query"] == "updatedAppts"
        assert isinstance(msg["appts"], list)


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
