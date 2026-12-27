"""Open en aangekondigde Horizon Europe-calls, uit de wekelijkse kopie van het EU-portaal."""
import gzip
import json
import re
import sys
from pathlib import Path

# Budget, clusters en woordherkenning komen rechtstreeks uit het script van het origineel.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent
                       / "plugins/research-funding/skills/horizon-matching/scripts"))
import fetch_calls  # noqa: E402

SOURCE = {"id": "eu-calls", "kind": "calls", "name": "EU Funding & Tenders Portal",
          "url": "https://ec.europa.eu/info/funding-tenders/opportunities/portal/"}
FILES = ["calls/open-calls.json.gz"]
BUDGET = re.compile(r"EUR ([\d.]+)M(?: \(about (\d+) grants? of EUR ([\d.]+)(?:-([\d.]+))?M\))?$")


def budget(raw, ident):
    """Zet de tekst van parse_budget om in getallen, of None als het budget ontbreekt."""
    text = fetch_calls.parse_budget(raw, ident)
    if text == "See portal":
        return None
    m = BUDGET.match(text)
    if not m:
        raise ValueError(f"Onbekend budgetformaat voor {ident}: {text}")
    total, grants, lo, hi = m.groups()
    return {"total": float(total), "grants": int(grants) if grants else None,
            "lo": float(lo) if lo else None, "hi": float(hi or lo) if lo else None}


def group(ident):
    """Cluster volgens het origineel. Dat kent HLTH (de code van cluster 1) nog niet; onbekend blijft leeg."""
    if ident.startswith("HORIZON-HLTH"):
        return "Cluster 1 (Health)"
    if ident.startswith("ERC-"):
        return "ERC"
    name = fetch_calls.cluster(ident)
    return "" if name == "Other" else name


def load(data_dir):
    with gzip.open(Path(data_dir) / FILES[0], "rt", encoding="utf-8") as f:
        topics = json.load(f)
    return [{
        "id": t["identifier"], "title": t["title"].strip(), "status": t["status_label"],
        "deadlines": sorted(t.get("deadlines") or []), "opening": t.get("opening_date") or "",
        "type": " ".join((t.get("type") or "").split()), "group": group(t["identifier"]),
        # De lijst bevat ook topic-ID's; dat zijn geen inhoudelijke trefwoorden.
        "keywords": sorted({k.strip() for k in t.get("keywords") or []
                            if k.strip() and not re.match(r"(HORIZON|ERC|EIC|MSCA)-", k.strip())}),
        "budget": budget(t.get("budget_raw"), t["identifier"]),
        "url": t["url"], "text": t.get("description") or "",
    } for t in topics]
