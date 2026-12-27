# Afspraken voor de webapp

Deze afspraken gelden voor `web/` en `sources/`. De CLAUDE.md in de hoofdmap is van de oorspronkelijke auteur en blijft ongewijzigd.

## Werkwijze
- Antwoord in het Nederlands. Werk in kleine stappen op de branch `webapp`.
- Vraag eerst akkoord voor je pusht, een pull request opent, iets online zet of een betalende dienst gebruikt.
- Vermeld geen AI-hulpmiddel als auteur of co-auteur in commits, pull requests of reacties.
- Pull requests gaan naar de fork (`origin`), nooit naar `upstream`.
- Wijzig bestanden van het origineel alleen na akkoord, zodat updates samen te voegen blijven.

## Inhoud
- Verzin of vul nooit gegevens aan. Ontbreekt iets, toon dat dan.
- Toon altijd bron en datum. Verberg calls waarvan elke deadline voorbij is.
- Toon waarom iets gevonden is. Noem dat geen score of slaagkans.
- Interface in helder Nederlands, zonder gedachtestreepjes, retorische vragen of reclametaal. Officiële titels blijven Engels.

## Stijl
- Kleuren zijn tokens bovenaan `app.css`. Amber hoogstens één keer per scherm en nooit als tekst op licht.
- Lettertype Source Sans 3, lokaal. Iconen uit Lucide in `icons.svg`, geen emoji.
- De ring staat alleen op het startscherm. Geen Odisee-logo zonder akkoord van MarCom.
- WCAG 2.2 AA, aanraakdoelen minstens 44 px op gsm, lopende tekst minstens 16 px.

## Techniek
- Geen framework en geen npm-pakketten. Python: alleen de standaardbibliotheek.
- Data, sleutels en persoonsgegevens komen nooit in Git: de fork is publiek.
- Tekst uit de data gaat via `h()` in de pagina, nooit via `innerHTML`.
- Tel projecten uit CORDIS en FRIS nooit samen. Lees uit FRIS geen gegevens van personen uit.
- Verander je het formaat van `web/data/`, verhoog dan `VERSION` in `prepare.py`.
- Tests: `python3 -m unittest discover web/tests` en `node --test web/tests/search.test.js web/tests/proxy.test.js`.
- Online bestanden staan in de lijst `PUBLIC` in `build.py`. Het wachtwoord staat alleen in `APP_WACHTWOORD` bij Vercel.
