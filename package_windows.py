"""Package the built editor with the official Electron 45.7.0 win32-x64 distribution."""
import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
archive, output = map(Path, sys.argv[1:3])
expected = '911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82'
if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
    raise SystemExit('Expected the official electron-v45.7.0-win32-x64.zip')
notices = []
for name in ['ag-psd', 'base64-js', 'pako', 'lucide', 'pdfjs-dist']:
    folder = root / 'node_modules' / name
    version = json.loads((folder / 'package.json').read_text())['version']
    notices.append(f'{name} {version}\n' + (folder / 'LICENSE').read_text())
notices.append('Paper.js 0.12.18\n' + (root / 'node_modules/paper/LICENSE.txt').read_text())
pdf = root / 'node_modules/pdfjs-dist'
for assets in ['cmaps', 'standard_fonts', 'wasm']:
    for license_file in sorted((pdf / assets).glob('LICENSE*')):
        notices.append(f'{license_file.relative_to(pdf)}\n' + license_file.read_text())
notices.extend([
    (root / 'node_modules/pako/lib/zlib/README').read_text(),
    'ag-psd/jpeg.ts Copyright 2011 notmasteryet, licensed under Apache-2.0',
    Path('/usr/share/common-licenses/Apache-2.0').read_text(),
    'Electron 45.7.0 (https://github.com/electron/electron/tree/v45.7.0) / Chromium 156.0.8078.129',
    'FFmpeg (unmodified Electron ffmpeg.dll, dynamically linked) is licensed under LGPL 2.1 or later. '
    'Users may replace the library with a compatible build and reverse engineer to debug modifications. '
    'Upstream Chromium FFmpeg revision: https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f',
    Path('/usr/share/common-licenses/LGPL-2.1').read_text(),
])
prefix = 'Framecut/'
bundle = prefix + 'resources/app/'
with ZipFile(archive) as runtime, ZipFile(output, 'w', ZIP_DEFLATED, compresslevel=5) as release:
    for name in runtime.namelist():
        if name == 'resources/default_app.asar':
            continue
        target = 'Framecut.exe' if name == 'electron.exe' else name
        release.writestr(prefix + target, runtime.read(name))
    release.writestr(prefix + 'THIRD-PARTY-NOTICES.txt', '\n\n'.join(notices))
    release.writestr(bundle + 'package.json', json.dumps(dict(name='framecut', productName='Framecut', version='0.6.0', main='desktop.cjs')))
    for asset in ['desktop.cjs', 'preload.cjs', 'framecut.png']:
        release.write(root / asset, bundle + asset)
    release.write(root / 'dist/index.html', bundle + 'index.html')
with ZipFile(output) as built:
    if built.testzip() or built.read(bundle + 'index.html') != (root / 'dist/index.html').read_bytes():
        raise SystemExit('Invalid archive')
print(output, output.stat().st_size)
