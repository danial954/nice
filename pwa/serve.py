"""Serves the PWA to phones on the same Wi-Fi:  py pwa/serve.py [port]"""
import functools
import http.server
import os
import sys

Handler = http.server.SimpleHTTPRequestHandler
Handler.extensions_map.update({".js": "text/javascript", ".mjs": "text/javascript", ".webmanifest": "application/manifest+json"})
root = os.path.dirname(os.path.abspath(__file__))
http.server.ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 8000),
                                functools.partial(Handler, directory=root)).serve_forever()
