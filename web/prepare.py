#!/usr/bin/env python3
"""Maakt van de wekelijkse data een index waarin de browser snel kan zoeken.

    python3 web/prepare.py            haalt nieuwe data op als die er is en maakt web/data/
    python3 web/prepare.py --force    maakt alles opnieuw

web/data/ en web/.cache/ staan niet in Git en mag je altijd wissen.
"""
import datetime as dt
import json
import re
import shutil
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

WEB = Path(__file__).resolve().parent
sys.path.insert(0, str(WEB.parent / "sources"))
import cordis  # noqa: E402
import eu_calls  # noqa: E402

SOURCES = [eu_calls, cordis]
BASE = "https://raw.githubusercontent.com/madsberggreen/Horizon-Europe-Consortium-Finder/data/"
CACHE, OUT = WEB / ".cache", WEB / "data"
VERSION = 2       # verhoog dit als het formaat van web/data/ verandert
SHARDS = 256      # de index is verdeeld over zoveel bestanden; één zoekwoord laadt er één
MIN_PARTNERS = 3  # zoals in analyse_cordis.py: vanaf drie deelnemers is het een consortium

CALL = {"id": str, "title": str, "status": str, "deadlines": list, "opening": str, "type": str, "group": str,
        "keywords": list, "budget": (dict, type(None)), "url": str, "text": str}
PROJECT = {"id": str, "acronym": str, "title": str, "summary": str, "keywords": list, "start": str, "end": str,
           "partners": list}


def check(items, fields, name):
    """Elke bron moet exact hetzelfde formaat geven, anders stoppen we."""
    if not items:
        raise ValueError(f"{name}: geen gegevens")
    seen = set()
    for i in items:
        wrong = [k for k in fields if not isinstance(i.get(k), fields[k])]
        if wrong or set(i) - set(fields) or not i["id"] or i["id"] in seen:
            raise ValueError(f"{name}: verkeerd formaat of dubbele ID bij {i.get('id')!r} {wrong}")
        seen.add(i["id"])
    return items


def norm(text):
    """Zelfde woordherkenning als norm() in search.js. De tests vergelijken beide."""
    f = eu_calls.fetch_calls
    return [f.stem(w) for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in f.STOP]


def keys(words):
    """Losse woorden en paren van opeenvolgende woorden, zodat ook woordgroepen vindbaar zijn."""
    return set(words) | {f"{a} {b}" for a, b in zip(words, words[1:])}


def shard(key):
    """FNV-1a, ook in search.js."""
    x = 0x811C9DC5
    for b in key.encode():
        x = (x ^ b) * 0x01000193 & 0xFFFFFFFF
    return x % SHARDS


def deltas(numbers):
    return [b - a for a, b in zip([0] + numbers, numbers)]


def build_index(projects):
    """Per sleutel twee lijsten: gevonden in titel of trefwoorden, en alleen in de samenvatting."""
    index = defaultdict(lambda: ([], []))
    for n, p in enumerate(projects):
        core = set().union(*(keys(norm(t)) for t in [p["title"], *p["keywords"]]))
        for k in core:
            index[k][0].append(n)
        for k in keys(norm(p["summary"])) - core:
            index[k][1].append(n)
    shards = [{} for _ in range(SHARDS)]
    for k, (core, rest) in index.items():
        shards[shard(k)][k] = [deltas(core), deltas(rest)]
    return shards


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def build(raw, out, built):
    calls, projects, sources, total = [], [], [], 0
    for m in SOURCES:
        n = len(sources)
        sources.append(m.SOURCE)
        if m.SOURCE["kind"] == "calls":
            calls += [{**c, "source": n} for c in check(m.load(raw), CALL, m.SOURCE["name"])]
        else:
            items = check(m.load(raw), PROJECT, m.SOURCE["name"])
            total += len(items)
            projects += [{**p, "source": n} for p in items if len(p["partners"]) >= MIN_PARTNERS]
    orgs, links = {}, []
    for p in projects:
        links.append([])
        for o in p["partners"]:
            row = orgs.setdefault((p["source"], o["id"]), [len(orgs), o])
            links[-1].append(row[0] * 2 + o["coordinator"])
    tmp = out.with_name(out.name + ".nieuw")
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "index").mkdir(parents=True)
    write(tmp / "calls.json", calls)
    write(tmp / "projects.json", {
        "projects": [[p["id"], p["acronym"], p["title"], p["start"][:4], p["end"][:4], p["source"]] for p in projects],
        "orgs": [[o["id"], o["name"], o["country"], o["kind"], o["url"]] for _, o in orgs.values()],
        "links": links})
    for n, s in enumerate(build_index(projects)):
        write(tmp / "index" / f"{n}.json", s)
    write(tmp / "manifest.json", {"version": VERSION, "built": built, "shards": SHARDS, "sources": sources,
                                  "calls": len(calls), "projects": total, "consortia": len(projects),
                                  "minPartners": MIN_PARTNERS})
    shutil.rmtree(out, ignore_errors=True)  # pas vervangen als alles gelukt is
    tmp.rename(out)
    return len(calls), len(projects), len(orgs)


def get(name):
    with urllib.request.urlopen(urllib.request.Request(BASE + name, headers={"User-Agent": "consortiumzoeker"}),
                                timeout=60) as r:
        return r.read()


def current():
    try:
        return json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def update(force=False):
    """Geeft de datum van de data terug. Zonder netwerk blijft de bestaande data in gebruik."""
    have = current()
    usable = have.get("version") == VERSION
    try:
        manifest = json.loads(get("manifest.json"))
        built = dt.date.fromisoformat(manifest["built"]).isoformat()
    except Exception as e:
        if usable:
            print(f"Geen verbinding met de databron ({type(e).__name__}). Ik gebruik de data van {have['built']}.")
            return have["built"]
        raise SystemExit("De data kon niet opgehaald worden en er is nog geen lokale kopie. "
                         f"Controleer je internetverbinding en probeer opnieuw. ({e})")
    if usable and have["built"] == built and not force:
        return built
    print(f"Data van {built} ophalen (ongeveer 25 MB) ...", flush=True)
    raw = CACHE / built
    try:
        for name in [f for m in SOURCES for f in m.FILES]:
            target = raw / name
            if force or not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                part = target.with_suffix(".deel")
                part.write_bytes(get(name))
                part.rename(target)
        print("Zoekindex maken ...", flush=True)
        c, p, o = build(raw, OUT, built)
    except Exception as e:
        shutil.rmtree(raw, ignore_errors=True)  # een beschadigde download niet hergebruiken
        if usable:
            print(f"Bijwerken is mislukt ({e}). Ik gebruik de data van {have['built']}.")
            return have["built"]
        raise
    for old in CACHE.iterdir():
        if old != raw:
            shutil.rmtree(old, ignore_errors=True)
    print(f"Klaar: {c} calls, {p} projecten met minstens {MIN_PARTNERS} deelnemers, {o} organisaties.")
    return built


if __name__ == "__main__":
    update(force="--force" in sys.argv[1:])
