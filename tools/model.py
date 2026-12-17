"""Prepare the Vosk English archive. The app never downloads models at runtime."""
import gzip
import hashlib
from pathlib import Path, PurePosixPath
import tarfile
from urllib.request import urlopen
from zipfile import ZipFile

SOURCE = 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip'
SHA256 = '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498'
CACHE = Path('.cache/english.zip')
OUTPUT = Path('desktop/vendor/english-0.15.tar.gz')
CACHE.parent.mkdir(exist_ok=True)
if not CACHE.exists():
    with urlopen(SOURCE, timeout=180) as response:
        raw = response.read(50_000_000)
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise SystemExit('Unexpected English speech archive. No model installed.')
    CACHE.write_bytes(raw)
if hashlib.sha256(CACHE.read_bytes()).hexdigest() != SHA256:
    raise SystemExit('Cached English model failed SHA-256 verification. Remove .cache/english.zip and retry.')
if not OUTPUT.is_file():
    tmp = OUTPUT.with_suffix('.tmp')
    with ZipFile(CACHE) as z, tmp.open('wb') as handle, gzip.GzipFile(
            fileobj=handle, filename='', mode='wb', mtime=0, compresslevel=4) as gz, tarfile.open(
            fileobj=gz, mode='w|', format=tarfile.USTAR_FORMAT) as tar:
        for member in z.infolist():
            src = PurePosixPath(member.filename)
            if src.is_absolute() or '..' in src.parts:
                raise ValueError(src)
            info = tarfile.TarInfo(name=str(PurePosixPath('model', *src.parts[1:])))
            if member.is_dir():
                info.type = tarfile.DIRTYPE
                info.mode = 0o755
                tar.addfile(info)
            else:
                info.size = member.file_size
                with z.open(member) as data:
                    tar.addfile(info, data)
    tmp.replace(OUTPUT)
print('Offline speech model ready.')
