"""Check the generated template pack's structure, parity and distribution files."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

from docx import Document
sys.dont_write_bytecode = True
from kente_template_content import EXAMPLE, TEMPLATES

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "templates/kente-sdlc/v1"
NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


def validate(renders=None):
    catalogue = json.loads((PACK / "catalogue.json").read_text())
    assert len(catalogue["templates"]) == 20
    assert len(catalogue["examples"]) == 1
    assert len({item["stage"] for item in catalogue["templates"]}) == 8
    assert len({item["id"] for item in catalogue["templates"]}) == 20
    entries = catalogue["templates"] + catalogue["examples"]
    checks = []
    for entry, source in zip(entries, TEMPLATES + [EXAMPLE]):
        md = (PACK / entry["files"]["markdown"]).read_text()
        doc = Document(PACK / entry["files"]["word"])
        word_headings = [p.text for p in doc.paragraphs if p.style.name == "Title" or p.style.name.startswith("Heading")]
        md_headings = re.findall(r"^#{1,3} (.+)$", md, re.M)
        assert word_headings == md_headings, (entry["id"], "heading mismatch")
        with zipfile.ZipFile(PACK / entry["files"]["word"]) as archive:
            assert archive.testzip() is None
            xml = archive.read("word/document.xml")
            tree = ET.fromstring(xml)
            text = "\n".join(node.text or "" for node in tree.findall(".//w:t", NS))
            assert set(re.findall(r"\{\{[^{}]+\}\}", md)) == set(re.findall(r"\{\{[^{}]+\}\}", text)), entry["id"]
            assert not re.search(r"\{\{[^{}]*$", text)
            footers = [name for name in archive.namelist() if re.match(r"word/footer\d+.xml", name)]
            assert any(b"PAGE" in archive.read(name) for name in footers)
            styles = ET.fromstring(archive.read("word/styles.xml"))
            title_style = styles.find("w:style[@w:styleId='Title']", NS)
            assert title_style.find("w:pPr/w:pBdr", NS) is None
        for key in ["word", "markdown"]:
            path = PACK / entry["files"][key]
            assert path.is_file()
            assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"][key]
        assert (PACK / entry["files"]["word"]).stat().st_size < 50 * 1024 * 1024
        assert doc.sections[0].page_width.inches == 8.5
        assert doc.sections[0].page_height.inches == 11
        assert doc.styles["Title"].font.color.rgb.__str__() == "000000"
        assert doc.core_properties.author == "KENTE Template Pack"
        for skill in entry["skillRefs"]:
            assert (ROOT / "agent-knowledge/skills" / (skill + ".md")).is_file(), skill
        if source is not EXAMPLE:
            for heading in ["Authoring guide", "Document control", "Document body", "Completion review", "Approval history", "References"]:
                assert heading in word_headings
            assert "{{approver_role_name}}" in text and "{{decision_revision_at}}" in text
            assert "Not an official MTN standard" in text
        checks.append({"id": entry["id"], "headings": len(word_headings), "status": "passed"})
    names = (PACK / "manifest.txt").read_text().splitlines()
    assert len(names) == len(set(names))
    assert len([name for name in names if name.endswith(".docx")]) == 21
    assert len([name for name in names if name.endswith(".md")]) == 22
    for line in (PACK / "checksums.sha256").read_text().splitlines():
        checksum, name = line.split("  ", 1)
        assert hashlib.sha256((PACK / name).read_bytes()).hexdigest() == checksum
    with zipfile.ZipFile(PACK / "kente-sdlc-template-pack-v1.zip") as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == {"kente-sdlc-v1/" + name for name in names}
        for name in names:
            assert (PACK / name).read_bytes() == archive.read("kente-sdlc-v1/" + name)
    readme = (PACK / "README.md").read_text()
    for target in re.findall(r"\]\(([^)]+)\)", readme):
        if not target.startswith("https://"):
            assert (PACK / target).is_file(), target
    render_checks = []
    if renders:
        from pypdf import PdfReader
        for entry in entries:
            folder = renders / entry["id"]
            reader = PdfReader(next(folder.glob("*.pdf")))
            images = list(folder.glob("page-*.png"))
            assert len(images) == len(reader.pages) and len(images) > 0
            extracted = "\n".join(page.extract_text() for page in reader.pages)
            compact = re.sub(r"\s", "", extracted)
            md = (PACK / entry["files"]["markdown"]).read_text()
            for placeholder in set(re.findall(r"\{\{[^{}]+\}\}", md)):
                assert re.sub(r"\s", "", placeholder) in compact, (entry["id"], "missing rendered placeholder", placeholder)
            assert all(len(page.extract_text().strip()) > 80 for page in reader.pages)
            render_checks.append({"id": entry["id"], "pages": len(images), "status": "passed"})
    print(json.dumps({"status": "passed", "templates": 20, "examples": 1, "packagedFiles": len(names), "checks": checks,
                      "renderChecks": render_checks, "renderedPages": sum(item["pages"] for item in render_checks)}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--renders", type=Path)
    validate(parser.parse_args().renders)
