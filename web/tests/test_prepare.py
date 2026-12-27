"""python3 -m unittest discover web/tests"""
import contextlib
import gzip
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import prepare  # noqa: E402

fris = prepare.fris

RAW = json.dumps({"budgetTopicActionMap": {"1": [{"action": "HORIZON-X-01 - RIA", "budgetYearMap": {"2027": "12000000"},
                                                  "expectedGrants": 3, "minContribution": 3e6, "maxContribution": 4e6}]}})


def gz(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(text.encode()))


def soap(total=2, title="Care"):
    """Antwoord zoals FRIS het geeft, met een persoon en een financier die niet mogen meekomen."""
    def txt(tag, en, nl=""):
        return (f'<f:{tag}><f:texts><f:text locale="en">{en}</f:text><f:text locale="nl">{nl}</f:text></f:texts></f:{tag}>')

    def org(name, external):
        return f"<f:organisation><f:external>{external}</f:external>{txt('name', name)}</f:organisation>"
    first = ('<f:project uuid="u1">' + txt("name", title, "Zorg") + txt("projectAbstract", "&lt;p&gt;Better &amp;amp; safer&lt;/p&gt;")
             + "<f:startDate>2024-01-01T00:00:00</f:startDate><f:keywords><f:keyword locale='nl'>Verpleegkunde</f:keyword>"
             "<f:keyword locale='en'>Nursing</f:keyword></f:keywords><f:participants><f:participant><f:person>"
             "<f:lastName>Geheim</f:lastName></f:person><f:assignment>" + org("Research Group", "false")
             + "</f:assignment></f:participant><f:participant>" + org("KU Leuven", "true") + "</f:participant><f:participant>"
             + org("Odisee vzw", "true") + "</f:participant></f:participants><f:projectFunding>" + org("Funder", "true")
             + "</f:projectFunding></f:project>")
    second = '<f:project uuid="u2">' + txt("name", "", "Alleen Nederlands") + "</f:project>"
    return (f'<r xmlns:f="http://fris.ewi.be/"><queryResult total="{total}">{first}{second}</queryResult></r>').encode()


def fake_get(name):
    """Kleine namaakbron met dezelfde bestandsopbouw als de echte."""
    topic = {"identifier": "HORIZON-X-01", "title": "Care", "status_label": "OPEN", "deadlines": ["2099-02-01", "2099-01-01"],
             "type": "HORIZON  RIA", "keywords": ["HORIZON-X-01", "Nursing"], "url": "https://x", "budget_raw": RAW}
    org = "projectID;organisationID;name;activityType;country;organizationURL;role\n" + "".join(
        f"{p};{o};{n};HES;BE;;{r}\n" for p, o, n, r in [
            (1, 10, "Een", "participant"), (1, 10, "Een", "coordinator"), (1, 11, "Twee", "participant"),
            (1, 12, "Drie", "participant"), (2, 10, "Een", "coordinator")])
    return {"manifest.json": b'{"built": "2026-12-21"}',
            "calls/open-calls.json.gz": gzip.compress(json.dumps([topic]).encode()),
            "cordis/organization.csv.gz": gzip.compress(org.encode()),
            "cordis/project.csv.gz": gzip.compress(
                b'id;acronym;title;startDate;endDate;objective;keywords\n1;A;"Nursing; care";2022-01-01;2025-01-01;Text;"a, b"\n'
                b'2;B;Alone;2022-01-01;2025-01-01;Text;\n')}[name]


