from sqlalchemy import Column, Enum, String

from config import Base
from models.enums import role


class user_roles(Base):
    __tablename__ = "user_roles"

    username = Column(String(100), primary_key=True)
    role = Column(Enum(role), nullable=False)
