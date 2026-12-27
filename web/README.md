# Consortiumzoeker

Webapp waarmee je open en aangekondigde Horizon Europe-calls vindt, met organisaties die al rond hetzelfde onderwerp samenwerkten en projecten van de 13 Vlaamse hogescholen. Testversie, geen officiële dienst van Odisee.

## Lokaal starten

Je hebt alleen Python 3.9 of nieuwer nodig. In de hoofdmap van dit project:

```bash
python3 web/start.py
```

De eerste keer haalt de app de data op. Dat duurt ongeveer een minuut. Daarna opent je browser vanzelf. Bij elke start kijkt de app of er nieuwere data is. Zonder internet gebruikt ze de vorige. FRIS wordt hoogstens één keer per week opnieuw opgehaald, samen met nieuwe EU-data. Stoppen doe je met Ctrl+C.

## Updates van het origineel binnenhalen

```bash
git switch webapp
git fetch upstream
git merge upstream/main
python3 -m unittest discover web/tests
node --test web/tests/search.test.js web/tests/proxy.test.js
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

## Online zetten op Vercel

Alles staat klaar, er is nog niets online gezet. Je hebt een Vercel-project nodig dat gekoppeld is aan je fork.

1. Push de branch `webapp` naar je fork.
2. Kies in Vercel **Add New, Project** en importeer `consortium-finder-odisee`.
3. Zet **Root Directory** op `web`. Laat de optie aan om bestanden buiten die map mee te nemen.
4. Voeg bij **Environment Variables** `APP_WACHTWOORD` toe, met minstens 12 tekens. Kies een nieuw wachtwoord dat je nergens anders gebruikt. Zonder die variabele blijft de site dicht.
5. Start de eerste deployment. Zet daarna bij de productie-omgeving de branch op `webapp`, zolang die niet in `main` zit, en bouw opnieuw.
6. Open de site in een privévenster. Je moet eerst het wachtwoord krijgen.

Goed om te weten:

- Het wachtwoord geldt voor alle bestanden, ook voor de data. Een toestel blijft 30 dagen aangemeld. Een nieuw wachtwoord en een nieuwe deployment melden iedereen af.
- Deel het vaste productieadres. Voorbeeldversies (previews) vragen standaard ook een Vercel-account.
- De data wordt opgehaald tijdens de bouw. Kies wekelijks **Redeploy** om ze te vernieuwen. Vergeet je dat, dan waarschuwt de app na twee weken. Verlopen calls verdwijnen altijd vanzelf.
- Het gratis Hobby-plan is alleen voor persoonlijk of niet-commercieel gebruik. Volgens de voorwaarden mag Vercel de inhoud bij dat plan ook gebruiken om AI-modellen te trainen. Bespreek met Odisee of dat past, of kies een betaald plan.
- Bij Vercel komen wel gewone toegangslogs terecht, zoals IP-adres en opgevraagd bestand. De zoekopdracht achter de `#` zit daar niet in. Het nummer van het geladen indexbestand geeft hoogstens een ruwe aanwijzing.

## Hoe het werkt

| Bestand | Taak |
|---|---|
| `../sources/` | één module per databron, zie de README daar |
| `prepare.py` | haalt de data op en maakt de zoekindex in `web/data/` |
| `start.py` | werkt de data bij en toont de app op je eigen computer |
| `search.js` | zoeklogica in de browser |
| `app.js`, `app.css`, `export.js` | schermen, stijl en CSV-export |
| `vercel.json`, `build.py`, `proxy.js` | instellingen, bouw en gedeeld wachtwoord voor Vercel |
| `termen.json` | Nederlandse woorden met hun Engelse zoektermen |
| `themas.json` | de vijf thema's op het startscherm |

`termen.json` en `themas.json` kun je zelf aanpassen. Bewaar en laad de pagina opnieuw.

Zoekregels:

- Een term van meerdere woorden moet als woordgroep voorkomen. Enkelvoud en meervoud tellen als hetzelfde woord.
- Meerdere termen verruimen de zoekopdracht: één ervan volstaat.
- Voor partners tellen projecten met minstens drie deelnemers en de term in titel of trefwoorden. Met "Zoek ruimer" telt ook de samenvatting.
- Vlaamse hogescholen staan apart. Daar telt elk project mee, ook zonder partners. Een project dat meerdere hogescholen met dezelfde titel en hetzelfde startjaar invoerden, telt één keer.
- Elke dataversie heeft een eigen map in `web/data/`. Staat de app nog open terwijl de data vernieuwt, dan vraagt ze om de pagina opnieuw te laden.
- Zoekterm en filters staan achter de `#` in het webadres. Dat deel stuurt een browser niet naar de server.

## FRIS

[fris.py](../sources/fris.py) leest de open webservice van FRIS per hogeschool. Goed om te weten:

- Bladeren werkt daar niet: elke pagina geeft dezelfde projecten. We vragen daarom alles van een hogeschool in één keer en controleren of het aantal klopt.
- Het antwoord bevat namen en contactgegevens van onderzoekers. Die worden niet uitgelezen en komen niet op schijf.
- Is FRIS niet bereikbaar, dan blijft de vorige versie in gebruik. Is er nog geen, dan werkt de app zonder dat onderdeel en probeert ze het bij de volgende start opnieuw.
- Een nieuwe schrijfwijze van een hogeschool voeg je toe bij `ALIASES`.

## Bronnen en licentie

Gebouwd op [Horizon Europe Consortium Finder](https://github.com/madsberggreen/Horizon-Europe-Consortium-Finder) van Mads Lykke Berggreen, MIT-licentie, zie [LICENSE](../LICENSE). Data: EU Funding & Tenders Portal en CORDIS, © Europese Unie, en FRIS, Vlaamse overheid. Lettertype: Source Sans 3 (SIL OFL 1.1, zie `fonts/`). Iconen: Lucide (ISC).
