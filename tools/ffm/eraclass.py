#!/usr/bin/env python3
"""Facade family per ALKIS building (Frankfurt 2), offline step after the era*.mjs workflow runs.

Evidence per building
  photo  : street-photo crops of exactly this building (Mapillary, SfM pose) -> CLIP ViT-B/16 + ViT-L/14 embeddings
           -> logistic regression trained on hand-labelled crops (tools/ffm/era-truth-*.json), incl. a "no facade" class
  zensus : Zensus 2022 construction decades of the building's 100 m cell (buildings with living space)
  shape  : LoD2 roof pitch, height, footprint length, ALKIS use
  nearby : photo results of buildings within 35 m (same street row is usually one era) for buildings without a photo

usage: python3 tools/ffm/eraclass.py <out facade.json> <dir1> [<dir2> ...]   (dirs = downloaded ffm-era-* branches)
"""
import gzip, json, sys
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression

HERE = Path(__file__).parent
FAMS = list('ABCDEFGHKX')
CL = FAMS + ['-']
J = CL.index('-')
MODELS = ['clip-vit-base-patch16', 'clip-vit-large-patch14']

out_path, dirs = sys.argv[1], sys.argv[2:]


def load(d):
    D = json.load(open(f'{d}/era-data.json'))
    X = []
    for m in MODELS:
        dim = json.load(open(f'{d}/text-{m}.json'))['dim']
        e = np.frombuffer(gzip.decompress(open(f'{d}/img-{m}.bin', 'rb').read()), dtype=np.float32).reshape(-1, dim).copy()
        X.append(e / (np.linalg.norm(e, axis=1, keepdims=True) + 1e-9))
    return D, np.hstack(X)


parts = [(Path(d).name, *load(d)) for d in dirs]

# ------------------------------------------------------------ training set: hand labels per run directory
Xtr, ytr, gtr = [], [], []
for name, D, X in parts:
    for f in HERE.glob('era-truth-*.json'):
        key = f.stem.replace('era-truth-', '')
        if key not in name:
            continue
        for ci, lab in json.load(open(f)).items():
            Xtr.append(X[int(ci)]); ytr.append(CL.index(lab)); gtr.append(f'{name}:{D["crops"][int(ci)][0]}')
Xtr, ytr, gtr = np.array(Xtr), np.array(ytr), np.array(gtr)
print('training crops:', len(ytr), dict(Counter(CL[v] for v in ytr)))

# grouped 5-fold CV (crops of one building stay together)
ug = np.unique(gtr); rng = np.random.default_rng(3); fold = dict(zip(ug, rng.integers(0, 5, len(ug))))
f = np.array([fold[x] for x in gtr]); pf = np.zeros(len(ytr), int)
for k in range(5):
    tr, te = f != k, f == k
    c = LogisticRegression(C=64, max_iter=6000, class_weight='balanced').fit(Xtr[tr], ytr[tr])
    s = np.full((te.sum(), len(CL)), -1e9); s[:, c.classes_] = c.decision_function(Xtr[te]); s[:, J] = -1e9
    pf[te] = s.argmax(1)
fac = ytr != J
print(f'cross-validated crop accuracy (facade crops): {(pf[fac] == ytr[fac]).mean():.2f}')
print('most common confusions:', Counter(f'{CL[a]}>{CL[b]}' for a, b in zip(ytr[fac], pf[fac]) if a != b).most_common(10))
clf = LogisticRegression(C=64, max_iter=6000, class_weight='balanced').fit(Xtr, ytr)


def proba(X):
    p = np.zeros((len(X), len(CL)))
    p[:, clf.classes_] = clf.predict_proba(X)
    return p


# ------------------------------------------------------------ priors
ERA2FAM = [  # Zensus era bins: <1919, 1919-48, 1949-59, 1960-79, 1980-99, 2000+
    {'A': .5, 'B': .3, 'C': .1, 'K': .1},
    {'A': .25, 'B': .15, 'D': .35, 'K': .25},
    {'D': .9, 'K': .05, 'A': .05},
    {'E': .6, 'D': .25, 'F': .15},
    {'H': .45, 'F': .35, 'E': .1, 'G': .1},
    {'H': .6, 'G': .2, 'F': .2},
]


def prior(h, c, pitch, span, z):
    pr = {f: .03 for f in FAMS}

    def add(o, w=1.0):
        for k, v in o.items():
            pr[k] += v * w
    if z and sum(z) > 0:
        for e, n in enumerate(z):
            add(ERA2FAM[e], (1 if c == 1 else .5) * n / sum(z))
    if c == 2: add({'F': .3, 'E': .25, 'G': .15, 'D': .2, 'B': .1})
    elif c == 3: add({'X': .2, 'B': .2, 'F': .2, 'E': .2, 'D': .2})
    elif c == 4: add({'X': 1})
    elif c != 1: add({'D': .3, 'E': .2, 'F': .2, 'A': .1, 'H': .2})
    if pitch > 3:
        for k in 'ABC': pr[k] *= 2
        pr['D'] *= 1.3
        for k in 'EFGH': pr[k] *= .35
    elif pitch < .6:
        for k in 'ABC': pr[k] *= .55
    if h > 40:
        for k in FAMS: pr[k] *= {'G': 4, 'F': 2.5, 'E': 1}.get(k, .05)
    elif h > 25:
        for k in 'ABCK': pr[k] *= .3
    if span > 70:
        for k in 'ABC': pr[k] *= .25
    if h > 14: pr['C'] *= .2
    s = sum(pr.values())
    return np.array([pr[k] / s for k in FAMS])


