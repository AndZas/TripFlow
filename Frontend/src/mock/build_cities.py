"""Build the Pages city index from local GeoNames extracts (CC BY 4.0)."""
from pathlib import Path
import sys
from zipfile import ZipFile

source = Path(sys.argv[1])
regions = {}
for line in (source / "admin1CodesASCII.txt").read_text(encoding="utf-8").splitlines():
    code, name, _, region_id = line.split("\t")
    regions[code] = (name, region_id)

# Keep the stable IDs and coordinates of the shared TripFlow catalog.
existing = {"524901", "498817", "551487", "520555"}
cities = []
with ZipFile(source / "cities500.zip").open("cities500.txt") as rows:
    for row in rows:
        fields = row.decode().split("\t")
        identifier, name, ascii_name, _, lat, lon, _, kind, country, _, region = fields[:11]
        population = int(fields[14])
        if identifier in existing or kind in {"PPLX", "PPLH", "PPLQ"}:
            continue
        if country != "RU" and population < 15000 and kind not in {"PPLC", "PPLA"}:
            continue
        cities.append((population, identifier, country, name, ascii_name, lat, lon, region))

wanted = {row[1] for row in cities} | {code for _, code in regions.values()}
names = {}
with ZipFile(source / "alternateNamesV2.zip").open("alternateNamesV2.txt") as rows:
    for row in rows:
        if b"\tru\t" not in row and b"\ten\t" not in row:
            continue
        _, identifier, language, name, preferred, short, colloquial, historic, *_ = row.decode().split("\t")
        if identifier not in wanted or colloquial or historic or short or not name.strip():
            continue
        key = (identifier, language)
        if preferred or key not in names:
            names[key] = name.strip()

target = Path(__file__).with_name("geonames.tsv")
with target.open("w", encoding="utf-8", newline="\n") as out:
    for _, identifier, country, name, ascii_name, lat, lon, region in sorted(cities, reverse=True):
        region_name, region_id = regions.get(f"{country}.{region}", ("", ""))
        locality = names.get((region_id, "ru"), region_name)
        variants = [names.get((identifier, lang)) for lang in ("ru", "en")] + [name, ascii_name]
        labels = "|".join(dict.fromkeys(value for value in variants if value))
        print(identifier, country, lat, lon, locality, labels, sep="\t", file=out)
print(f"{len(cities)} cities written to {target}")
