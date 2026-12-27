#!/usr/bin/env python3
"""Maakt van de wekelijkse data een index waarin de browser snel kan zoeken.

    python3 web/prepare.py            haalt nieuwe data op als die er is en maakt web/data/
    python3 web/prepare.py --force    maakt alles opnieuw

web/data/ en web/.cache/ staan niet in Git en mag je altijd wissen.
"""
import datetime as dt
import hashlib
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
import fris  # noqa: E402

SOURCES = [eu_calls, cordis, fris]
BASE = "https://raw.githubusercontent.com/madsberggreen/Horizon-Europe-Consortium-Finder/data/"
CACHE, OUT = WEB / ".cache", WEB / "data"
VERSION = 4       # verhoog dit als het formaat van web/data/ verandert
SHARDS = 256      # de index is verdeeld over zoveel bestanden; één zoekwoord laadt er één

CALL = {"id": str, "title": str, "status": str, "deadlines": list, "opening": str, "type": str, "group": str,
        "keywords": list, "budget": (dict, type(None)), "url": str, "text": str}
PROJECT = {"id": str, "acronym": str, "title": str, "summary": str, "keywords": list, "url": str, "start": str,
           "end": str, "partners": list}
PARTNER = {"id": str, "name": str, "country": str, "kind": str, "url": str, "coordinator": bool}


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
        for o in i.get("partners", []):
            if set(o) != set(PARTNER) or not all(isinstance(o[k], t) for k, t in PARTNER.items()):
                raise ValueError(f"{name}: verkeerd formaat van een deelnemer bij {i['id']!r}")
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


def write_projects(folder, projects):
    orgs, links = {}, []
    for p in projects:
        links.append([])
        for o in p["partners"]:
            row = orgs.setdefault(o["id"], [len(orgs), o])
            links[-1].append(row[0] * 2 + o["coordinator"])
    (folder / "index").mkdir(parents=True)
    write(folder / "projects.json", {
        "projects": [[p["id"], p["acronym"], p["title"], p["start"][:4], p["end"][:4], p["url"]] for p in projects],
        "orgs": [[o["id"], o["name"], o["country"], o["kind"], o["url"]] for _, o in orgs.values()],
        "links": links})
    for n, s in enumerate(build_index(projects)):
        write(folder / "index" / f"{n}.json", s)


def fingerprint(folder):
    """Naam van een dataversie, afgeleid van de inhoud: gelijke data houdt hetzelfde adres."""
    h = hashlib.sha256()
    for f in sorted(p for p in folder.rglob("*") if p.is_file()):
        h.update(f.relative_to(folder).as_posix().encode() + b"\0" + f.read_bytes())
    return h.hexdigest()[:12]


def build(raw, out, built):
    """Elke projectbron krijgt een eigen map, zodat tellingen nooit door elkaar lopen."""
    tmp = out.with_name(out.name + ".nieuw")
    shutil.rmtree(tmp, ignore_errors=True)
    data = tmp / "data"
    data.mkdir(parents=True)
    calls, sources = [], []
    for m in SOURCES:
        src = {**m.SOURCE, "built": built}
        folder = raw
        if hasattr(m, "fetch"):  # bron met een eigen manier van ophalen
            folder = CACHE / src["id"]
            if not (folder / m.FILES[0]).exists():
                sources.append({**src, "built": None, "missing": True})
                continue
            src["built"] = m.built(folder)
        if src["kind"] == "calls":
            calls += check(m.load(folder), CALL, src["name"])
        else:
            items = check(m.load(folder), PROJECT, src["name"])
            projects = [p for p in items if len(p["partners"]) >= src["min_partners"]]
            write_projects(data / src["id"], projects)
            src.update(total=len(items), projects=len(projects))
        sources.append(src)
    write(data / "calls.json", calls)
    # Eigen map per versie: een tabblad dat nog openstaat, kan zo nooit oude en nieuwe data mengen.
    path = fingerprint(data)
    data.rename(tmp / path)
    write(tmp / "manifest.json", {"version": VERSION, "path": path, "built": built, "shards": SHARDS, "sources": sources})
    shutil.rmtree(out, ignore_errors=True)  # pas vervangen als alles gelukt is
    tmp.rename(out)
    return len(calls), {s["name"]: s["projects"] for s in sources if "projects" in s}


def get(name):
    with urllib.request.urlopen(urllib.request.Request(BASE + name, headers={"User-Agent": "consortiumzoeker"}),
                                timeout=60) as r:
        return r.read()


def current():
    try:
        return json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def fetch_extra(force):
    """Bronnen met een eigen webservice. Lukt het niet, dan blijft de vorige versie in gebruik."""
    for m in SOURCES:
        if not hasattr(m, "fetch"):
            continue
        folder = CACHE / m.SOURCE["id"]
        target = folder / m.FILES[0]
        try:
            fresh = target.exists() and dt.date.today() - dt.date.fromisoformat(m.built(folder)) < dt.timedelta(days=7)
        except (OSError, ValueError, EOFError):
            shutil.rmtree(folder, ignore_errors=True)
            fresh = False
        if fresh and not force:
            continue
        print(f"{m.SOURCE['name']} ophalen (ongeveer een minuut) ...", flush=True)
        part = CACHE / (m.SOURCE["id"] + ".deel")
        shutil.rmtree(part, ignore_errors=True)
        part.mkdir(parents=True)
        try:
            m.fetch(part)
            check(m.load(part), PROJECT, m.SOURCE["name"])
            shutil.rmtree(folder, ignore_errors=True)
            part.rename(folder)
        except Exception as e:
            shutil.rmtree(part, ignore_errors=True)
            print(f"{m.SOURCE['name']} is nu niet bereikbaar of gaf een fout ({e}). "
                  + ("Ik gebruik de vorige versie." if folder.exists() else "De app werkt verder zonder deze bron."))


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
    complete = usable and not any(s.get("missing") for s in have["sources"])
    if complete and have["built"] == built and not force:
        return built
    fetch_extra(force)
    print(f"Data van {built} verwerken (de eerste keer ongeveer 25 MB) ...", flush=True)
    raw = CACHE / built
    try:
        for name in [f for m in SOURCES if not hasattr(m, "fetch") for f in m.FILES]:
            target = raw / name
            if force or not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                part = target.with_suffix(".deel")
                part.write_bytes(get(name))
                part.rename(target)
        print("Zoekindex maken ...", flush=True)
        calls, projects = build(raw, OUT, built)
    except Exception as e:
        shutil.rmtree(raw, ignore_errors=True)  # een beschadigde download niet hergebruiken
        if usable:
            print(f"Bijwerken is mislukt ({e}). Ik gebruik de data van {have['built']}.")
            return have["built"]
        raise
    for old in CACHE.iterdir():
        if old != raw and re.fullmatch(r"\d{4}-\d\d-\d\d", old.name):
            shutil.rmtree(old, ignore_errors=True)
    print(f"Klaar: {calls} calls, " + ", ".join(f"{n} projecten uit {k}" for k, n in projects.items()) + ".")
    return built


if __name__ == "__main__":
    update(force="--force" in sys.argv[1:])
