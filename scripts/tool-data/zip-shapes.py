#!/usr/bin/env python3
"""
Build the map data for the Google Profile Audit: Maryland ZIP Code (ZCTA) and county outlines,
simplified, plus each ZIP Code's postal town name. Standard library only, no API key.

  python3 -I scripts/tool-data/zip-shapes.py /path/to/geonames-US.zip

Inputs (public, no key):
  - Census TIGERweb, 2020 Census ZIP Code Tabulation Areas (PUMA_TAD_TAZ_UGA_ZCTA/MapServer/1) and
    Counties (State_County/MapServer/1), simplified by TIGERweb itself (maxAllowableOffset).
  - GeoNames postal codes for the US (download.geonames.org/export/zip/US.zip, CC BY 4.0), for the
    town name the Postal Service uses for each ZIP Code. Download it first and pass its path.
The ZIP Codes are the ones in src/data/tools/geo.json, so the map and the scan use the same list.

Outputs:
  - public/tools/geo/<county fips>.json: the county outline and every ZIP Code area that touches it,
    loaded by the browser only for the county being shown.
  - src/data/tools/zip-names.json: ZIP Code to postal town name, for the server (town pages).
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ZCTA_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/1/query"
COUNTY_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query"
GEONAMES_URL = "https://download.geonames.org/export/zip/US.zip"
# About 150 m: plenty for a map a few hundred pixels wide, and it keeps each county file small.
SIMPLIFY_DEG = 0.0015
PLACES = 4  # decimal places kept (about 11 m)


def get(url, params):
    query = urllib.parse.urlencode(params)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f"{url}?{query}", timeout=90) as res:
                return json.load(res)
        except Exception as err:  # retry transient TIGERweb failures
            if attempt == 3:
                raise
            print(f"retry after {err}", file=sys.stderr)
            time.sleep(3 * (attempt + 1))


def rings_of(geometry):
    """Every ring of a Polygon or MultiPolygon as a flat [lng, lat, lng, lat, ...] list."""
    if geometry["type"] == "Polygon":
        polys = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polys = geometry["coordinates"]
    else:
        return []
    out = []
    for poly in polys:
        for ring in poly:
            flat = []
            for lng, lat in ring:
                flat += [round(lng, PLACES), round(lat, PLACES)]
            if len(flat) >= 8:
                out.append(flat)
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(f"usage: zip-shapes.py <GeoNames US.zip from {GEONAMES_URL}>")
    geo = json.load(open(os.path.join(ROOT, "src/data/tools/geo.json")))
    zips = geo["data"]["zips"]

    with zipfile.ZipFile(sys.argv[1]) as z:
        rows = [line.split("\t") for line in z.read("US.txt").decode("utf-8").splitlines()]
    names = {r[1]: r[2] for r in rows if len(r) > 4 and r[4] == "MD" and r[1] in zips}

    shapes = {}
    codes = sorted(zips)
    for i in range(0, len(codes), 40):
        batch = codes[i : i + 40]
        where = "ZCTA5 IN (" + ",".join(f"'{c}'" for c in batch) + ")"
        data = get(ZCTA_URL, {"where": where, "outFields": "ZCTA5", "returnGeometry": "true", "maxAllowableOffset": SIMPLIFY_DEG, "outSR": "4326", "f": "geojson"})
        for f in data.get("features", []):
            shapes[f["properties"]["ZCTA5"]] = rings_of(f["geometry"])
        print(f"ZIP Codes {i + len(batch)}/{len(codes)}", file=sys.stderr)

    counties = {}
    data = get(COUNTY_URL, {"where": "STATE='24'", "outFields": "COUNTY,NAME", "returnGeometry": "true", "maxAllowableOffset": SIMPLIFY_DEG, "outSR": "4326", "f": "geojson"})
    for f in data.get("features", []):
        counties[f["properties"]["COUNTY"]] = {"name": f["properties"]["NAME"], "rings": rings_of(f["geometry"])}

    out_dir = os.path.join(ROOT, "public/tools/geo")
    os.makedirs(out_dir, exist_ok=True)
    source = {
        "shapes": "U.S. Census Bureau TIGERweb: 2020 Census ZIP Code Tabulation Areas and counties, simplified",
        "names": "GeoNames postal codes (CC BY 4.0), the Postal Service town name for each ZIP Code",
        "built": time.strftime("%Y-%m-%d"),
    }
    for fips, county in sorted(counties.items()):
        members = [c for c in codes if fips in zips[c]["counties"] and c in shapes]
        doc = {
            "source": source,
            "county": {"fips": fips, "name": county["name"], "rings": county["rings"]},
            "zips": [
                {"zip": c, "name": names.get(c), "county": zips[c]["county"], "center": zips[c]["center"], "rings": shapes[c]}
                for c in members
            ],
        }
        with open(os.path.join(out_dir, f"{fips}.json"), "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        print(f"{fips} {county['name']}: {len(members)} ZIP Codes", file=sys.stderr)

    missing = [c for c in codes if c not in shapes]
    with open(os.path.join(ROOT, "src/data/tools/zip-names.json"), "w") as fh:
        json.dump({"source": {"name": source["names"], "url": GEONAMES_URL, "license": "CC BY 4.0"}, "data": {c: names.get(c) for c in codes}}, fh, indent=0, sort_keys=True)
    print(f"done; no shape for: {missing}; no name for: {[c for c in codes if c not in names]}", file=sys.stderr)


if __name__ == "__main__":
    main()
