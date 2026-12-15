from __future__ import annotations

import json
import math
import urllib.parse
from collections import OrderedDict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from models.drug_dosages import drug_dosages
from models.drug_library import DrugCatalog, DrugSearchStat

LIBRARY_JSON_PATH = Path(__file__).resolve().parent.parent / "data" / "drug_library.json"

# In-memory bounded LRU query cache: query_key -> (timestamp, list_of_results)
_QUERY_CACHE: OrderedDict[str, tuple[datetime, list[dict[str, Any]]]] = OrderedDict()
_QUERY_CACHE_MAX = 128
_QUERY_CACHE_TTL_SECONDS = 300


def invalidate_drug_query_cache() -> None:
    _QUERY_CACHE.clear()


def _normalize_dt(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def default_presets_for_form(form: str = "tablet") -> dict[str, Any]:
    f = (form or "tablet").lower()
    if f in {"syrup", "suspension", "solution", "liquid"}:
        unit_a, unit_t, unit_c = "10 mL", "7.5 mL", "5 mL"
    elif f == "drops":
        unit_a, unit_t, unit_c = "1 mL", "0.75 mL", "0.5 mL"
    elif f == "capsule":
        unit_a, unit_t, unit_c = "1 capsule", "1 capsule", ""
    elif f in {"sachet", "powder"}:
        unit_a, unit_t, unit_c = "1 sachet", "1 sachet", "1/2 sachet"
    elif f in {"inhaler", "puff", "rotacap"}:
        unit_a, unit_t, unit_c = "2 puffs", "1 puff", "1 puff"
    elif f in {"ointment", "cream", "gel"}:
        unit_a, unit_t, unit_c = "Apply thin layer", "Apply thin layer", "Apply thin layer"
    else:
        unit_a, unit_t, unit_c = "1 tablet", "1 tablet", ""

    def _mk(take_eve: bool, dose: str, frm: str) -> dict[str, str]:
        return {
            "form": frm,
            "morning_take": "take" if dose else "nottake",
            "morning_when": "after",
            "morning_dosage": dose,
            "afternoon_take": "nottake",
            "afternoon_when": "after",
            "afternoon_dosage": "",
            "evening_take": "take" if (take_eve and dose) else "nottake",
            "evening_when": "after",
            "evening_dosage": dose if take_eve else "",
        }

    return {
        "adult": _mk(True, unit_a, f),
        "teen": _mk(True, unit_t, f),
        "child": _mk(True, unit_c or "5 mL", "syrup" if not unit_c else f),
        "senior": _mk(False, unit_a, f),
    }


def ensure_drug_library_seeded(db: Session) -> int:
    """Non-destructively syncs bundled drug_library.json and legacy drug_dosages into drug_catalog."""
    existing_names = {
        row[0].strip().lower()
        for row in db.query(DrugCatalog.drug_name).all()
        if row[0]
    }
    inserted = 0

    if LIBRARY_JSON_PATH.exists():
        try:
            items = json.loads(LIBRARY_JSON_PATH.read_text(encoding="utf-8"))
            for item in items:
                dname = (item.get("drug_name") or "").strip()
                if not dname or dname.lower() in existing_names:
                    continue
                existing_names.add(dname.lower())
                db.add(
                    DrugCatalog(
                        drug_name=dname[:255],
                        generic_name=(item.get("generic_name") or "")[:255] or None,
                        brand_names=item.get("brand_names") or [],
                        substance_name=(item.get("substance_name") or "")[:255] or None,
                        drug_class=(item.get("drug_class") or "")[:255] or None,
                        form=(item.get("form") or "tablet")[:40],
                        route=(item.get("route") or "ORAL")[:100],
                        strengths=item.get("strengths") or [],
                        is_common=bool(item.get("is_common", False)),
                        popularity_score=int(item.get("popularity_score") or 0),
                        source=(item.get("source") or "curated")[:40],
                        openfda_data=item.get("openfda_data"),
                        presets=item.get("presets"),
                    )
                )
                inserted += 1
        except Exception as e:
            print("Warning loading bundled drug_library.json:", e)

    # Also ensure any custom presets in legacy drug_dosages table exist in drug_catalog
    legacy_rows = db.query(drug_dosages).all()
    grouped: dict[str, list[drug_dosages]] = {}
    for r in legacy_rows:
        grouped.setdefault(r.drug_name.strip(), []).append(r)

    for dname, rows in grouped.items():
        if dname.lower() in existing_names:
            continue
        presets: dict[str, Any] = {}
        primary_form = rows[0].form or "tablet"
        for p in rows:
            presets[p.category.lower()] = {
                "form": p.form,
                "morning_take": "take" if p.morning_take else "nottake",
                "morning_when": p.morning_when or "after",
                "morning_dosage": p.morning_dosage or "",
                "afternoon_take": "take" if p.afternoon_take else "nottake",
                "afternoon_when": p.afternoon_when or "after",
                "afternoon_dosage": p.afternoon_dosage or "",
                "evening_take": "take" if p.evening_take else "nottake",
                "evening_when": p.evening_when or "after",
                "evening_dosage": p.evening_dosage or "",
            }
        db.add(
            DrugCatalog(
                drug_name=dname[:255],
                generic_name=dname[:255],
                brand_names=[],
                drug_class="Clinic Formulary",
                form=primary_form[:40],
                route="ORAL",
                strengths=[],
                is_common=True,
                popularity_score=850,
                source="curated",
                presets=presets,
            )
        )
        existing_names.add(dname.lower())
        inserted += 1

    if inserted > 0:
        db.commit()
    return inserted


def _clean_snippet(arr: list[str] | None, max_len: int = 450) -> str | None:
    if not arr or not isinstance(arr, list):
        return None
    txt = " ".join(str(arr[0]).split())
    return (txt[: max_len - 3].rstrip() + "...") if len(txt) > max_len else txt


async def _fetch_and_cache_remote_drugs(db: Session, query: str) -> int:
    """Query OpenFDA (/drug/label.json using docs/fields.pdf schema) and NIH RxTerms,
    caching newly discovered entries into drug_catalog."""
    term = query.strip()
    if len(term) < 3:
        return 0

    added = 0
    existing_lower = {
        row[0].strip().lower()
        for row in db.query(DrugCatalog.drug_name).all()
        if row[0]
    }

    async with httpx.AsyncClient(timeout=4.5) as client:
        # 1. OpenFDA search across brand_name or generic_name (docs/fields.pdf)
        encoded = urllib.parse.quote(f'"{term}"')
        fda_url = (
            f"https://api.fda.gov/drug/label.json?"
            f"search=(openfda.brand_name:{encoded}+OR+openfda.generic_name:{encoded})&limit=5"
        )
        try:
            resp = await client.get(fda_url, headers={"User-Agent": "MedCareHMS/2.0"})
            if resp.status_code == 200:
                payload = resp.json()
                for doc in payload.get("results", []):
                    ofda = doc.get("openfda") or {}
                    gen_list = ofda.get("generic_name") or []
                    brand_list = ofda.get("brand_name") or []
                    if not gen_list and not brand_list:
                        continue
                    display = (
                        (brand_list[0].title() if brand_list else "")
                        or gen_list[0].title()
                    )
                    if gen_list and brand_list and brand_list[0].lower() != gen_list[0].lower():
                        display = f"{gen_list[0].title()} ({brand_list[0].title()})"
                    display = " ".join(display.split())[:255]
                    if not display or display.lower() in existing_lower:
                        continue

                    forms_txt = " ".join(doc.get("dosage_forms_and_strengths") or []).lower()
                    inferred_form = "tablet"
                    for candidate in ("capsule", "syrup", "suspension", "drops", "injection", "inhaler", "ointment", "cream", "sachet"):
                        if candidate in forms_txt:
                            inferred_form = "syrup" if candidate == "suspension" else ("ointment" if candidate == "cream" else candidate)
                            break

                    db.add(
                        DrugCatalog(
                            drug_name=display,
                            generic_name=(gen_list[0].title()[:255] if gen_list else display),
                            brand_names=[b.title() for b in brand_list[:6]],
                            substance_name=", ".join(ofda.get("substance_name") or [])[:255] or None,
                            drug_class=((ofda.get("pharm_class_epc") or ["FDA Listed Medication"])[0])[:255],
                            form=inferred_form,
                            route=(", ".join(ofda.get("route") or ["ORAL"]))[:100],
                            strengths=[],
                            is_common=False,
                            popularity_score=220,
                            source="openfda",
                            openfda_data={
                                "indications_and_usage": _clean_snippet(doc.get("indications_and_usage")),
                                "dosage_and_administration": _clean_snippet(doc.get("dosage_and_administration")),
                                "dosage_forms_and_strengths": _clean_snippet(doc.get("dosage_forms_and_strengths"), 300),
                                "warnings": _clean_snippet(doc.get("warnings") or doc.get("warnings_and_cautions")),
                                "boxed_warning": _clean_snippet(doc.get("boxed_warning"), 350),
                                "contraindications": _clean_snippet(doc.get("contraindications"), 350),
                                "drug_interactions": _clean_snippet(doc.get("drug_interactions"), 400),
                                "pediatric_use": _clean_snippet(doc.get("pediatric_use"), 300),
                                "geriatric_use": _clean_snippet(doc.get("geriatric_use"), 300),
                                "pregnancy": _clean_snippet(doc.get("pregnancy"), 300),
                                "rxcui": (ofda.get("rxcui") or [])[:5],
                                "spl_set_id": (ofda.get("spl_set_id") or [None])[0],
                            },
                            presets=default_presets_for_form(inferred_form),
                        )
                    )
                    existing_lower.add(display.lower())
                    added += 1
        except Exception:
            pass

        # 2. NIH NLM RxTerms fallback for crisp clinical name + strengths
        try:
            rx_url = (
                f"https://clinicaltables.nlm.nih.gov/api/rxterms/v3/search?"
                f"terms={urllib.parse.quote(term)}&ef=STRENGTHS_AND_FORMS&maxList=5"
            )
            rx_resp = await client.get(rx_url)
            if rx_resp.status_code == 200:
                rx_data = rx_resp.json()
                names = rx_data[1] if len(rx_data) > 1 and isinstance(rx_data[1], list) else []
                extra = rx_data[2] if len(rx_data) > 2 and isinstance(rx_data[2], dict) else {}
                strengths_lists = extra.get("STRENGTHS_AND_FORMS") or []
                for idx, rname in enumerate(names):
                    clean_name = " ".join(str(rname).split())[:255]
                    if not clean_name or clean_name.lower() in existing_lower:
                        continue
                    s_list = strengths_lists[idx] if idx < len(strengths_lists) else []
                    low_n = clean_name.lower()
                    inferred_form = "syrup" if ("liquid" in low_n or "solution" in low_n or "syrup" in low_n) else (
                        "injection" if "inject" in low_n else (
                            "inhaler" if "inhal" in low_n else (
                                "ointment" if ("topical" in low_n or "cream" in low_n) else "tablet"
                            )
                        )
                    )
                    db.add(
                        DrugCatalog(
                            drug_name=clean_name,
                            generic_name=clean_name.split("(")[0].strip()[:255],
                            brand_names=[],
                            drug_class="NIH RxTerms Formulary",
                            form=inferred_form,
                            route="ORAL" if "oral" in low_n else "CLINICAL",
                            strengths=[str(s).strip() for s in s_list[:8]],
                            is_common=False,
                            popularity_score=180,
                            source="rxterms",
                            presets=default_presets_for_form(inferred_form),
                        )
                    )
                    existing_lower.add(clean_name.lower())
                    added += 1
        except Exception:
            pass

    if added > 0:
        db.commit()
        invalidate_drug_query_cache()
    return added


def _compute_recency_frequency_score(
    stat_user: DrugSearchStat | None,
    stat_global: DrugSearchStat | None,
    now: datetime,
) -> tuple[float, int, int, str | None]:
    """Combine doctor-specific and global search/selection frequency + recency decay."""
    u_sel = stat_user.select_count if stat_user else 0
    u_src = stat_user.search_count if stat_user else 0
    g_sel = stat_global.select_count if stat_global else 0
    g_src = stat_global.search_count if stat_global else 0

    total_sel = u_sel + g_sel
    total_src = u_src + g_src

    weighted_freq = (u_sel * 4.0 + u_src * 1.2) + (g_sel * 2.0 + g_src * 0.5)
    freq_score = min(75.0, math.log1p(weighted_freq) * 18.0)

    latest_dt: datetime | None = None
    for st in (stat_user, stat_global):
        if not st:
            continue
        for candidate in (_normalize_dt(st.last_selected_at), _normalize_dt(st.last_searched_at)):
            if candidate and (latest_dt is None or candidate > latest_dt):
                latest_dt = candidate

    recency_score = 0.0
    if latest_dt is not None:
        hours_ago = max(0.0, (now - latest_dt).total_seconds() / 3600.0)
        recency_score = 55.0 * math.exp(-hours_ago / 48.0)

    return (
        freq_score + recency_score,
        total_src,
        total_sel,
        latest_dt.isoformat() if latest_dt else None,
    )


def _match_relevance(entry: DrugCatalog, query_lower: str) -> float:
    if not query_lower:
        return 10.0

    dname = entry.drug_name.lower()
    gname = (entry.generic_name or "").lower()
    brands = [str(b).lower() for b in (entry.brand_names or [])]
    dclass = (entry.drug_class or "").lower()

    if dname == query_lower or gname == query_lower or any(b == query_lower for b in brands):
        return 140.0
    if dname.startswith(query_lower) or gname.startswith(query_lower) or any(b.startswith(query_lower) for b in brands):
        return 105.0
    if f" {query_lower}" in dname or f" {query_lower}" in gname or any(f" {query_lower}" in b for b in brands):
        return 80.0
    if query_lower in dname or query_lower in gname or any(query_lower in b for b in brands):
        return 60.0
    if query_lower in dclass:
        return 35.0
    return 0.0


async def search_drugs_cache_aware(
    db: Session,
    q: str,
    username: str = "__global__",
    limit: int = 20,
    allow_remote: bool = True,
) -> list[dict[str, Any]]:
    """Cache-aware drug search ranking recently & frequently used drugs first."""
    ensure_drug_library_seeded(db)
    query_clean = " ".join((q or "").strip().split())
    query_lower = query_clean.lower()
    now = datetime.now(UTC)

    cache_key = f"{username}::{query_lower}::{limit}"
    cached = _QUERY_CACHE.get(cache_key)
    if cached is not None:
        ts, cached_rows = cached
        if (now - ts).total_seconds() < _QUERY_CACHE_TTL_SECONDS:
            _QUERY_CACHE.move_to_end(cache_key)
            return cached_rows

    all_drugs = db.query(DrugCatalog).all()

    if query_lower:
        matched_pairs = [
            (d, _match_relevance(d, query_lower))
            for d in all_drugs
        ]
        matched_pairs = [(d, rel) for d, rel in matched_pairs if rel > 0]

        if allow_remote and len(matched_pairs) < 5 and len(query_lower) >= 3:
            added = await _fetch_and_cache_remote_drugs(db, query_clean)
            if added > 0:
                all_drugs = db.query(DrugCatalog).all()
                matched_pairs = [
                    (d, _match_relevance(d, query_lower))
                    for d in all_drugs
                ]
                matched_pairs = [(d, rel) for d, rel in matched_pairs if rel > 0]
    else:
        matched_pairs = [(d, 0.0) for d in all_drugs]

    # Fetch search/selection stats for current user and global
    stats_rows = (
        db.query(DrugSearchStat)
        .filter(DrugSearchStat.username.in_([username, "__global__"]))
        .all()
    )
    user_stats: dict[str, DrugSearchStat] = {}
    global_stats: dict[str, DrugSearchStat] = {}
    for st in stats_rows:
        k = st.drug_name.strip().lower()
        if st.username == username:
            user_stats[k] = st
        elif st.username == "__global__":
            global_stats[k] = st

    scored: list[dict[str, Any]] = []
    for d, rel in matched_pairs:
        k = d.drug_name.strip().lower()
        cache_boost, src_cnt, sel_cnt, last_used = _compute_recency_frequency_score(
            user_stats.get(k),
            global_stats.get(k),
            now,
        )
        base_pop = min(40.0, float(d.popularity_score or 0) / 25.0)
        total_score = rel + cache_boost + base_pop

        badge: str | None = None
        if sel_cnt >= 2 or (sel_cnt + src_cnt) >= 4:
            badge = "frequent"
        elif last_used is not None:
            badge = "recent"
        elif d.source in {"openfda", "rxterms"}:
            badge = d.source
        elif d.is_common:
            badge = "common"

        ofda = d.openfda_data or {}
        warn_text = ofda.get("boxed_warning") or ofda.get("warnings") or ofda.get("contraindications")

        scored.append(
            {
                "drug_name": d.drug_name,
                "generic_name": d.generic_name,
                "brand_names": d.brand_names or [],
                "drug_class": d.drug_class,
                "form": d.form or "tablet",
                "route": d.route or "ORAL",
                "strengths": d.strengths or [],
                "source": d.source or "curated",
                "is_common": bool(d.is_common),
                "search_count": src_cnt,
                "select_count": sel_cnt,
                "last_used_at": last_used,
                "cache_badge": badge,
                "cache_score": round(total_score, 2),
                "has_warnings": bool(warn_text),
                "warnings_summary": warn_text,
            }
        )

    scored.sort(key=lambda item: (-item["cache_score"], -item["select_count"], item["drug_name"]))
    top_results = scored[:limit]

    # Record search hit on top match if doctor typed a concrete search query (>=3 chars)
    if query_lower and len(query_lower) >= 3 and top_results:
        top_name = top_results[0]["drug_name"]
        _upsert_stat(db, top_name, username, is_select=False)
        _upsert_stat(db, top_name, "__global__", is_select=False)
        db.commit()

    _QUERY_CACHE[cache_key] = (now, top_results)
    if len(_QUERY_CACHE) > _QUERY_CACHE_MAX:
        _QUERY_CACHE.popitem(last=False)

    return top_results


def _upsert_stat(
    db: Session,
    drug_name: str,
    username: str,
    is_select: bool,
) -> None:
    now = datetime.now(UTC)
    row = (
        db.query(DrugSearchStat)
        .filter(
            func.lower(DrugSearchStat.drug_name) == drug_name.strip().lower(),
            DrugSearchStat.username == username,
        )
        .first()
    )
    if not row:
        row = DrugSearchStat(
            drug_name=drug_name.strip()[:255],
            username=username,
            search_count=0 if is_select else 1,
            select_count=1 if is_select else 0,
            last_searched_at=None if is_select else now,
            last_selected_at=now if is_select else None,
        )
        db.add(row)
    else:
        if is_select:
            row.select_count = (row.select_count or 0) + 1
            row.last_selected_at = now
        else:
            row.search_count = (row.search_count or 0) + 1
            row.last_searched_at = now


def record_drug_selection(
    db: Session,
    drug_name: str,
    username: str = "__global__",
) -> None:
    """Record a drug selection/prescription event for cache-aware ranking."""
    cleaned = " ".join((drug_name or "").strip().split())
    if not cleaned:
        return
    _upsert_stat(db, cleaned, username, is_select=True)
    if username != "__global__":
        _upsert_stat(db, cleaned, "__global__", is_select=True)
    db.commit()
    invalidate_drug_query_cache()


def get_drug_presets_with_metadata(db: Session, drug_name: str) -> dict[str, Any]:
    """Fetch dosage category presets and OpenFDA label metadata for a drug."""
    ensure_drug_library_seeded(db)
    target = drug_name.strip().lower()

    # Check legacy drug_dosages overrides first
    legacy_presets = (
        db.query(drug_dosages)
        .filter(func.lower(drug_dosages.drug_name) == target)
        .all()
    )
    categories: dict[str, Any] = {}
    for p in legacy_presets:
        categories[p.category.lower()] = {
            "form": p.form,
            "morning_take": "take" if p.morning_take else "nottake",
            "morning_when": p.morning_when or "after",
            "morning_dosage": p.morning_dosage or "",
            "afternoon_take": "take" if p.afternoon_take else "nottake",
            "afternoon_when": p.afternoon_when or "after",
            "afternoon_dosage": p.afternoon_dosage or "",
            "evening_take": "take" if p.evening_take else "nottake",
            "evening_when": p.evening_when or "after",
            "evening_dosage": p.evening_dosage or "",
        }

    catalog_item = (
        db.query(DrugCatalog)
        .filter(func.lower(DrugCatalog.drug_name) == target)
        .first()
    )
    if catalog_item and catalog_item.presets:
        for cat_k, cat_v in catalog_item.presets.items():
            categories.setdefault(cat_k.lower(), cat_v)

    if not categories:
        inferred_form = catalog_item.form if catalog_item else "tablet"
        categories = default_presets_for_form(inferred_form)

    return {
        "drug_name": catalog_item.drug_name if catalog_item else drug_name,
        "generic_name": catalog_item.generic_name if catalog_item else None,
        "drug_class": catalog_item.drug_class if catalog_item else None,
        "form": catalog_item.form if catalog_item else "tablet",
        "route": catalog_item.route if catalog_item else "ORAL",
        "presets": categories,
        "openfda_data": catalog_item.openfda_data if catalog_item else None,
    }
