from pydantic import BaseModel, Field


class DrugSearchItem(BaseModel):
    drug_name: str
    generic_name: str | None = None
    brand_names: list[str] = Field(default_factory=list)
    drug_class: str | None = None
    form: str = "tablet"
    route: str | None = "ORAL"
    strengths: list[str] = Field(default_factory=list)
    source: str = "curated"
    is_common: bool = False
    search_count: int = 0
    select_count: int = 0
    last_used_at: str | None = None
    cache_badge: str | None = None  # "frequent", "recent", "common", "openfda"
    cache_score: float = 0.0
    has_warnings: bool = False
    warnings_summary: str | None = None


class DrugSelectRequest(BaseModel):
    drug_name: str = Field(..., min_length=1, max_length=255)


class DrugPresetResponse(BaseModel):
    drug_name: str
    generic_name: str | None = None
    drug_class: str | None = None
    form: str = "tablet"
    route: str | None = "ORAL"
    presets: dict
    openfda_data: dict | None = None