# ------------------------------------------------------------ per building
B = {}
for name, D, X in parts:
    P = proba(X)
    for n, (ai, score, r, g, b, _) in enumerate(D['crops']):
        pj = P[n, J]
        if pj > .5:
            continue
        w = score * (1 - pj)
        e = B.setdefault(ai, {'p': np.zeros(len(FAMS)), 'w': 0., 'col': np.zeros(3)})
        pf_ = P[n, :len(FAMS)]; e['p'] += w * pf_ / pf_.sum(); e['w'] += w; e['col'] += w * np.array([r, g, b])
    for ai, h, c, lv, pitch, span, x, y, cell in D['buildings']:
        e = B.setdefault(ai, {'p': np.zeros(len(FAMS)), 'w': 0., 'col': np.zeros(3)})
        e.update(h=h, c=c, pitch=pitch, span=span, x=x, y=y, z=D['cells'].get(cell))

ids = [ai for ai, e in B.items() if 'h' in e]
# known landmarks (by ALKIS name) and the reconstructed Altstadt between Römer and Dom
K = json.load(open(HERE.parent.parent / 'public/data/ffm/kataster.json'))
NAMED = [(r'^Hauptbahnhof$|Städel Museum \(Mainflügel|^Alte Oper$|^Börse$|Senckenberg.*Museum|Naturmuseum', 'B'),
         (r'[Kk]irche|Synagoge|Kapelle|^Dom\b|Leinwandhaus|Haus zum Paradies|Steinernes Haus', 'X'),
         (r'^Goethe-Haus$', 'A')]
import re
def named(ai):
    n = K['b'][ai][3]
    if n < 0: return None
    for rx, fam in NAMED:
        if re.search(rx, K['names'][n]): return fam
    return None
xy = np.array([[B[a]['x'], B[a]['y']] for a in ids])
photo = {a: B[a]['p'] / B[a]['w'] for a in ids if B[a]['w'] > 0}
out, stats = [], Counter()
for k, ai in enumerate(ids):
    e = B[ai]
    pr = prior(e['h'], e['c'], e['pitch'], e['span'], e['z'])
    if ai in photo:
        post = pr * (photo[ai] + .02); src = 1
    else:
        # neighbours with a photo result (35 m), similar height ± 40 %
        d = np.hypot(*(xy - xy[k]).T)
        nb = [ids[j] for j in np.where((d < 35) & (d > 0))[0] if ids[j] in photo and abs(B[ids[j]]['h'] - e['h']) < .4 * max(e['h'], 6)]
        post = pr.copy(); src = 0
        if nb:
            post = pr * (np.mean([photo[j] for j in nb], axis=0) * .6 + .4 / len(FAMS))
    post /= post.sum()
    best = int(post.argmax())
    nf = named(ai)
    if nf: best = FAMS.index(nf); post[best] = max(post[best], .9)
    # Dom-Römer quarter and Römerberg east row: small steep-roofed reconstructions → Altstadt tiles
    elif -40 < e['x'] < 200 and -50 < e['y'] < 80 and e['pitch'] >= 3 and e['span'] < 30 and e['h'] < 25 and FAMS[best] != 'X':
        best = FAMS.index('C'); post[best] = max(post[best], .8)
    col = [int(round(v)) for v in e['col'] / e['w']] if e['w'] > 0 else [-1, -1, -1]
    out.append([ai, FAMS[best], int(round(100 * post[best])), src, *col])
    stats[FAMS[best] + ('' if src else '?')] += 1

json.dump({'v': 3, 'fields': ['alkis', 'family', 'confidence%', 'fromPhoto', 'r', 'g', 'b'],
           'families': {'A': 'Gründerzeit, Putz mit Stuck', 'B': 'Gründerzeit/Historismus, Sandstein', 'C': 'Altstadt, Fachwerk/Schiefer',
                        'D': '1950er Wiederaufbau', 'E': '1960er/70er Raster', 'F': 'modernes Büro, Naturstein', 'G': 'Glas',
                        'H': 'modernes Wohnen', 'K': 'Backstein', 'X': 'Kirche/Monument'},
           'source': 'Zensus 2022 (Destatis, dl-de/by-2-0) · Mapillary (CC BY-SA 4.0) · CLIP + handgelabelte Beispiele · LoD2/ALKIS (HVBG, dl-de/zero-2-0)',
           'b': out}, open(out_path, 'w'), separators=(',', ':'))
print('buildings:', len(out), 'with photo:', sum(1 for o in out if o[3]), dict(sorted(stats.items())))
