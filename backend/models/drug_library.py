from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Integer,
    String,
    UniqueConstraint,
)

from config import Base


class DrugCatalog(Base):
    """Normalized full drug catalog backed by curated formulary + OpenFDA label schema."""

    __tablename__ = "drug_catalog"

    id = Column(Integer, primary_key=True)
    drug_name = Column(String(255), nullable=False, unique=True, index=True)
    generic_name = Column(String(255), nullable=True, index=True)
    brand_names = Column(JSON, default=list, nullable=False)
    substance_name = Column(String(255), nullable=True)
    drug_class = Column(String(255), nullable=True)
    form = Column(String(40), nullable=False, default="tablet")
    route = Column(String(100), nullable=True, default="ORAL")
    strengths = Column(JSON, default=list, nullable=False)
    is_common = Column(Boolean, default=False, index=True, nullable=False)
    popularity_score = Column(Integer, default=0, index=True, nullable=False)
    source = Column(String(40), default="curated", nullable=False)
    openfda_data = Column(JSON, nullable=True)
    presets = Column(JSON, nullable=True)
    created_at = Column(
        DateTime, default=lambda: datetime.now(UTC), nullable=False
    )
    updated_at = Column(
        DateTime,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )


class DrugSearchStat(Base):
    """Tracks search & selection recency and frequency for cache-aware autocomplete."""

    __tablename__ = "drug_search_stats"
    __table_args__ = (
        UniqueConstraint("drug_name", "username", name="uq_drug_stat_user"),
    )

    id = Column(Integer, primary_key=True)
    drug_name = Column(String(255), nullable=False, index=True)
    username = Column(String(100), nullable=False, default="__global__", index=True)
    search_count = Column(Integer, default=0, nullable=False)
    select_count = Column(Integer, default=0, nullable=False)
    last_searched_at = Column(DateTime, nullable=True)
    last_selected_at = Column(DateTime, nullable=True)
