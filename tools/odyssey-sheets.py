"""Extract only the requested worksheets' text/numbers from the author's XLSX docs.
No formulas are executed, no remote lookups, no images or other binary assets.
Usage: python3 tools/odyssey-sheets.py /path/to/docs > /tmp/odyssey.json
"""
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as XML
from zipfile import ZipFile


def workbook(prefix, numbers):
    path, = Path(sys.argv[1]).glob(prefix + "*4.1.1*.xlsx")
    with ZipFile(path) as book:
        def xml(key):
            return XML.fromstring(book.read("xl/" + key + ".xml"))
        strings = ["".join(t.text or "" for t in s.iterfind(".//{*}t"))
                   for s in xml("sharedStrings")]
        for number in numbers:
            name = xml("workbook").find("{*}sheets")[number - 1].get("name")
            sheet = xml("worksheets/sheet" + str(number))
            rows = {}
            for line in sheet.find("{*}sheetData"):
                cells = {}
                for cell in line.findall("{*}c"):
                    value = cell.findtext("{*}v")
                    if not value:
                        continue
                    if cell.get("t") == "s":
                        value = strings[int(value)]
                    value = " ".join(value.split())
                    if value:
                        cells[cell.get("r").rstrip("0123456789")] = value
                if cells:
                    rows[line.get("r")] = cells
            yield name, rows


if __name__ == "__main__":
    tables = dict(workbook("Wild", [1, 2, 3, 4, 9, 10]))
    tables.update(workbook("Level", [1, 2, 3, 5, 6, 7]))
    tables.update(workbook("Pok", [1, 2, 9]))
    json.dump(tables, sys.stdout, ensure_ascii=False)
