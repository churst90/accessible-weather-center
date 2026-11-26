"""Tally Vocal Local flags per product across the IntelliStar 1 configs.

Usage: python3 -I docs/reference/vocal-local-tally.py <unzipped>/I1-Configs
activeVocalCue = the spoken product title; activeVocal = the data read aloud.
Weatherscan configs are skipped here (none ever sets activeVocal). See
docs/reference/vocal-local.md.
"""
import os, re, sys, collections
root = sys.argv[1]
setre = re.compile(r"dsm\.set\('Config\.\d+\.([A-Za-z0-9_]+)'")
cnt = collections.Counter(); cue = collections.Counter(); voc = collections.Counter(); files = 0
by_year = collections.defaultdict(lambda: collections.Counter())
for dp, _, fs in os.walk(root):
    if 'Wxscan' in dp: continue
    for f in fs:
        if not f.endswith('.py') or f == 'main.py': continue
        files += 1
        yr = next((p for p in dp.split(os.sep) if re.fullmatch(r'20\d\d', p)), '?')
        block = []
        with open(os.path.join(dp, f), 'rb') as fh:
            for raw in fh:
                line = raw.decode('latin-1').strip()
                if line.startswith('d = twc.Data()'): block = []
                elif line.startswith('d.active'): block.append(line)
                else:
                    m = setre.search(line)
                    if m:
                        p = m.group(1); cnt[p] += 1
                        c = 'd.activeVocalCue = 1' in block; v = 'd.activeVocal = 1' in block
                        cue[p] += c; voc[p] += v
                        by_year[(p, yr)]['n'] += 1; by_year[(p, yr)]['v'] += v; by_year[(p, yr)]['c'] += c
                        block = []
print('files', files)
print(f"{'product':40} {'n':>6} {'cue%':>5} {'vocal%':>6}")
for p, n in cnt.most_common():
    if cue[p] or voc[p]: print(f"{p:40} {n:6} {100*cue[p]//n:5} {100*voc[p]//n:6}")
print('\n-- by year (vocal%/cue%) for narrated products')
prods = [p for p in cnt if voc[p] or cue[p]]
years = sorted({y for (_, y) in by_year})
print(f"{'product':34}" + ''.join(f"{y:>12}" for y in years))
for p in sorted(prods, key=lambda p: -cnt[p]):
    row = ''
    for y in years:
        b = by_year.get((p, y))
        row += f"{(str(100*b['v']//b['n'])+'/'+str(100*b['c']//b['n'])+' n'+str(b['n'])) if b and b['n'] else '-':>12}"
    print(f"{p:34}{row}")
