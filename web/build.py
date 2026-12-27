#!/usr/bin/env python3
"""Maakt web/dist/ voor Vercel: alleen de app en de data, geen scripts of tests."""
import shutil

import prepare

PUBLIC = ["index.html", "app.css", "app.js", "search.js", "export.js", "icons.svg", "themas.json", "termen.json",
          "fonts", "data"]


def main():
    built = prepare.update()  # mislukt dit, dan stopt de bouw en blijft de vorige versie online
    dist = prepare.WEB / "dist"
    shutil.rmtree(dist, ignore_errors=True)
    dist.mkdir()
    for name in PUBLIC:
        src = prepare.WEB / name
        (shutil.copytree if src.is_dir() else shutil.copy2)(src, dist / name)
    shutil.copy2(prepare.WEB.parent / "LICENSE", dist / "LICENSE.txt")
    print(f"dist/ is klaar met data van {built}.")


if __name__ == "__main__":
    main()
