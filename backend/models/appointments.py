from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)

from config import Base
from models.enums import appt_status, case_type


class appointments(Base):
    __tablename__ = "appointments"

    id = Column(Integer, primary_key=True)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False)
    appointment_date = Column(DateTime, nullable=False)
    appointment_status = Column(
        Enum(appt_status), nullable=False, default=appt_status.waiting
    )
    case_type = Column(Enum(case_type), nullable=False)
    fees = Column(Numeric(8, 2), nullable=False)
    payment_status = Column(String(20), default="pending", nullable=False)
    payment_mode = Column(String(20), default="pending", nullable=False)
    complaints = Column(Text)
    diagnosis = Column(Text, nullable=True)
    prescribed_medicines = Column(JSON, nullable=True)
    additional_notes = Column(Text, nullable=True)
