"""Serves the AutoFill test page: serve.py CERTIFICATE KEY [PORT]"""
import functools, http.server, pathlib, ssl, sys

context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(sys.argv[1], sys.argv[2])
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=pathlib.Path(__file__).parent)
server = http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[3]) if len(sys.argv) > 3 else 35392), handler)
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
