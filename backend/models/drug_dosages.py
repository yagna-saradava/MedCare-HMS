from sqlalchemy import Boolean, Column, Integer, String

from config import Base


class drug_dosages(Base):
    __tablename__ = "drug_dosages"

    id = Column(Integer, primary_key=True)
    drug_name = Column(String(100), nullable=False, index=True)
    category = Column(String(20), nullable=False)
    form = Column(String(20), nullable=False, default="tablet")
    morning_take = Column(Boolean, default=True)
    morning_when = Column(String(20), default="after")
    morning_dosage = Column(String(50), default="1 tablet")
    afternoon_take = Column(Boolean, default=False)
    afternoon_when = Column(String(20), default="after")
    afternoon_dosage = Column(String(50), default="")
    evening_take = Column(Boolean, default=True)
    evening_when = Column(String(20), default="after")
    evening_dosage = Column(String(50), default="1 tablet")
