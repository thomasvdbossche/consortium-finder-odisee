# Databronnen

Elke bron is één Python-module in deze map. `web/prepare.py` leest ze en maakt er de zoekindex van.

Een module heeft:

- `SOURCE`: `id`, `name`, `url` en `kind` (`calls` of `projects`), voor projecten ook `min_partners` en eventueel `project_url` met `{id}`
- `FILES`: de bestanden die ze nodig heeft, relatief aan de datamap
- `load(data_dir)`: geeft een lijst in het formaat hieronder

Haalt een bron haar gegevens zelf op, geef ze dan ook `fetch(map)` en `built(map)`, zoals `fris.py`. Persoonsgegevens laat je weg voor er iets naar schijf gaat.

Ontbreekt een gegeven in de bron, geef dan een lege waarde (`""`, `[]` of `None`). Vul nooit iets aan.

## Call

| Veld | Inhoud |
|---|---|
| `id`, `title`, `url`, `text`, `type`, `group` | tekst |
| `status` | `OPEN` of `FORTHCOMING` |
| `deadlines` | datums `JJJJ-MM-DD`, oplopend |
| `opening` | datum of `""` |
| `keywords` | lijst van teksten |
| `budget` | `None` of `{"total", "grants", "lo", "hi"}`, bedragen in miljoen euro |

## Project

| Veld | Inhoud |
|---|---|
| `id`, `acronym`, `title`, `summary` | tekst |
| `url` | webadres van het project of `""` |
| `start`, `end` | datum of `""` |
| `keywords` | lijst van teksten |
| `partners` | lijst van `{"id", "name", "country", "kind", "url", "coordinator"}` |

Een nieuwe bron voeg je toe aan `SOURCES` in `web/prepare.py`. Dat script controleert het formaat.
