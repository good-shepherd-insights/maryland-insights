"""Build public/tools/geo/state.json: every Maryland county's outline, thinned for the small locator
map beside each tool map. Input: the Census county outlines already in public/tools/geo/<fips>.json
(TIGERweb, see zip-shapes.py). Output: {"counties": [{"fips", "name", "rings"}]} with about one point
in four kept (always the first and last of a ring) and coordinates rounded to 0.001 degrees, plenty
for a map about 100 pixels wide."""
import json, os

ROOT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "tools", "geo")
out = []
for f in sorted(os.listdir(ROOT)):
    if not (f.endswith(".json") and f[:3].isdigit()):
        continue
    g = json.load(open(os.path.join(ROOT, f)))
    rings = []
    for r in g["county"]["rings"]:
        pts = [(r[i], r[i + 1]) for i in range(0, len(r) - 1, 2)]
        keep = pts[::4] + ([pts[-1]] if (len(pts) - 1) % 4 else [])
        if len(keep) < 4:
            continue
        rings.append([round(v, 3) for p in keep for v in p])
    out.append({"fips": g["county"]["fips"], "name": g["county"]["name"], "rings": rings})
json.dump({"source": "Census TIGERweb county outlines, thinned (scripts/tool-data/state-outline.py)", "counties": out}, open(os.path.join(ROOT, "state.json"), "w"), separators=(",", ":"))
print(len(out), os.path.getsize(os.path.join(ROOT, "state.json")))
