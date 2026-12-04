"""Extract New Taipei villages from the NLSC village-boundary shapefile.

Usage: python3 scripts/build_nt_villages.py VILLAGE_NLSC_xxxxxxx.shp src/nt_villages.json

Source: 國土測繪中心 村(里)界(TWD97經緯度). Coordinates are TWD97 lon/lat,
which is treated as WGS84. Rings are simplified with Douglas-Peucker to about
1 m and rounded to 6 decimals.
"""
import json, re, sys
import shapefile
from shapely.geometry import shape, Polygon, MultiPolygon

TOL = 0.00001  # ~1 m in degrees

def clean_name(n):
    return re.sub(r"[\[\]]", "", n or "")

def rings(poly):
    out = []
    for ring in [poly.exterior, *poly.interiors]:
        pts = [c for xy in ring.coords for c in (round(xy[0], 6), round(xy[1], 6))]
        if len(pts) >= 8:
            out.append(pts)
    return out

def main(src, dst):
    r = shapefile.Reader(src, encoding="utf-8")
    villages = []
    for sr in r.iterShapeRecords():
        rec = sr.record.as_dict()
        if rec["COUNTYNAME"] != "新北市" or not rec["VILLNAME"]:
            continue
        g = shape(sr.shape.__geo_interface__).buffer(0).simplify(TOL, preserve_topology=True)
        polys = list(g.geoms) if isinstance(g, MultiPolygon) else [g] if isinstance(g, Polygon) else []
        parts = [rings(p) for p in polys if not p.is_empty]
        parts = [p for p in parts if p]
        if parts:
            villages.append([rec["TOWNNAME"], clean_name(rec["VILLNAME"]), parts])
    villages.sort(key=lambda v: (v[0], v[1]))
    with open(dst, "w", encoding="utf-8") as f:
        json.dump({"source": src.rsplit("/", 1)[-1].rsplit(".", 1)[0], "villages": villages},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(len(villages), "villages,", len({v[0] for v in villages}), "districts")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
