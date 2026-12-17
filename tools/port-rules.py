"""Optional audit helper: regenerate the committed GPL rules from pinned upstream."""
import json, re, sys, subprocess
from pathlib import Path
revision='72f0b57494a87af5ddb699ee44ff2af1a16697eb'
src=subprocess.check_output(['git','-C',sys.argv[1],'show',revision+':Sources/Vorssaint/Core/URLCleaning.swift'],text=True)
terms = lambda block: re.findall(r'"([^"]+)"',block)
common=terms(src.split('trackedParameters: Set<String> = [')[1].split(']')[0])
hosts_block=src.split('hostParameters: [String: Set<String>] = [')[1].split('\n    ]')[0]
hosts={key:terms(values) for key,values in re.findall(r'"([^"]+)": \[([^\]]+)\]',hosts_block)}
assert 'youtube.com' in hosts and 'gclid' in common
Path('desktop/query-rules.mjs').write_text(
    '// SPDX-License-Identifier: GPL-3.0-or-later\n// Copyright (C) 2026 Vorssaint\n'
    '// Ported to JS 2026-12-17 from URLCleaning.swift @ '+revision+'.\n'
    'export const globalRules = '+json.dumps(common,indent=2)+';\n'
    'export const hostRules = '+json.dumps(hosts,indent=2)+';\n')

