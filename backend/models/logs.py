from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)

from config import Base


class logs(Base):
    __tablename__ = "logs"

    id = Column(Integer, primary_key=True)
    log_date = Column(DateTime, default=lambda: datetime.now(UTC), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=True)
    patient_name = Column(String(100), nullable=False)
    diagnosis = Column(Text, nullable=True)
    prescribed_medicines = Column(JSON, nullable=True)
    tests_or_procedures = Column(Text, nullable=True)
    fees = Column(Numeric(8, 2), default=0.0, nullable=True)
    payment_mode = Column(String(20), default="cash", nullable=True)
