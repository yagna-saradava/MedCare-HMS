from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from config import Base, SessionLocal, engine
from database import getDb
from models.drug_library import DrugCatalog
from routes import auth, doctor, staff
from services.drug_service import ensure_drug_library_seeded


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        added = ensure_drug_library_seeded(db)
        if added:
            print(f"Seeded {added} drugs into drug_catalog.")
    finally:
        db.close()
    yield


app = FastAPI(
    title="MedCare HMS API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, tags=["Authentication"])
app.include_router(doctor.router, tags=["Doctor"])
app.include_router(staff.router, tags=["Staff"])


@app.get("/api/health")
def health_check(db: Session = Depends(getDb)):
    drug_count = db.query(DrugCatalog).count()
    return {"status": "ok", "service": "medcare-hms", "drug_library_count": drug_count}


BASE_DIR = Path(__file__).resolve().parent.parent
REACT_DIST = BASE_DIR / "frontend" / "dist"

if REACT_DIST.exists():
    assets_dir = REACT_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            return JSONResponse({"detail": "Not found"}, status_code=404)
        candidate = REACT_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(REACT_DIST / "index.html")
else:

    @app.get("/")
    def dev_root():
        return {
            "service": "MedCare HMS FastAPI Backend",
            "status": "running",
            "frontend_hint": "Run React Vite dev server in frontend/ or build frontend/dist",
        }
