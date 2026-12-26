"""Read the local Elite Force II archives and serve a single offline WebGL viewer."""
import argparse
import json
import re
import struct
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
DEFAULT = Path(r'C:\Program Files (x86)\GOG Galaxy\Games\Star Trek Elite Force II\base')
LEVEL = 'maps/m2l1-sfa.bsp'


def vector(s):
    return list(map(float, s.split()))


def entities(text):
    return [dict(re.findall(r'"([^"]+)"\s*"([^"]*)"', block))
            for block in re.findall(r'\{[^{}]*\}', text.decode('latin1'))]


def lights(ents):
    targets = {e['targetname']: vector(e['origin']) for e in ents
               if 'targetname' in e and 'origin' in e}
    result = []
    for i, e in enumerate(ents):
        if e.get('classname') != 'light':
            continue
        flags = int(float(e.get('spawnflags', 0)))
        target = targets.get(e.get('target'))
        kind = 'Sun' if flags & 8 else 'Spot' if target else 'Point'
        group = 'World only' if flags & 2 else 'Entity only' if flags & 64 else 'Shared'
        result.append(dict(id=len(result)+1, entity=i, raw=e, pos=vector(e['origin']),
                           rgb=vector(e.get('_color', '1 1 1')), target=target,
                           kind=kind, group=group))
    return result


def package(base):
    # Only data referenced by the Academy map is served. No disk cache.
    with ZipFile(base / 'pak10.pk3') as z:
        bsp = z.read(LEVEL)
    if bsp[:8] != b'EF2!\x14\x00\x00\x00':
        raise ValueError('Expected EF2 BSP version 20')

    def lump(i):
        start, size = struct.unpack_from('<II', bsp, 12+8*i)
        return bsp[start:start+size]

    ents = entities(lump(16))
    shaders = [s.rstrip(b'\0').split(b'\0')[0].decode('ascii')
               for s, in struct.iter_unpack('<64s12x', lump(0))]
    models = list(struct.iter_unpack('<6f4i', lump(15)))
    ranges = [(*models[0][6:8], [0, 0, 0])]
    for e in ents:
        model = e.get('model', '')
        if model.startswith('*') and e.get('classname') in ('func_door', 'script_object'):
            ranges.append((*models[int(model[1:])][6:8], vector(e.get('origin', '0 0 0'))))

    aliases = {'textures/starfleet/courtyard_blend1': 'textures/starfleet/sfgrass2',
               'textures/enterprise/halllight02lit': 'textures/enterprise/halllight02',
               'textures/enterprise/jtubefloor02_alpha': 'textures/enterprise/jtubefloor02'}
    buffers = bytearray()
    parts = {}

    def append(name, data):
        parts[name] = [len(buffers), len(data)]
        buffers.extend(data)
        buffers.extend(bytes(-len(data) % 4))

    for i in (2, 5, 6, 7):
        append(str(i), lump(i))
    wanted = {aliases.get(t, t)+'.dds': t for t in set(shaders)
              if not t.startswith('textures/common/') or t.endswith('/black')}
    for pak in ('pak15.pk3', 'pak16.pk3', 'pak20.pk3'):
        with ZipFile(base / pak) as z:
            for path in sorted(set(z.namelist()) & wanted.keys()):
                append(wanted[path], z.read(path))
    info = dict(shaders=shaders, ranges=ranges, lights=lights(ents), parts=parts)
    header = json.dumps(info, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    return struct.pack('<I', len(header)) + header + buffers


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        route = self.path.split('?')[0]
        if self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}':
            return self.send_error(403)
        if route == '/academy':
            data, mime = self.server.data, 'application/octet-stream'
        elif route in ('/', '/index.html', '/viewer.js', '/style.css', '/render.js'):
            path = ROOT / ('index.html' if route == '/' else route[1:])
            mime = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'}[path.suffix]
            data = path.read_bytes()
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.end_headers()
        self.wfile.write(data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', type=Path, default=DEFAULT)
    parser.add_argument('--port', type=int, default=0)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    data = package(args.base)
    with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
        server.data = data
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'Starfleet Academy   {url}   Ctrl+C to stop', flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
