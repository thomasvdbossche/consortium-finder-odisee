#!/usr/bin/env python3
"""Start de app lokaal: python3 web/start.py   (stoppen met Ctrl+C)"""
import http.server
import sys
import threading
import webbrowser
from functools import partial

import prepare


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_head(self):
        path = self.translate_path(self.path)
        if "/." in path[len(self.directory):] or path.endswith(".py"):  # cache en scripts niet tonen
            self.send_error(404)
            return None
        return super().send_head()

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128  # standaard 5: te weinig als een browser veel bestanden tegelijk vraagt


def main():
    if sys.version_info < (3, 9):
        raise SystemExit("Python 3.9 of nieuwer is nodig.")
    built = prepare.update()
    for port in range(8420, 8430):
        try:
            server = Server(("127.0.0.1", port), partial(Handler, directory=str(prepare.WEB)))
            break
        except OSError:
            continue
    else:
        raise SystemExit("Poort 8420 tot 8429 zijn bezet. Sluit een ander venster van de app.")
    url = f"http://localhost:{port}/"
    print(f"De app draait op {url} met data van {built}. Stoppen: Ctrl+C")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.4, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nGestopt.")


if __name__ == "__main__":
    main()
