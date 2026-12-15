"""
Build a comprehensive, structured drug library JSON from:
1. Curated Gastroenterology, Hepatology, & Primary Care Essential Formulary (with Indian brands & multi-age presets)
2. OpenFDA Drug Label API (using schema fields from docs/fields.pdf)
3. NIH NLM RxTerms API (strengths & dosage forms)

Run from backend/:
    uv run python scripts/build_drug_library.py
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

OUTPUT_PATH = Path(__file__).resolve().parent.parent / "data" / "drug_library.json"


def _default_presets_for_form(form: str, custom_adult: dict | None = None) -> dict[str, Any]:
    """Generate sensible multi-age presets based on dosage form."""
    f = (form or "tablet").lower()
    if f in {"syrup", "suspension", "solution", "liquid"}:
        unit_adult, unit_teen, unit_child = "10 mL", "7.5 mL", "5 mL"
    elif f in {"drops"}:
        unit_adult, unit_teen, unit_child = "1 mL", "0.75 mL", "0.5 mL"
    elif f in {"capsule"}:
        unit_adult, unit_teen, unit_child = "1 capsule", "1 capsule", ""
    elif f in {"sachet", "powder"}:
        unit_adult, unit_teen, unit_child = "1 sachet", "1 sachet", "1/2 sachet"
    elif f in {"injection", "vial", "ampoule"}:
        unit_adult, unit_teen, unit_child = "1 vial", "1 vial", ""
    elif f in {"inhaler", "puff", "rotacap"}:
        unit_adult, unit_teen, unit_child = "2 puffs", "1 puff", "1 puff"
    elif f in {"ointment", "cream", "gel"}:
        unit_adult, unit_teen, unit_child = "Apply thin layer", "Apply thin layer", "Apply thin layer"
    else:
        unit_adult, unit_teen, unit_child = "1 tablet", "1 tablet", ""

    adult = custom_adult or {
        "form": f,
        "morning_take": "take",
        "morning_when": "after",
        "morning_dosage": unit_adult,
        "afternoon_take": "nottake",
        "afternoon_when": "after",
        "afternoon_dosage": "",
        "evening_take": "take",
        "evening_when": "after",
        "evening_dosage": unit_adult,
    }
    senior = {
        **adult,
        "evening_take": "nottake" if f == "tablet" and "650" in unit_adult else adult["evening_take"],
    }
    teen = {
        "form": f,
        "morning_take": adult["morning_take"],
        "morning_when": adult["morning_when"],
        "morning_dosage": unit_teen or unit_adult,
        "afternoon_take": "nottake",
        "afternoon_when": adult["afternoon_when"],
        "afternoon_dosage": "",
        "evening_take": adult["evening_take"],
        "evening_when": adult["evening_when"],
        "evening_dosage": unit_teen or unit_adult if adult["evening_take"] == "take" else "",
    }
    child = {
        "form": "syrup" if f in {"tablet", "capsule"} and not unit_child else f,
        "morning_take": "take" if unit_child else "nottake",
        "morning_when": adult["morning_when"],
        "morning_dosage": unit_child or "5 mL",
        "afternoon_take": "nottake",
        "afternoon_when": adult["afternoon_when"],
        "afternoon_dosage": "",
        "evening_take": "take" if unit_child else "nottake",
        "evening_when": adult["evening_when"],
        "evening_dosage": unit_child or "5 mL",
    }
    return {"adult": adult, "teen": teen, "child": child, "senior": senior}


def _preset(
    form: str,
    mt: bool,
    mw: str,
    md: str,
    at: bool,
    aw: str,
    ad: str,
    et: bool,
    ew: str,
    ed: str,
) -> dict[str, str]:
    return {
        "form": form,
        "morning_take": "take" if mt else "nottake",
        "morning_when": mw,
        "morning_dosage": md if mt else "",
        "afternoon_take": "take" if at else "nottake",
        "afternoon_when": aw,
        "afternoon_dosage": ad if at else "",
        "evening_take": "take" if et else "nottake",
        "evening_when": ew,
        "evening_dosage": ed if et else "",
    }


# Core Essential Clinical & Gastroenterology/Hepatology Drug Library (highest popularity)
CURATED_DRUGS: list[dict[str, Any]] = [
    # --- Analgesics / Antipyretics / NSAIDs ---
    {
        "drug_name": "Paracetamol 500mg",
        "generic_name": "Acetaminophen / Paracetamol",
        "brand_names": ["Crocin 500", "Calpol 500", "Dolo 500", "Tylenol"],
        "drug_class": "Analgesic / Antipyretic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 1000,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
            "teen": _preset("tablet", True, "after", "1/2 tablet", False, "after", "", True, "after", "1/2 tablet"),
            "senior": _preset("tablet", True, "after", "1 tablet", False, "after", "", False, "after", ""),
        },
    },
    {
        "drug_name": "Paracetamol 650mg",
        "generic_name": "Acetaminophen / Paracetamol",
        "brand_names": ["Dolo 650", "Calpol 650", "Pacimol 650"],
        "drug_class": "Analgesic / Antipyretic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["650 mg"],
        "popularity_score": 995,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", True, "after", "1 tablet", True, "after", "1 tablet"),
            "senior": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Paracetamol Syrup 120mg/5ml",
        "generic_name": "Acetaminophen / Paracetamol",
        "brand_names": ["Calpol Syrup", "Crocin Baby", "P-120"],
        "drug_class": "Analgesic / Antipyretic (Pediatric)",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["120 mg/5 mL"],
        "popularity_score": 920,
        "presets": {
            "child": _preset("syrup", True, "after", "5 mL", False, "after", "", True, "after", "5 mL"),
            "teen": _preset("syrup", True, "after", "10 mL", False, "after", "", True, "after", "10 mL"),
        },
    },
    {
        "drug_name": "Paracetamol 250mg",
        "generic_name": "Acetaminophen / Paracetamol",
        "brand_names": ["Calpol 250", "Crocin DS"],
        "drug_class": "Analgesic / Antipyretic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["250 mg"],
        "popularity_score": 880,
        "presets": {
            "teen": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
            "child": _preset("syrup", True, "after", "5 mL", False, "after", "", True, "after", "5 mL"),
        },
    },
    {
        "drug_name": "Ibuprofen 400mg",
        "generic_name": "Ibuprofen",
        "brand_names": ["Brufen 400", "Advil", "Motrin"],
        "drug_class": "NSAID",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["400 mg"],
        "popularity_score": 940,
    },
    {
        "drug_name": "Diclofenac Sodium 50mg",
        "generic_name": "Diclofenac Sodium",
        "brand_names": ["Voveran 50", "Voltaren"],
        "drug_class": "NSAID",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["50 mg"],
        "popularity_score": 870,
    },
    {
        "drug_name": "Aceclofenac 100mg + Paracetamol 325mg",
        "generic_name": "Aceclofenac / Paracetamol",
        "brand_names": ["Zerodol-P", "Hifenac-P", "Aceclo Plus"],
        "drug_class": "NSAID + Analgesic Combination",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["100 mg / 325 mg"],
        "popularity_score": 910,
    },
    {
        "drug_name": "Naproxen 500mg",
        "generic_name": "Naproxen",
        "brand_names": ["Naprosyn", "Aleve"],
        "drug_class": "NSAID",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 830,
    },
    {
        "drug_name": "Tramadol 50mg",
        "generic_name": "Tramadol Hydrochloride",
        "brand_names": ["Ultracet", "Tramazac"],
        "drug_class": "Opioid Analgesic",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["50 mg"],
        "popularity_score": 780,
    },
    {
        "drug_name": "Aspirin 75mg",
        "generic_name": "Aspirin",
        "brand_names": ["Ecosprin 75", "Disprin"],
        "drug_class": "Antiplatelet / Salicylate",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["75 mg"],
        "popularity_score": 900,
    },
    # --- Gastro / Acid Suppression / Liver / Motility (Core Hospital Specialty) ---
    {
        "drug_name": "Pantoprazole 40mg",
        "generic_name": "Pantoprazole Sodium",
        "brand_names": ["Pan 40", "Pantocid 40", "Protonix"],
        "drug_class": "Proton Pump Inhibitor (PPI)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["40 mg"],
        "popularity_score": 990,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", False, "before", "", False, "before", ""),
            "senior": _preset("tablet", True, "before", "1 tablet", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Pantoprazole-DSR",
        "generic_name": "Pantoprazole 40mg + Domperidone 30mg SR",
        "brand_names": ["Pan-D", "Pantocid DSR", "Pantop-D SR"],
        "drug_class": "PPI + Prokinetic Combination",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["40 mg / 30 mg SR"],
        "popularity_score": 985,
        "presets": {
            "adult": _preset("capsule", True, "before", "1 capsule", False, "before", "", False, "before", ""),
            "senior": _preset("capsule", True, "before", "1 capsule", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Rabeprazole 20mg",
        "generic_name": "Rabeprazole Sodium",
        "brand_names": ["Razo 20", "Rablet 20", "Aciphex"],
        "drug_class": "Proton Pump Inhibitor (PPI)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["20 mg"],
        "popularity_score": 950,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Rabeprazole-DSR",
        "generic_name": "Rabeprazole 20mg + Domperidone 30mg SR",
        "brand_names": ["Razo-D", "Cyra-D", "Veloz-D"],
        "drug_class": "PPI + Prokinetic Combination",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["20 mg / 30 mg SR"],
        "popularity_score": 945,
        "presets": {
            "adult": _preset("capsule", True, "before", "1 capsule", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Esomeprazole 40mg",
        "generic_name": "Esomeprazole Magnesium",
        "brand_names": ["Nexpro 40", "Sompraz 40", "Nexium"],
        "drug_class": "Proton Pump Inhibitor (PPI)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["40 mg"],
        "popularity_score": 935,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Omeprazole 20mg",
        "generic_name": "Omeprazole",
        "brand_names": ["Omez 20", "Prilosec"],
        "drug_class": "Proton Pump Inhibitor (PPI)",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["20 mg"],
        "popularity_score": 960,
        "presets": {
            "adult": _preset("capsule", True, "before", "1 capsule", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Famotidine 20mg",
        "generic_name": "Famotidine",
        "brand_names": ["Famocid 20", "Pepcid"],
        "drug_class": "H2 Receptor Antagonist",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["20 mg"],
        "popularity_score": 860,
    },
    {
        "drug_name": "Sucralfate Suspension",
        "generic_name": "Sucralfate",
        "brand_names": ["Sucrafil", "Carafate"],
        "drug_class": "Mucosal Protectant",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["1 g/5 mL"],
        "popularity_score": 930,
        "presets": {
            "adult": _preset("syrup", True, "before", "10 mL", True, "before", "10 mL", True, "before", "10 mL"),
        },
    },
    {
        "drug_name": "Domperidone 10mg",
        "generic_name": "Domperidone",
        "brand_names": ["Domstal 10", "Motilium"],
        "drug_class": "Prokinetic / Antiemetic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["10 mg"],
        "popularity_score": 925,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", True, "before", "1 tablet", True, "before", "1 tablet"),
        },
    },
    {
        "drug_name": "Domperidone Drops",
        "generic_name": "Domperidone",
        "brand_names": ["Domstal Baby Drops"],
        "drug_class": "Prokinetic / Antiemetic (Pediatric)",
        "form": "drops",
        "route": "ORAL",
        "strengths": ["10 mg/mL"],
        "popularity_score": 840,
        "presets": {
            "child": _preset("drops", True, "before", "0.5 mL", True, "before", "0.5 mL", False, "before", ""),
        },
    },
    {
        "drug_name": "Ondansetron 4mg",
        "generic_name": "Ondansetron",
        "brand_names": ["Emeset 4", "Vomikind MD4", "Zofran"],
        "drug_class": "5-HT3 Antagonist Antiemetic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["4 mg"],
        "popularity_score": 955,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", False, "before", "", True, "before", "1 tablet"),
        },
    },
    {
        "drug_name": "Ondansetron Syrup 2mg/5ml",
        "generic_name": "Ondansetron",
        "brand_names": ["Emeset Syrup", "Ondem Syrup"],
        "drug_class": "5-HT3 Antagonist Antiemetic (Pediatric)",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["2 mg/5 mL"],
        "popularity_score": 850,
        "presets": {
            "child": _preset("syrup", True, "before", "4 mL", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Rifaximin 400mg",
        "generic_name": "Rifaximin",
        "brand_names": ["Rifagut 400", "Sibofix 400", "Xifaxan"],
        "drug_class": "Non-absorbable GI Antibiotic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["400 mg"],
        "popularity_score": 940,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Rifaximin 550mg",
        "generic_name": "Rifaximin",
        "brand_names": ["Rifagut 550", "Xifaxan 550"],
        "drug_class": "Non-absorbable GI Antibiotic (Hepatic Encephalopathy / IBS-D)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["550 mg"],
        "popularity_score": 935,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "UDCA 300mg (Ursodeoxycholic Acid)",
        "generic_name": "Ursodeoxycholic Acid / Ursodiol",
        "brand_names": ["Udiliv 300", "Ursocol 300", "Actigall"],
        "drug_class": "Hepatoprotective Bile Acid",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["300 mg"],
        "popularity_score": 950,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "UDCA 150mg (Ursodeoxycholic Acid)",
        "generic_name": "Ursodeoxycholic Acid / Ursodiol",
        "brand_names": ["Udiliv 150", "Ursocol 150"],
        "drug_class": "Hepatoprotective Bile Acid",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["150 mg"],
        "popularity_score": 875,
    },
    {
        "drug_name": "Lactulose Solution",
        "generic_name": "Lactulose",
        "brand_names": ["Duphalac", "Looz", "Cremaffin Fresh"],
        "drug_class": "Osmotic Laxative / Ammonia Lowering Agent",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["10 g/15 mL"],
        "popularity_score": 925,
        "presets": {
            "adult": _preset("syrup", False, "after", "", False, "after", "", True, "after", "15 mL"),
        },
    },
    {
        "drug_name": "Polyethylene Glycol 3350 Powder",
        "generic_name": "Polyethylene Glycol 3350",
        "brand_names": ["Pegfiber", "Peglec", "MiraLAX"],
        "drug_class": "Osmotic Laxative",
        "form": "sachet",
        "route": "ORAL",
        "strengths": ["17 g"],
        "popularity_score": 890,
        "presets": {
            "adult": _preset("sachet", False, "after", "", False, "after", "", True, "after", "1 sachet in water"),
        },
    },
    {
        "drug_name": "Mesalamine 1.2g PR",
        "generic_name": "Mesalamine / Mesalazine",
        "brand_names": ["Mesacol OD", "Asacol", "Lialda"],
        "drug_class": "5-ASA Anti-inflammatory (IBD)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["1.2 g", "400 mg", "800 mg"],
        "popularity_score": 845,
    },
    {
        "drug_name": "Drotaverine 80mg",
        "generic_name": "Drotaverine Hydrochloride",
        "brand_names": ["Drotin DS", "Drotin"],
        "drug_class": "Antispasmodic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["80 mg"],
        "popularity_score": 910,
    },
    {
        "drug_name": "Mebeverine 135mg",
        "generic_name": "Mebeverine Hydrochloride",
        "brand_names": ["Mebiz SR", "Colospa"],
        "drug_class": "GI Antispasmodic (IBS)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["135 mg"],
        "popularity_score": 870,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", True, "before", "1 tablet", True, "before", "1 tablet"),
        },
    },
    {
        "drug_name": "Dicyclomine 10mg + Simethicone",
        "generic_name": "Dicyclomine / Simethicone",
        "brand_names": ["Meftal-Spas", "Colimex", "Cyclopam"],
        "drug_class": "Antispasmodic + Antiflatulent",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["10 mg"],
        "popularity_score": 895,
    },
    {
        "drug_name": "Levosulpiride 25mg",
        "generic_name": "Levosulpiride",
        "brand_names": ["Lesuride 25", "Neopride"],
        "drug_class": "Prokinetic / Functional Dyspepsia",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["25 mg"],
        "popularity_score": 860,
    },
    {
        "drug_name": "Itopride 50mg",
        "generic_name": "Itopride Hydrochloride",
        "brand_names": ["Ganaton", "Itokine"],
        "drug_class": "Prokinetic Agent",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["50 mg"],
        "popularity_score": 850,
    },
    {
        "drug_name": "Pancreatin 25000 IU",
        "generic_name": "Pancrelipase / Pancreatin",
        "brand_names": ["Creon 25000", "Enzar HS"],
        "drug_class": "Pancreatic Enzyme Replacement",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["25000 IU", "10000 IU"],
        "popularity_score": 845,
        "presets": {
            "adult": _preset("capsule", True, "after", "1 capsule", True, "after", "1 capsule", True, "after", "1 capsule"),
        },
    },
    {
        "drug_name": "L-Ornithine L-Aspartate Sachet",
        "generic_name": "L-Ornithine L-Aspartate (LOLA)",
        "brand_names": ["Hepa-Merz", "Analiv"],
        "drug_class": "Hepatoprotective / Hepatic Encephalopathy",
        "form": "sachet",
        "route": "ORAL",
        "strengths": ["3 g", "5 g"],
        "popularity_score": 865,
    },
    {
        "drug_name": "Silymarin 140mg",
        "generic_name": "Silymarin",
        "brand_names": ["Silybon 140", "Livosil"],
        "drug_class": "Hepatoprotective",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["140 mg"],
        "popularity_score": 840,
    },
    {
        "drug_name": "Saccharomyces boulardii 250mg",
        "generic_name": "Saccharomyces boulardii",
        "brand_names": ["Econorm", "Vizylac", "Darolac"],
        "drug_class": "Probiotic",
        "form": "sachet",
        "route": "ORAL",
        "strengths": ["250 mg"],
        "popularity_score": 905,
    },
    {
        "drug_name": "Racecadotril 100mg",
        "generic_name": "Racecadotril",
        "brand_names": ["Redotil 100", "Zedott 100"],
        "drug_class": "Antisecretory Antidiarrheal",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["100 mg"],
        "popularity_score": 840,
    },
    {
        "drug_name": "Loperamide 2mg",
        "generic_name": "Loperamide Hydrochloride",
        "brand_names": ["Imodium", "Eldoper", "Roko"],
        "drug_class": "Antimotility Antidiarrheal",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["2 mg"],
        "popularity_score": 880,
    },
    {
        "drug_name": "Oral Rehydration Salts (ORS) Sachet",
        "generic_name": "Oral Rehydration Salts",
        "brand_names": ["Electral", "ORSL"],
        "drug_class": "Electrolyte Replacement",
        "form": "sachet",
        "route": "ORAL",
        "strengths": ["21.8 g"],
        "popularity_score": 930,
    },
    {
        "drug_name": "Tenofovir Alafenamide 25mg",
        "generic_name": "Tenofovir Alafenamide (TAF)",
        "brand_names": ["Vemlidy", "Tafnext", "Hepbest"],
        "drug_class": "Hepatitis B Antiviral",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["25 mg"],
        "popularity_score": 825,
    },
    {
        "drug_name": "Entecavir 0.5mg",
        "generic_name": "Entecavir",
        "brand_names": ["Baraclude", "Entavir 0.5"],
        "drug_class": "Hepatitis B Antiviral",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["0.5 mg"],
        "popularity_score": 820,
    },
    # --- Antibiotics & Antimicrobials ---
    {
        "drug_name": "Amoxicillin 500mg",
        "generic_name": "Amoxicillin",
        "brand_names": ["Mox 500", "Novamox 500", "Amoxil"],
        "drug_class": "Penicillin Antibiotic",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 975,
        "presets": {
            "adult": _preset("capsule", True, "after", "1 capsule", True, "after", "1 capsule", True, "after", "1 capsule"),
        },
    },
    {
        "drug_name": "Amoxicillin + Clavulanic Acid 625mg",
        "generic_name": "Amoxicillin / Clavulanate Potassium",
        "brand_names": ["Augmentin 625 Duo", "Moxikind-CV 625", "Clavam 625"],
        "drug_class": "Beta-Lactam / Beta-Lactamase Inhibitor",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg / 125 mg"],
        "popularity_score": 970,
    },
    {
        "drug_name": "Amoxicillin Syrup 125mg/5ml",
        "generic_name": "Amoxicillin",
        "brand_names": ["Mox Syrup", "Novamox Syrup"],
        "drug_class": "Penicillin Antibiotic (Pediatric)",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["125 mg/5 mL"],
        "popularity_score": 885,
        "presets": {
            "child": _preset("syrup", True, "after", "5 mL", True, "after", "5 mL", True, "after", "5 mL"),
        },
    },
    {
        "drug_name": "Amoxicillin 250mg",
        "generic_name": "Amoxicillin",
        "brand_names": ["Mox 250"],
        "drug_class": "Penicillin Antibiotic",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["250 mg"],
        "popularity_score": 870,
    },
    {
        "drug_name": "Azithromycin 500mg",
        "generic_name": "Azithromycin",
        "brand_names": ["Azithral 500", "Azee 500", "Zithromax"],
        "drug_class": "Macrolide Antibiotic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 965,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", False, "after", ""),
        },
    },
    {
        "drug_name": "Ciprofloxacin 500mg",
        "generic_name": "Ciprofloxacin",
        "brand_names": ["Ciplox 500", "Cipro"],
        "drug_class": "Fluoroquinolone Antibiotic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 915,
    },
    {
        "drug_name": "Levofloxacin 500mg",
        "generic_name": "Levofloxacin",
        "brand_names": ["Levomac 500", "Glevo 500", "Levaquin"],
        "drug_class": "Fluoroquinolone Antibiotic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg"],
        "popularity_score": 900,
    },
    {
        "drug_name": "Ofloxacin 200mg + Ornidazole 500mg",
        "generic_name": "Ofloxacin / Ornidazole",
        "brand_names": ["O2", "Ornida-O", "Zanocin-OZ"],
        "drug_class": "GI Antiprotozoal + Fluoroquinolone",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["200 mg / 500 mg"],
        "popularity_score": 920,
    },
    {
        "drug_name": "Metronidazole 400mg",
        "generic_name": "Metronidazole",
        "brand_names": ["Flagyl 400", "Metrogyl 400"],
        "drug_class": "Nitroimidazole Antibiotic / Antiprotozoal",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["400 mg"],
        "popularity_score": 935,
    },
    {
        "drug_name": "Cefixime 200mg",
        "generic_name": "Cefixime",
        "brand_names": ["Taxim-O 200", "Zifi 200", "Cefspan"],
        "drug_class": "3rd Gen Cephalosporin Antibiotic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["200 mg"],
        "popularity_score": 925,
    },
    {
        "drug_name": "Doxycycline 100mg",
        "generic_name": "Doxycycline",
        "brand_names": ["Doxt-SL", "Vibramycin"],
        "drug_class": "Tetracycline Antibiotic",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["100 mg"],
        "popularity_score": 890,
    },
    {
        "drug_name": "Albendazole 400mg",
        "generic_name": "Albendazole",
        "brand_names": ["Zentel 400", "Bandy 400"],
        "drug_class": "Anthelmintic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["400 mg"],
        "popularity_score": 875,
        "presets": {
            "adult": _preset("tablet", False, "after", "", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Fluconazole 150mg",
        "generic_name": "Fluconazole",
        "brand_names": ["Forcan 150", "Zocon 150", "Diflucan"],
        "drug_class": "Triazole Antifungal",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["150 mg"],
        "popularity_score": 880,
    },
    # --- Antihistamines / Respiratory ---
    {
        "drug_name": "Cetirizine 10mg",
        "generic_name": "Cetirizine Hydrochloride",
        "brand_names": ["Cetzine 10", "Okacet", "Zyrtec"],
        "drug_class": "2nd Gen Antihistamine",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["10 mg"],
        "popularity_score": 965,
        "presets": {
            "adult": _preset("tablet", False, "after", "", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Cetirizine Syrup 5mg/5ml",
        "generic_name": "Cetirizine Hydrochloride",
        "brand_names": ["Cetzine Syrup", "Alergin Syrup"],
        "drug_class": "2nd Gen Antihistamine (Pediatric)",
        "form": "syrup",
        "route": "ORAL",
        "strengths": ["5 mg/5 mL"],
        "popularity_score": 865,
        "presets": {
            "child": _preset("syrup", False, "after", "", False, "after", "", True, "after", "2.5 mL"),
        },
    },
    {
        "drug_name": "Cetirizine 5mg",
        "generic_name": "Cetirizine Hydrochloride",
        "brand_names": ["Cetzine 5"],
        "drug_class": "2nd Gen Antihistamine",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["5 mg"],
        "popularity_score": 845,
    },
    {
        "drug_name": "Levocetirizine 5mg + Montelukast 10mg",
        "generic_name": "Levocetirizine / Montelukast",
        "brand_names": ["Montair-LC", "Telekast-L"],
        "drug_class": "Antihistamine + Leukotriene Antagonist",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["5 mg / 10 mg"],
        "popularity_score": 920,
        "presets": {
            "adult": _preset("tablet", False, "after", "", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Fexofenadine 120mg",
        "generic_name": "Fexofenadine Hydrochloride",
        "brand_names": ["Allegra 120"],
        "drug_class": "Non-sedating Antihistamine",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["120 mg"],
        "popularity_score": 890,
    },
    {
        "drug_name": "Salbutamol Inhaler 100mcg",
        "generic_name": "Albuterol / Salbutamol",
        "brand_names": ["Asthalin Inhaler", "Ventolin"],
        "drug_class": "Short-Acting Beta-2 Agonist",
        "form": "inhaler",
        "route": "RESPIRATORY (INHALATION)",
        "strengths": ["100 mcg/puff"],
        "popularity_score": 900,
    },
    # --- Cardiometabolic / Endocrine / Chronic Care ---
    {
        "drug_name": "Metformin 500mg",
        "generic_name": "Metformin Hydrochloride",
        "brand_names": ["Glycomet 500", "Glucophage"],
        "drug_class": "Biguanide Antidiabetic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg", "850 mg", "1000 mg"],
        "popularity_score": 980,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Glimepiride 2mg",
        "generic_name": "Glimepiride",
        "brand_names": ["Amaryl 2", "Glimer 2"],
        "drug_class": "Sulfonylurea Antidiabetic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["1 mg", "2 mg"],
        "popularity_score": 910,
    },
    {
        "drug_name": "Sitagliptin 100mg",
        "generic_name": "Sitagliptin Phosphate",
        "brand_names": ["Januvia 100", "Istavel 100"],
        "drug_class": "DPP-4 Inhibitor Antidiabetic",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["50 mg", "100 mg"],
        "popularity_score": 865,
    },
    {
        "drug_name": "Atorvastatin 10mg",
        "generic_name": "Atorvastatin Calcium",
        "brand_names": ["Atorva 10", "Lipitor", "Tonact 10"],
        "drug_class": "HMG-CoA Reductase Inhibitor (Statin)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["10 mg", "20 mg", "40 mg"],
        "popularity_score": 950,
        "presets": {
            "adult": _preset("tablet", False, "after", "", False, "after", "", True, "after", "1 tablet"),
        },
    },
    {
        "drug_name": "Rosuvastatin 10mg",
        "generic_name": "Rosuvastatin Calcium",
        "brand_names": ["Rosuvas 10", "Crestor"],
        "drug_class": "Statin",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["5 mg", "10 mg", "20 mg"],
        "popularity_score": 915,
    },
    {
        "drug_name": "Amlodipine 5mg",
        "generic_name": "Amlodipine Besylate",
        "brand_names": ["Amlong 5", "Stamlo 5", "Norvasc"],
        "drug_class": "Calcium Channel Blocker",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["2.5 mg", "5 mg", "10 mg"],
        "popularity_score": 960,
        "presets": {
            "adult": _preset("tablet", True, "after", "1 tablet", False, "after", "", False, "after", ""),
        },
    },
    {
        "drug_name": "Telmisartan 40mg",
        "generic_name": "Telmisartan",
        "brand_names": ["Telma 40", "Telsartan 40", "Micardis"],
        "drug_class": "Angiotensin II Receptor Blocker (ARB)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["20 mg", "40 mg", "80 mg"],
        "popularity_score": 955,
    },
    {
        "drug_name": "Losartan 50mg",
        "generic_name": "Losartan Potassium",
        "brand_names": ["Losar 50", "Repace 50", "Cozaar"],
        "drug_class": "Angiotensin II Receptor Blocker (ARB)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["25 mg", "50 mg"],
        "popularity_score": 910,
    },
    {
        "drug_name": "Propranolol 40mg",
        "generic_name": "Propranolol Hydrochloride",
        "brand_names": ["Ciplar-LA 40", "Inderal"],
        "drug_class": "Non-selective Beta Blocker (Portal HTN / Migraine)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["10 mg", "20 mg", "40 mg"],
        "popularity_score": 895,
    },
    {
        "drug_name": "Carvedilol 3.125mg",
        "generic_name": "Carvedilol",
        "brand_names": ["Carca 3.125", "Coreg"],
        "drug_class": "Alpha/Beta Blocker (Portal Hypertension / CHF)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["3.125 mg", "6.25 mg", "12.5 mg"],
        "popularity_score": 860,
    },
    {
        "drug_name": "Furosemide 40mg",
        "generic_name": "Furosemide",
        "brand_names": ["Lasix 40"],
        "drug_class": "Loop Diuretic (Ascites / Edema)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["20 mg", "40 mg"],
        "popularity_score": 910,
    },
    {
        "drug_name": "Spironolactone 50mg",
        "generic_name": "Spironolactone",
        "brand_names": ["Aldactone 50"],
        "drug_class": "Potassium-Sparing Diuretic (Ascites)",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["25 mg", "50 mg", "100 mg"],
        "popularity_score": 895,
    },
    {
        "drug_name": "Clopidogrel 75mg",
        "generic_name": "Clopidogrel Bisulfate",
        "brand_names": ["Clopilet 75", "Plavix"],
        "drug_class": "Antiplatelet Agent",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["75 mg"],
        "popularity_score": 900,
    },
    {
        "drug_name": "Levothyroxine 50mcg",
        "generic_name": "Levothyroxine Sodium",
        "brand_names": ["Thyronorm 50", "Eltroxin 50", "Synthroid"],
        "drug_class": "Thyroid Hormone",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["25 mcg", "50 mcg", "100 mcg"],
        "popularity_score": 945,
        "presets": {
            "adult": _preset("tablet", True, "before", "1 tablet", False, "before", "", False, "before", ""),
        },
    },
    {
        "drug_name": "Prednisolone 10mg",
        "generic_name": "Prednisolone",
        "brand_names": ["Wysolone 10", "Omnacortil 10"],
        "drug_class": "Corticosteroid",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["5 mg", "10 mg", "20 mg"],
        "popularity_score": 890,
    },
    # --- Supplements & Micronutrients ---
    {
        "drug_name": "Vitamin D3 60000 IU (Cholecalciferol)",
        "generic_name": "Cholecalciferol",
        "brand_names": ["Uprise-D3 60K", "D-Rise 60K"],
        "drug_class": "Vitamin Supplement",
        "form": "capsule",
        "route": "ORAL",
        "strengths": ["60000 IU"],
        "popularity_score": 920,
    },
    {
        "drug_name": "Methylcobalamin 1500mcg + Folic Acid",
        "generic_name": "Mecobalamin / Vitamin B12",
        "brand_names": ["Neurobion Forte", "Methycobal"],
        "drug_class": "Neurotropic Vitamin Supplement",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["1500 mcg"],
        "popularity_score": 905,
    },
    {
        "drug_name": "Ferrous Ascorbate + Folic Acid",
        "generic_name": "Elemental Iron + Folic Acid",
        "brand_names": ["Orofer-XT", "Autrin"],
        "drug_class": "Hematinic / Iron Supplement",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["100 mg / 1.5 mg"],
        "popularity_score": 895,
    },
    {
        "drug_name": "Calcium Carbonate 500mg + Vitamin D3",
        "generic_name": "Calcium + Cholecalciferol",
        "brand_names": ["Shelcal 500", "Calcimax 500"],
        "drug_class": "Calcium Supplement",
        "form": "tablet",
        "route": "ORAL",
        "strengths": ["500 mg / 250 IU"],
        "popularity_score": 900,
    },
]


def _fetch_json(url: str, timeout: int = 12) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "MedCareHMS-Builder/2.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _infer_form(text: str) -> str:
    low = (text or "").lower()
    if "capsule" in low:
        return "capsule"
    if "syrup" in low or "oral solution" in low or "suspension" in low or "liquid" in low:
        return "syrup"
    if "drop" in low:
        return "drops"
    if "injection" in low or "intravenous" in low:
        return "injection"
    if "inhal" in low or "aerosol" in low:
        return "inhaler"
    if "cream" in low or "ointment" in low or "gel" in low:
        return "ointment"
    if "powder" in low or "sachet" in low or "granule" in low:
        return "sachet"
    return "tablet"


def _clean_snippet(arr: list[str] | None, max_len: int = 500) -> str | None:
    if not arr or not isinstance(arr, list):
        return None
    txt = " ".join(str(arr[0]).split())
    if len(txt) > max_len:
        return txt[: max_len - 3].rstrip() + "..."
    return txt


def fetch_openfda_label_for_generic(generic: str) -> dict[str, Any] | None:
    encoded = urllib.parse.quote(f'"{generic}"')
    url = f"https://api.fda.gov/drug/label.json?search=openfda.generic_name:{encoded}&limit=1"
    try:
        data = _fetch_json(url, timeout=8)
        results = data.get("results") or []
        if not results:
            return None
        doc = results[0]
        ofda = doc.get("openfda") or {}
        dosage_forms = " ".join(doc.get("dosage_forms_and_strengths") or [])
        return {
            "generic_name": (ofda.get("generic_name") or [generic])[0].title(),
            "brand_names": [b.title() for b in (ofda.get("brand_name") or [])[:5]],
            "substance_name": ", ".join(ofda.get("substance_name") or [])[:250] or None,
            "drug_class": (ofda.get("pharm_class_epc") or [None])[0],
            "route": ", ".join(ofda.get("route") or ["ORAL"])[:100],
            "form": _infer_form(dosage_forms or " ".join(ofda.get("route") or [])),
            "openfda_data": {
                "indications_and_usage": _clean_snippet(doc.get("indications_and_usage"), 500),
                "dosage_and_administration": _clean_snippet(doc.get("dosage_and_administration"), 500),
                "dosage_forms_and_strengths": _clean_snippet(doc.get("dosage_forms_and_strengths"), 350),
                "warnings": _clean_snippet(doc.get("warnings") or doc.get("warnings_and_cautions"), 500),
                "boxed_warning": _clean_snippet(doc.get("boxed_warning"), 400),
                "contraindications": _clean_snippet(doc.get("contraindications"), 400),
                "drug_interactions": _clean_snippet(doc.get("drug_interactions"), 450),
                "pediatric_use": _clean_snippet(doc.get("pediatric_use"), 350),
                "geriatric_use": _clean_snippet(doc.get("geriatric_use"), 350),
                "pregnancy": _clean_snippet(doc.get("pregnancy"), 350),
                "rxcui": (ofda.get("rxcui") or [])[:5],
                "spl_set_id": (ofda.get("spl_set_id") or [None])[0],
            },
        }
    except Exception:
        return None


def main() -> None:
    catalog: dict[str, dict[str, Any]] = {}

    # 1. Seed all curated drugs first
    for item in CURATED_DRUGS:
        key = item["drug_name"].strip().lower()
        form = item.get("form", "tablet")
        merged_presets = _default_presets_for_form(form)
        if item.get("presets"):
            for cat_k, cat_v in item["presets"].items():
                merged_presets[cat_k] = cat_v
        catalog[key] = {
            "drug_name": item["drug_name"],
            "generic_name": item.get("generic_name"),
            "brand_names": item.get("brand_names", []),
            "substance_name": item.get("generic_name"),
            "drug_class": item.get("drug_class"),
            "form": form,
            "route": item.get("route", "ORAL"),
            "strengths": item.get("strengths", []),
            "is_common": True,
            "popularity_score": item.get("popularity_score", 800),
            "source": "curated",
            "openfda_data": None,
            "presets": merged_presets,
        }

    # 2. Enrich curated drugs with OpenFDA label fields (matching docs/fields.pdf)
    print(f"Enriching {len(catalog)} curated drugs with OpenFDA metadata...")
    generics_to_enrich: dict[str, str] = {}
    for key, entry in catalog.items():
        g = (entry.get("generic_name") or "").split("/")[0].split("+")[0].strip()
        if g and len(g) > 2:
            generics_to_enrich[key] = g

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(fetch_openfda_label_for_generic, g): key
            for key, g in generics_to_enrich.items()
        }
        enriched_count = 0
        for fut in as_completed(futures):
            key = futures[fut]
            res = fut.result()
            if res:
                enriched_count += 1
                catalog[key]["openfda_data"] = res["openfda_data"]
                if not catalog[key].get("drug_class") and res.get("drug_class"):
                    catalog[key]["drug_class"] = res["drug_class"]
                existing_brands = set(catalog[key]["brand_names"])
                for b in res.get("brand_names", []):
                    if b not in existing_brands:
                        catalog[key]["brand_names"].append(b)
    print(f"  Enriched {enriched_count} curated entries with OpenFDA label fields.")

    # 3. Fetch top 500 FDA prescription generics + top 200 OTC generics from OpenFDA
    fda_terms: list[tuple[str, int]] = []
    for url in [
        'https://api.fda.gov/drug/label.json?search=openfda.product_type:%22HUMAN%20PRESCRIPTION%20DRUG%22&count=openfda.generic_name.exact&limit=500',
        'https://api.fda.gov/drug/label.json?search=openfda.product_type:%22HUMAN%20OTC%20DRUG%22&count=openfda.generic_name.exact&limit=200',
    ]:
        try:
            data = _fetch_json(url, timeout=15)
            for row in data.get("results", []):
                term = (row.get("term") or "").strip()
                cnt = int(row.get("count") or 0)
                if term and 3 <= len(term) <= 95:
                    fda_terms.append((term, cnt))
        except Exception as e:
            print("Warning fetching OpenFDA count list:", e)

    # Deduplicate and filter noise
    added_fda = 0
    seen_generics = {
        (v.get("generic_name") or "").split("/")[0].strip().lower()
        for v in catalog.values()
    }
    for term, cnt in fda_terms:
        clean_title = " ".join(term.split()).title()
        low = clean_title.lower()
        if any(bad in low for bad in ("oxygen", "nitrogen", "carbon dioxide", "water", "petrolatum", "titanium dioxide", "zinc oxide", "menthol", "camphor", "alcohol")):
            continue
        if len(clean_title) > 85 or "," in clean_title and clean_title.count(",") > 2:
            continue
        if low in catalog or low in seen_generics:
            continue
        seen_generics.add(low)
        pop = min(750, max(100, cnt + 150))
        is_common = cnt >= 80
        form = "tablet"
        catalog[low] = {
            "drug_name": clean_title,
            "generic_name": clean_title,
            "brand_names": [],
            "substance_name": clean_title,
            "drug_class": "FDA Listed Medication",
            "form": form,
            "route": "ORAL",
            "strengths": [],
            "is_common": is_common,
            "popularity_score": pop,
            "source": "openfda",
            "openfda_data": None,
            "presets": _default_presets_for_form(form),
        }
        added_fda += 1

    # Enrich top 40 added FDA generics so common US/global outpatient meds also have warnings/forms
    top_fda_keys = [
        k
        for k, v in sorted(catalog.items(), key=lambda kv: kv[1]["popularity_score"], reverse=True)
        if v["source"] == "openfda"
    ][:40]
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(fetch_openfda_label_for_generic, catalog[k]["drug_name"]): k
            for k in top_fda_keys
        }
        for fut in as_completed(futures):
            k = futures[fut]
            res = fut.result()
            if res:
                catalog[k]["form"] = res["form"]
                catalog[k]["route"] = res["route"]
                catalog[k]["brand_names"] = res["brand_names"]
                catalog[k]["drug_class"] = res["drug_class"] or catalog[k]["drug_class"]
                catalog[k]["openfda_data"] = res["openfda_data"]
                catalog[k]["presets"] = _default_presets_for_form(res["form"])

    entries = sorted(catalog.values(), key=lambda x: (-x["popularity_score"], x["drug_name"]))
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(entries, indent=2), encoding="utf-8")
    print(f"Saved {len(entries)} drugs to {OUTPUT_PATH} ({added_fda} from OpenFDA).")


if __name__ == "__main__":
    main()
