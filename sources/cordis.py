"""Horizon Europe-projecten en hun deelnemers, uit de wekelijkse kopie van CORDIS.

Zelfde bestanden en koppeling (projectID) als analyse_cordis.py van het origineel. Dat script is niet
los te importeren: de logica zit in main() en heeft pandas nodig. Verschil: organisaties worden
gegroepeerd op hun officiële nummer in plaats van op naam.
"""
import csv
import gzip
from collections import defaultdict
from pathlib import Path

SOURCE = {"id": "cordis", "kind": "projects", "name": "CORDIS", "url": "https://cordis.europa.eu/",
          "project_url": "https://cordis.europa.eu/project/id/{id}",
          "min_partners": 3}  # zoals in analyse_cordis.py: vanaf drie deelnemers is het een consortium
FILES = ["cordis/project.csv.gz", "cordis/organization.csv.gz"]


def rows(path):
    csv.field_size_limit(2**31 - 1)
    with gzip.open(path, "rt", encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f, delimiter=";")


def load(data_dir):
    partners = defaultdict(dict)  # per project: organisationID -> deelnemer
    for o in rows(Path(data_dir) / FILES[1]):
        p = partners[o["projectID"]].setdefault(o["organisationID"], {
            "id": o["organisationID"], "name": o["name"].strip(), "country": o["country"],
            "kind": o["activityType"], "url": o["organizationURL"].strip(), "coordinator": False})
        p["coordinator"] |= o["role"] == "coordinator"
    return [{
        "id": p["id"], "acronym": p["acronym"].strip(), "title": p["title"].strip(),
        "summary": p["objective"], "keywords": [k.strip() for k in p["keywords"].split(",") if k.strip()],
        "url": "", "start": p["startDate"], "end": p["endDate"], "partners": list(partners[p["id"]].values()),
    } for p in rows(Path(data_dir) / FILES[0])]
