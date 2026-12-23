#!/usr/bin/env python3
"""Rebuild data.js from the tracker spreadsheet (.xlsx).

Usage:  python3 tools/convert.py "Cobblemon Odyssey Tracker.xlsx"

Reads the 'Cobblemon Tracker' sheet (columns A-D: Caught?, Name, Rarity, Area)
and the 'Loot Ball Tracker' sheet (Area, Found Red, Found Gold, plus the totals
that sit inside the =MINUS(total, ...) formulas in columns D and E).
Writes ../data.js. updates.js (changelog and renames) is never touched.
"""
import re, sys, json, pathlib
import openpyxl

src = sys.argv[1] if len(sys.argv) > 1 else None
if not src:
    sys.exit(__doc__)
# Corrections applied on every run, so re-converting the sheet does not undo them.
NAME_FIXES = {"Scrafty": "Scraggy"}                    # Cobblemon names
LOOT_RENAMES = {"Khazar Quarry (2)": "Khazar"}         # second "Khazar Quarry" row in the sheet
MULTIPLE_AREAS = {"Enchanted Forest", "Great Desert"}  # several in-game areas share one loot count (shows the [i] note)

out = pathlib.Path(__file__).resolve().parent.parent / "data.js"

wb = openpyxl.load_workbook(src)
mon = wb["Cobblemon Tracker"]
loot = wb["Loot Ball Tracker"]

def clean(v):
    return re.sub(r"\s+", " ", str(v)).strip()

cobblemon = []
for row in mon.iter_rows(min_row=2, max_col=4, values_only=True):
    _, name, rarity, area = row
    if not name:
        continue
    name = clean(name)
    cobblemon.append((NAME_FIXES.get(name, name), clean(rarity or "N/A"), clean(area), name if name in NAME_FIXES else None))

total = re.compile(r"MINUS\(\s*(\d+)\s*,", re.I)
balls, seen = [], {}
for row in loot.iter_rows(min_row=2, max_col=5, values_only=True):
    area, _, _, miss_red, miss_gold = row
    if not area:
        continue
    red = int(total.search(str(miss_red)).group(1))
    gold = int(total.search(str(miss_gold)).group(1))
    name = clean(area)
    seen[name] = seen.get(name, 0) + 1
    if seen[name] > 1:               # same area name listed twice in the sheet
        name = f"{name} ({seen[name]})"
    balls.append((LOOT_RENAMES.get(name, name), red, gold, name if name in LOOT_RENAMES else None))

def js(s):
    return json.dumps(s, ensure_ascii=False)

lines = []
lines.append("// Cobblemon Odyssey Tracker - game data.")
lines.append("// Edit by hand or regenerate with tools/convert.py. Players' progress is matched by name,")
lines.append("// so adding rows is always safe. To rename a Cobblemon, add it to `renames` in updates.js.")
lines.append("window.TRACKER_DATA = {")
lines.append("  // name, rarity (Common / Uncommon / Rare / Ultra Rare / N/A), area")
lines.append("  // (sheetName is only used when players import from the old Google Sheet)")
lines.append("  cobblemon: [")
for n, r, a, was in cobblemon:
    extra = f", sheetName: {js(was)}" if was else ""
    lines.append(f"    {{ name: {js(n)}, rarity: {js(r)}, area: {js(a)}{extra} }},")
lines.append("  ],")
lines.append("")
lines.append("  // Loot balls per area: how many red and gold balls exist")
lines.append("  // (sheetName is only used when players import from the old Google Sheet)")
lines.append("  // (multiple: true shows an [i] note that several areas share this name's count)")
lines.append("  lootBalls: [")
for n, r, g, was in balls:
    extra = f", sheetName: {js(was)}" if was else ""
    extra += ", multiple: true" if n in MULTIPLE_AREAS else ""
    lines.append(f"    {{ area: {js(n)}, red: {r}, gold: {g}{extra} }},")
lines.append("  ],")
lines.append("};")
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"wrote {out}: {len(cobblemon)} spawn rows, {len({n.lower() for n,_,_,_ in cobblemon})} species, {len(balls)} loot areas")