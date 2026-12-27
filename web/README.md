# Consortiumzoeker

Webapp waarmee je open en aangekondigde Horizon Europe-calls vindt, met organisaties die al rond hetzelfde onderwerp samenwerkten. Testversie, geen officiële dienst van Odisee.

## Lokaal starten

Je hebt alleen Python 3.9 of nieuwer nodig. In de hoofdmap van dit project:

```bash
python3 web/start.py
```

De eerste keer haalt de app ongeveer 25 MB data op. Daarna opent je browser vanzelf. Bij elke start kijkt de app of er nieuwere data is. Zonder internet gebruikt ze de vorige. Stoppen doe je met Ctrl+C.

## Updates van het origineel binnenhalen

```bash
git switch webapp
git fetch upstream
git merge upstream/main
python3 -m unittest discover web/tests
node --test web/tests/search.test.js
```

Slagen de tests, dan werkt de app nog samen met de nieuwe versie. Onze code staat alleen in `web/`, `sources/` en `.claude/settings.json`, dus conflicten zijn zeldzaam. Een pull request maak je altijd naar je eigen fork, nooit naar het origineel.

## Alles opnieuw opzetten na een crash

```bash
git clone https://github.com/thomasvdbossche/consortium-finder-odisee.git
cd consortium-finder-odisee
git remote add upstream https://github.com/madsberggreen/Horizon-Europe-Consortium-Finder.git
gh repo set-default thomasvdbossche/consortium-finder-odisee
git switch webapp
python3 web/start.py
```

Dit werkt pas als de branch `webapp` naar GitHub gepusht is. Stel op een nieuw toestel ook je naam en je anonieme GitHub-adres in met `git config user.name` en `git config user.email`.

Loopt alleen de data fout, maak ze dan opnieuw met `python3 web/prepare.py --force`. De mappen `web/data/` en `web/.cache/` mag je altijd wissen. Je bewaarde selectie staat in je browser, niet in dit project.

## Hoe het werkt

| Bestand | Taak |
|---|---|
| `../sources/` | één module per databron, zie de README daar |
| `prepare.py` | haalt de data op en maakt de zoekindex in `web/data/` |
| `start.py` | werkt de data bij en toont de app op je eigen computer |
| `search.js` | zoeklogica in de browser |
| `app.js`, `app.css`, `export.js` | schermen, stijl en CSV-export |
| `termen.json` | Nederlandse woorden met hun Engelse zoektermen |
| `themas.json` | de vijf thema's op het startscherm |

`termen.json` en `themas.json` kun je zelf aanpassen. Bewaar en laad de pagina opnieuw.

Zoekregels:

- Een term van meerdere woorden moet als woordgroep voorkomen. Enkelvoud en meervoud tellen als hetzelfde woord.
- Meerdere termen verruimen de zoekopdracht: één ervan volstaat.
- Voor partners tellen projecten met minstens drie deelnemers en de term in titel of trefwoorden. Met "Zoek ruimer" telt ook de samenvatting.
- Zoekterm en filters staan achter de `#` in het webadres. Dat deel stuurt een browser niet naar de server.

## Bronnen en licentie

Gebouwd op [Horizon Europe Consortium Finder](https://github.com/madsberggreen/Horizon-Europe-Consortium-Finder) van Mads Lykke Berggreen, MIT-licentie, zie [LICENSE](../LICENSE). Data: EU Funding & Tenders Portal en CORDIS, © Europese Unie. Lettertype: Source Sans 3 (SIL OFL 1.1, zie `fonts/`). Iconen: Lucide (ISC).
