from sqlalchemy import Column, Date, Enum, ForeignKey, Integer, Numeric, String, Text

from config import Base
from models.enums import gender


class user_details(Base):
    __tablename__ = "user_details"

    username = Column(
        String(100),
        ForeignKey("user_roles.username", ondelete="CASCADE"),
        primary_key=True,
    )
    password_hash = Column(Text, nullable=False)
    dob = Column(Date, nullable=False)
    age = Column(Integer, nullable=False)
    salary = Column(Numeric(precision=10, scale=2))
    admission_date = Column(Date, nullable=False)
    gender = Column(Enum(gender))
    qualifications = Column(Text)
    active_hours = Column(String(50))
