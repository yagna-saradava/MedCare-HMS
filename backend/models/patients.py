from datetime import date

from sqlalchemy import Column, Date, Enum, Integer, String

from config import Base
from models.enums import gender


class patients(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True)
    full_name = Column(String(100), nullable=False)
    age = Column(Integer, nullable=False)
    gender = Column(Enum(gender), nullable=False)
    contact = Column(String(15))
    location = Column(String(100))
    first_registration = Column(Date, default=date.today, nullable=True)
