"""Projecten van de Vlaamse hogescholen uit FRIS, het onderzoeksportaal van de Vlaamse overheid.

De open webservice geeft ook namen en contactgegevens van onderzoekers. Die lezen we niet uit en
bewaren we nergens: het ruwe antwoord blijft in het geheugen, alleen de velden hieronder gaan naar schijf.
"""
import datetime as dt
import gzip
import html
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCE = {"id": "fris", "kind": "projects", "name": "FRIS", "url": "https://www.researchportal.be/nl",
          "min_partners": 1, "optional": True}  # één hogeschool volstaat; valt FRIS uit, dan werkt de rest door
FILES = ["fris.json.gz"]
SERVICE = "https://frisr4.researchportal.be/ws/ProjectServiceFRIS"
PAGE = 2000
# Aanbieders in FRIS met de naam die we tonen.
SCHOOLS = {
    "DOSP_Artevelde": "Arteveldehogeschool", "DOSP_ArtesisPlantijn": "AP Hogeschool Antwerpen",
    "DOSP_Erasmus": "Erasmushogeschool Brussel", "DOSP_HoGent": "HOGENT", "DOSP_HoWVl": "Howest",
    "DOSP_KdG": "Karel de Grote Hogeschool", "DOSP_LSOA": "LUCA School of Arts", "DOSP_Odisee": "Odisee",
    "DOSP_PXL": "Hogeschool PXL", "DOSP_ThomasMore": "Thomas More", "DOSP_UCLL": "UCLL",
    "DOSP_VIVES": "Hogeschool VIVES", "DOSP_Zeevaart": "Hogere Zeevaartschool Antwerpen"}
# Andere schrijfwijzen waarmee hogescholen elkaar als partner invoeren.
ALIASES = {"Odisee vzw": "DOSP_Odisee", "Hogeschool Gent": "DOSP_HoGent", "UC Leuven": "DOSP_UCLL",
           "UC Limburg": "DOSP_UCLL", "VIVES Zuid": "DOSP_VIVES", "VIVES Noord": "DOSP_VIVES",
           "Thomas More Kempen": "DOSP_ThomasMore", "Thomas More Kempen vzw": "DOSP_ThomasMore",
           "Thomas More Mechelen-Antwerpen": "DOSP_ThomasMore", "Thomas More Mechelen-Antwerpen vzw": "DOSP_ThomasMore",
           "PXL": "DOSP_PXL", "Artesis Plantijn Hogeschool Antwerpen": "DOSP_ArtesisPlantijn"}
SCHOOL_KEYS = {re.sub(r"\W+", "", name.lower()): k
               for name, k in [*((v, k) for k, v in SCHOOLS.items()), *ALIASES.items()]}
NS = {"f": "http://fris.ewi.be/"}
TAG = "{http://fris.ewi.be/}"


def request(provider):
    body = ('<e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:f="http://fris.ewi.be/" '
            'xmlns:c="http://fris.ewi.be/criteria"><e:Body><f:getProjects><criteria>'
            f"<c:window><c:pageSize>{PAGE}</c:pageSize><c:pageNumber>0</c:pageNumber><c:orderings/></c:window>"
            f"<c:dataProviders><c:identifier>{provider}</c:identifier></c:dataProviders>"
            "</criteria></f:getProjects></e:Body></e:Envelope>")
    req = urllib.request.Request(SERVICE, body.encode(), {"Content-Type": "text/xml; charset=utf-8",
                                                          "SOAPAction": '""', "User-Agent": "consortiumzoeker"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def clean(text):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(text or ""))).replace("\xa0", " ").strip()


def text(el, path):
    """Engelse tekst, of Nederlandse als er geen Engelse is."""
    found = {t.get("locale"): clean(t.text) for t in el.findall(f"{path}/f:texts/f:text", NS)}
    return found.get("en") or found.get("nl") or ""


def parse(xml, provider):
    root = ET.fromstring(xml)
    result = next(root.iter("queryResult"))
    out = {}
    for p in result.findall("f:project", NS):
        school = {"id": provider, "name": SCHOOLS[provider], "country": "BE", "kind": "HES", "url": "", "coordinator": False}
        partners = {provider: school}
        # Alleen deelnemers. Onder projectFunding staan financiers zoals de Vlaamse overheid.
        for o in [o for part in ("participants", "projectOrganisations") for el in p.findall(f"f:{part}", NS)
                  for o in el.iter(f"{TAG}organisation")]:
            name = text(o, "f:name")
            # Interne diensten en onderzoeksgroepen horen bij de hogeschool zelf.
            if o.findtext("f:external", "", NS) == "true" and name:
                key = re.sub(r"\W+", "", name.lower())
                if key in SCHOOL_KEYS:  # een andere hogeschool uit de lijst
                    other = SCHOOL_KEYS[key]
                    partners.setdefault(other, {**school, "id": other, "name": SCHOOLS[other]})
                else:
                    partners.setdefault("x:" + key, {**school, "id": "x:" + key, "name": name, "country": "", "kind": ""})
        words = [(k.get("locale"), clean(k.text)) for k in p.findall("f:keywords/f:keyword", NS)]
        title = text(p, "f:name")
        acronym = clean(p.findtext("f:acronym", "", NS))
        if re.search(r"\d{4,}", acronym):  # een interne dossiercode, geen acroniem
            acronym = ""
        if title:
            out[p.get("uuid")] = {
                "id": p.get("uuid"), "acronym": acronym, "title": title,
                "summary": text(p, "f:projectAbstract"),
                "keywords": sorted({w for loc, w in words if w and loc == "en"} or {w for _, w in words if w}),
                "start": p.findtext("f:startDate", "", NS)[:10], "end": p.findtext("f:endDate", "", NS)[:10],
                "url": clean(p.findtext("f:homepage", "", NS)), "partners": list(partners.values())}
    if len(result.findall("f:project", NS)) != int(result.get("total")):
        # Bladeren werkt niet in deze webservice (elke pagina is gelijk), dus alles moet in één antwoord zitten.
        raise ValueError(f"FRIS gaf niet alle projecten van {provider}")
    return list(out.values())


def merge(projects):
    """Hetzelfde project kan door meer dan één hogeschool ingevoerd zijn: zelfde titel en startjaar is één project."""
    found = {}
    for p in projects:
        same = found.setdefault((re.sub(r"\W+", "", p["title"].lower()), p["start"][:4]), p)
        if same is not p:
            have = {o["id"] for o in same["partners"]}
            same["partners"] += [o for o in p["partners"] if o["id"] not in have]
            same["url"] = same["url"] or p["url"]
    return list(found.values())


def fetch(folder):
    with ThreadPoolExecutor(3) as pool:
        lists = list(pool.map(lambda s: parse(request(s), s), SCHOOLS))
    data = {"built": dt.date.today().isoformat(), "projects": merge([p for x in lists for p in x])}
    with gzip.open(Path(folder) / FILES[0], "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


def read(folder):
    with gzip.open(Path(folder) / FILES[0], "rt", encoding="utf-8") as f:
        return json.load(f)


def built(folder):
    return read(folder)["built"]


def load(folder):
    return read(folder)["projects"]
