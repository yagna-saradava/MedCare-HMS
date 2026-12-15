from sqlalchemy import text

from config import Base, SessionLocal, engine
from models import *  # noqa: F403
from services.drug_service import ensure_drug_library_seeded


def run_migrations():
    print("Creating any missing tables via Base.metadata.create_all...")
    Base.metadata.create_all(bind=engine)

    if not engine.url.drivername.startswith("sqlite"):
        print("Checking and applying non-destructive column additions...")
        with engine.connect() as conn:
            conn.execute(
                text(
                    "ALTER TABLE patients ADD COLUMN IF NOT EXISTS first_registration DATE DEFAULT CURRENT_DATE;"
                )
            )
            conn.execute(
                text("ALTER TABLE appointments ADD COLUMN IF NOT EXISTS diagnosis TEXT;")
            )
            conn.execute(
                text(
                    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS prescribed_medicines JSONB;"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS additional_notes TEXT;"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) DEFAULT 'pending';"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) DEFAULT 'pending';"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE logs ADD COLUMN IF NOT EXISTS fees NUMERIC(8,2) DEFAULT 0.00;"
                )
            )
            conn.execute(
                text(
                    "ALTER TABLE logs ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) DEFAULT 'cash';"
                )
            )
            conn.commit()

    db = SessionLocal()
    try:
        added = ensure_drug_library_seeded(db)
        print(f"Drug library verified ({added} newly inserted).")
    finally:
        db.close()

    print("Migration complete!")


if __name__ == "__main__":
    run_migrations()