class Prepare(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        for k, v in {"OUT": self.dir / "data", "CACHE": self.dir / "cache", "get": fake_get}.items():
            p = mock.patch.object(prepare, k, v)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(fris, "request", lambda school: soap())
        p.start()
        self.addCleanup(p.stop)
        out = contextlib.redirect_stdout(io.StringIO())
        out.__enter__()
        self.addCleanup(out.__exit__, None, None, None)

    def read(self, name):
        folder = self.dir / "data"
        if name != "manifest.json":
            folder /= json.loads((folder / "manifest.json").read_text())["path"]
        return json.loads((folder / name).read_text())

    def test_volledige_route(self):
        self.assertEqual(prepare.update(), "2026-12-21")
        call = self.read("calls.json")[0]
        self.assertEqual(call["budget"], {"total": 12.0, "grants": 3, "lo": 3.0, "hi": 4.0})
        self.assertEqual((call["deadlines"], call["keywords"], call["text"]), (["2099-01-01", "2099-02-01"], ["Nursing"], ""))
        d = self.read("cordis/projects.json")
        self.assertEqual([p[2] for p in d["projects"]], ["Nursing; care"])  # project met 1 deelnemer telt niet mee
        self.assertEqual(d["links"], [[1, 2, 4]])  # dubbele rij samengevoegd, eerste is coördinator
        m = self.read("manifest.json")["sources"][1]
        self.assertEqual((m["total"], m["projects"]), (2, 1))

    def test_fris_leest_alleen_wat_nodig_is(self):
        a, b = fris.parse(soap(), "DOSP_HoGent")
        self.assertEqual((a["title"], a["summary"], a["keywords"], a["start"]), ("Care", "Better & safer", ["Nursing"], "2024-01-01"))
        self.assertEqual([o["name"] for o in a["partners"]], ["HOGENT", "KU Leuven", "Odisee"])
        self.assertNotIn("Geheim", json.dumps([a, b]))
        self.assertEqual(b["title"], "Alleen Nederlands")
        with self.assertRaisesRegex(ValueError, "niet alle"):
            fris.parse(soap(total=300), "DOSP_HoGent")

    def test_fris_zelfde_project_telt_een_keer(self):
        p = fris.merge(fris.parse(soap(), "DOSP_HoGent") + fris.parse(soap(), "DOSP_PXL"))
        self.assertEqual(len(p), 2)
        self.assertEqual({o["name"] for o in p[0]["partners"]}, {"HOGENT", "KU Leuven", "Odisee", "Hogeschool PXL"})

    def test_zonder_fris_werkt_de_rest(self):
        with mock.patch.object(fris, "request", mock.Mock(side_effect=OSError("weg"))):
            prepare.update()
        m = self.read("manifest.json")
        self.assertTrue(m["sources"][2]["missing"])
        self.assertTrue(self.read("cordis/projects.json")["projects"])
        prepare.update()  # volgende start: opnieuw proberen
        self.assertNotIn("missing", self.read("manifest.json")["sources"][2])

    def test_ontbrekend_budget_blijft_leeg(self):
        self.assertIsNone(prepare.eu_calls.budget("", "HORIZON-X-01"))
        self.assertIsNone(prepare.eu_calls.budget(RAW, "HORIZON-X-02"))

    def test_zonder_netwerk_blijft_oude_data(self):
        down = mock.Mock(side_effect=OSError("geen netwerk"))
        with mock.patch.object(prepare, "get", down), self.assertRaises(SystemExit):
            prepare.update()
        prepare.update()
        with mock.patch.object(prepare, "get", down):
            self.assertEqual(prepare.update(), "2026-12-21")

    def test_kapotte_download_vervangt_niets(self):
        prepare.update()

        def bad(name):
            return b'{"built": "2026-12-28"}' if name == "manifest.json" else b"kapot"
        with mock.patch.object(prepare, "get", bad):
            self.assertEqual(prepare.update(), "2026-12-21")
        self.assertEqual(self.read("manifest.json")["built"], "2026-12-21")
        self.assertFalse((self.dir / "cache" / "2026-12-28").exists())

    def test_adres_verandert_alleen_met_de_inhoud(self):
        def path():
            prepare.update(force=True)
            return self.read("manifest.json")["path"]
        first = path()
        self.assertEqual(path(), first)
        with mock.patch.object(fris, "request", lambda school: soap(title="Other")):
            self.assertNotEqual(path(), first)
        self.assertEqual(len(list((self.dir / "data").iterdir())), 2)  # alleen manifest en de nieuwste versie

    def test_verkeerd_bronformaat_stopt(self):
        good = prepare.eu_calls.load
        with mock.patch.object(prepare.eu_calls, "load", lambda d: [{**good(d)[0], "budget": "veel"}]), \
                self.assertRaisesRegex(ValueError, "budget"):
            prepare.update()


if __name__ == "__main__":
    unittest.main()
