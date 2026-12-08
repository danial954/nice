"""Downloads before/after figures from open-access rhinoplasty papers (Europe PMC) as design
references. Output stays outside git (Nice-samples/reference-postop/pmc/), with sources.tsv
(PMCID, licence, figure id, caption) for attribution.

Usage (lab venv):  python -I fetch_pmc_figures.py <out_dir> PMC123 PMC456 ...
"""
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

UA = {"User-Agent": "lab-reference-fetch/1.0"}
KEY = re.compile(r"pre-?operative|post-?operative|before|after|profile|lateral view|frontal view|basal view", re.I)


def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(3 * (i + 1))
    raise err


def text(el):
    return " ".join("".join(el.itertext()).split()) if el is not None else ""


def main(out, ids):
    os.makedirs(out, exist_ok=True)
    rows = []
    for pmc in ids:
        try:
            xml = get(f"https://www.ebi.ac.uk/europepmc/webservices/rest/{pmc}/fullTextXML")
        except Exception as e:  # noqa: BLE001
            print(pmc, "no full text", e)
            continue
        root = ET.fromstring(xml)
        lic = text(root.find(".//license")) or ""
        lic_url = ""
        for el in root.iter():
            if el.tag.endswith("license") or el.tag.endswith("license_ref"):
                for k, v in el.attrib.items():
                    if k.endswith("href"):
                        lic_url = v
        title = text(root.find(".//article-title"))
        n = 0
        for fig in root.iter("fig"):
            cap = text(fig.find("caption"))
            if not KEY.search(cap):
                continue
            g = fig.find(".//graphic")
            if g is None:
                continue
            href = next((v for k, v in g.attrib.items() if k.endswith("href")), None)
            if not href:
                continue
            fid = fig.attrib.get("id", f"f{n}")
            dst = os.path.join(out, pmc)
            os.makedirs(dst, exist_ok=True)
            path = os.path.join(dst, f"{fid}.jpg")
            try:
                data = get(f"https://europepmc.org/articles/{pmc}/bin/{href}.jpg")
            except Exception as e:  # noqa: BLE001
                print(pmc, fid, "download failed", e)
                continue
            with open(path, "wb") as f:
                f.write(data)
            n += 1
            rows.append("\t".join([pmc, lic_url or lic[:80], fid, title[:100], cap[:300]]))
            time.sleep(1)
        print(pmc, n, "figures |", lic_url or lic[:60], "|", title[:70])
    with open(os.path.join(out, "sources.tsv"), "a", encoding="utf-8") as f:
        for r in rows:
            f.write(r + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
