"""Generate portable ZIP bundles, preserving macOS executable bits and symlinks."""
import os
import stat
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

folder = Path(sys.argv[1]).resolve()
destination = Path(sys.argv[2]).resolve()
prefix = Path() if (folder / 'Cuebar.app').is_dir() else Path('Cuebar')
with ZipFile(destination, 'w', ZIP_DEFLATED, compresslevel=5) as archive:
    for base, dirs, files in os.walk(folder, followlinks=False):
        for name in sorted(dirs+files):
            f = Path(base) / name
            item = (prefix/f.relative_to(folder)).as_posix()
            if f.is_symlink():
                info=ZipInfo(item)
                info.create_system=3
                info.external_attr=(stat.S_IFLNK|0o777)<<16
                archive.writestr(info,os.readlink(f))
            elif f.is_file():
                archive.write(f,item)
            elif f.is_dir():
                archive.write(f,item+'/')
with ZipFile(destination) as archive:
    bad=archive.testzip()
    if bad:
        raise RuntimeError('Corrupt entry: '+bad)
    launch = 'Cuebar.app/Contents/MacOS/Cuebar' if not prefix.parts else (
        'Cuebar/Cuebar.exe' if (folder/'Cuebar.exe').exists() else 'Cuebar/Cuebar')
    assert launch in archive.namelist()
    assert any(p.endswith('/app/vendor/english-0.15.tar.gz') for p in archive.namelist())
    assert any(p.endswith('/app/NOTICE/COPYING') for p in archive.namelist())
    print('Archive verified:',destination.name)

