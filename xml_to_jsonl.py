#!/usr/bin/env python3
import bz2
import json
import xml.etree.ElementTree as ET

# For the full dump, comment out the open() line below and uncomment the bz2.open() line.
infile = open("sample.xml", "rb")
# infile = bz2.open("enwiki-latest-pages-articles.xml.bz2", "rb")  # streaming bz2

# Adjust for the default namespace if present:
# e.g., xmlns="http://www.mediawiki.org/xml/export-0.10/"
ns = {"mw": "http://www.mediawiki.org/xml/export-0.10/"}

with infile as fh, open("pages.jsonl", "w", encoding="utf-8") as out:
    # iterparse on "end" events only keeps one element in memory at a time :contentReference[oaicite:0]{index=0}
    for event, elem in ET.iterparse(fh, events=("end",)):
        # Match <page> elements (no namespace or with mw: prefix)
        if elem.tag == "page" or elem.tag == f"{{{ns['mw']}}}page":
            # Extract title text
            title_el = elem.find("title") or elem.find("mw:title", ns)
            title = title_el.text if title_el is not None else ""
            # Extract revision/text
            text_el = elem.find("./revision/text") or elem.find("mw:revision/mw:text", ns)
            text = text_el.text or "" if text_el is not None else ""

            # Build your JSON object with renamed fields
            record = {
                "id": title,
                "_text": text
            }
            # Write a single JSON object per line :contentReference[oaicite:1]{index=1}
            out.write(json.dumps(record, ensure_ascii=False) + "\n")

            # Clear the element to free memory :contentReference[oaicite:2]{index=2}
            elem.clear()
