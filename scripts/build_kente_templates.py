"""Build matching DOCX/Markdown lifecycle assets without touching the application."""

import hashlib
import json
from pathlib import Path
import sys
import zipfile

from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

sys.dont_write_bytecode = True
from kente_template_content import CREATED, EXAMPLE, REFERENCES, TEMPLATES, VERSION

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "templates/kente-sdlc/v1"
STAGES = {
    "standards": "Standards", "business": "Business", "hla": "High Level Architecture",
    "solution-design": "Solution Design", "quality": "Quality Engineering",
    "execution": "Execution", "delivery": "Delivery", "feedback": "Feedback",
    "cross-lifecycle": "Worked Example",
}
PRIMARY = {"standards-baseline": "standards-os", "brs": "brs", "frs": "frs", "api-contract": "api-contracts",
           "hla": "hla-pack", "test-strategy": "qa-assurance", "bdd-cases": "qa-assurance",
           "run-evidence": "qa-assurance", "qa-signoff": "qa-assurance"}
COMMON_CHECKS = [
    "Replace every placeholder; mark non-applicable items with a reason and reviewer.",
    "Remove the Authoring guide before publication; retain document control, content and decision history.",
    "Verify current source revisions, traceability links and access to evidence.",
    "Leave unmade decisions unsigned. Publish only the reviewed revision after authorized approval.",
]


def control_fields(item):
    return [
        field for field in [
            ("Baseline name" if item["scope"] == "global" else "Project name", "{{scope_name}}"),
            ("Artifact ID and revision", "{{artifact_id_revision}}"),
            ("Author and review date", "{{author_review_date}}"),
            ("Global baseline and source revisions", "{{baseline_sources}}"),
            ("Status and classification", "{{status_classification}}"),
            ("Local project ID and ADO project ID", "{{local_ado_project_ids}}"),
            ("ADO project URL and Wiki page URL", "{{ado_project_wiki_urls}}"),
            ("Canonical repository or evidence URL", "{{canonical_evidence_url}}"),
        ]
    ]


def approval_table():
    return {"columns": ["Role and accountable person", "Revision decision and timestamp", "Comment and evidence URL"],
            "rows": [["{{approver_role_name}}", "{{decision_revision_at}}", "{{decision_evidence}}"]]}


def metadata_lines(item):
    return [f"Template {item['id']} | Version {VERSION} | {STAGES[item['stage']]}",
            "Illustrative example only. Not executed or approved." if item is EXAMPLE else "Proposed KENTE template for Admin review. Not an official MTN standard."]


def guidance_lines(item):
    lines = [f"Purpose: {item['purpose']}", f"Accountable author role: {item['owner']}.",
             f"Reviewer role: {item['reviewer']}. Approver role: {item['approver']}."]
    lines.extend(item["guidance"])
    if item["workspaceAvailability"] == "lifecycle-asset":
        lines.append("Lifecycle asset only: there is no dedicated workspace for this stage in the current application.")
    return lines


def table_markdown(data):
    clean = lambda value: str(value).replace("|", "\\|").replace("\n", "<br>")
    return ["| " + " | ".join(map(clean, data["columns"])) + " |",
            "| " + " | ".join("---" for _ in data["columns"]) + " |"] + [
                "| " + " | ".join(map(clean, row)) + " |" for row in data["rows"]]


def markdown(item):
    lines = [f"# {item['title']}", "", *metadata_lines(item), "", "## Authoring guide", ""]
    lines.extend(f"- {line}" for line in guidance_lines(item))
    lines += ["", "Required inputs:", "", *[f"- {line}" for line in item["requiredInputs"]]]
    if item["wikiPath"]:
        lines += ["", f"Suggested ADO Wiki path: `{item['wikiPath']}`. Confirm the path in the active ADO project before publishing."]
    lines += ["", "## Document control", ""]
    if item is EXAMPLE:
        lines += ["This is fictional training content. There is no real project ID, ADO URL, execution evidence, approval or release authorization."]
    else:
        lines += [f"{label}: {value}" for label, value in control_fields(item)]
    lines += ["", "## Document body", ""]
    for part in item["sections"]:
        lines += [f"### {part['title']}", ""]
        if part["recommended"]:
            lines += ["Recommended extension to the current workbench outline.", ""]
        for entry in part["fields"]:
            lines += [f"{entry['label']}: {entry['value']}", ""]
        for paragraph in part["paragraphs"]:
            lines += [paragraph, ""]
        for record in part["tables"]:
            lines += table_markdown(record) + [""]
        if part["code"]:
            lines += [f"```{part['code']['language']}", part["code"]["text"], "```", ""]
        lines.append("")
    if item is not EXAMPLE:
        lines += ["## Completion review", "", *[f"- [ ] {check}" for check in item["completionChecks"] + COMMON_CHECKS],
                  "", "## Approval history", "", *table_markdown(approval_table()), ""]
    lines += ["## References", "", "Reference links may require licensed access. No standards content is reproduced.", ""]
    lines += [f"- [{REFERENCES[key][0]}]({REFERENCES[key][1]})" for key in item["referenceKeys"]]
    if item["skillRefs"]:
        lines += ["", "Related workbench skills:", "", *[f"- `{skill}`" for skill in item["skillRefs"]]]
    return "\n".join(lines).rstrip() + "\n"


def hyperlink(paragraph, label, url):
    link = OxmlElement("w:hyperlink")
    rid = paragraph.part.relate_to(url, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True)
    link.set(qn("r:id"), rid)
    run = OxmlElement("w:r")
    props = OxmlElement("w:rPr")
    style = OxmlElement("w:rStyle"); style.set(qn("w:val"), "Hyperlink"); props.append(style)
    run.append(props)
    text = OxmlElement("w:t"); text.text = label; run.append(text); link.append(run); paragraph._p.append(link)


def add_table(doc, data):
    record = doc.add_table(rows=1, cols=len(data["columns"]))
    record.autofit = False
    total = 6.9
    widths = [total * fraction for fraction in ([0.29, 0.37, 0.34] if len(data["columns"]) == 3 else [1 / len(data["columns"])] * len(data["columns"]))]
    for column, width in zip(record.columns, widths): column.width = Inches(width)
    props = record._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ["top", "left", "bottom", "right", "insideH", "insideV"]:
        border = OxmlElement("w:" + edge); border.set(qn("w:val"), "single"); border.set(qn("w:sz"), "4"); border.set(qn("w:color"), "D9D9D9"); borders.append(border)
    props.append(borders)
    header = record.rows[0]
    repeat = OxmlElement("w:tblHeader"); header._tr.get_or_add_trPr().append(repeat)
    for i, value in enumerate(data["columns"]):
        header.cells[i].text = value
    for values in data["rows"]:
        row = record.add_row()
        for i, value in enumerate(values): row.cells[i].text = str(value)
    for index, row in enumerate(record.rows):
        no_split = OxmlElement("w:cantSplit"); row._tr.get_or_add_trPr().append(no_split)
        for i, cell in enumerate(row.cells):
            cell.width = Inches(widths[i]); cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            tcpr = cell._tc.get_or_add_tcPr()
            margins = OxmlElement("w:tcMar")
            for edge, value in [("top", "80"), ("bottom", "80"), ("left", "95"), ("right", "95")]:
                node = OxmlElement("w:" + edge); node.set(qn("w:w"), value); node.set(qn("w:type"), "dxa"); margins.append(node)
            tcpr.append(margins)
            if index == 0:
                shade = OxmlElement("w:shd"); shade.set(qn("w:fill"), "FFCC00"); tcpr.append(shade)
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.space_after = Pt(1); paragraph.paragraph_format.space_before = Pt(1)
                paragraph.paragraph_format.line_spacing = 1.05
                for run in paragraph.runs:
                    run.font.name = "Arial"; run.font.size = Pt(9.5); run.font.color.rgb = RGBColor(0, 0, 0)
                    run.bold = index == 0
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(2)
    spacer.paragraph_format.line_spacing = Pt(2)


def styled_document(item):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Inches(8.5); sec.page_height = Inches(11)
    sec.top_margin = Inches(0.65); sec.bottom_margin = Inches(0.65)
    sec.left_margin = Inches(0.8); sec.right_margin = Inches(0.8)
    sec.header_distance = Inches(0.28); sec.footer_distance = Inches(0.28)
    sec.different_first_page_header_footer = False
    doc.settings.odd_and_even_pages_header_footer = False
    for name, size in [("Normal", 11), ("Title", 23), ("Subtitle", 10), ("Heading 1", 14), ("Heading 2", 12), ("Heading 3", 11), ("List Bullet", 10.5)]:
        style = doc.styles[name]; style.font.name = "Arial"; style.font.size = Pt(size); style.font.color.rgb = RGBColor(0, 0, 0)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.line_spacing = 1.08
        style.font.italic = False
        for tag in ["w:pPr/w:pBdr", "w:rPr/w:spacing"]:
            for element in style.element.findall(tag, style.element.nsmap): element.getparent().remove(element)
        if name.startswith("Heading"):
            style.font.bold = True; style.paragraph_format.space_before = Pt(11); style.paragraph_format.keep_with_next = True
    normal = doc.styles["Normal"]; normal.paragraph_format.widow_control = True
    sec.header.paragraphs[0].text = ""
    footer = sec.footer.paragraphs[0]; footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = footer.add_run(f"{item['id']}  |  v{VERSION}  |  "); run.font.size = Pt(8)
    num = OxmlElement("w:fldSimple"); num.set(qn("w:instr"), "PAGE"); footer._p.append(num)
    doc.core_properties.title = item["title"]; doc.core_properties.author = "KENTE Template Pack"
    doc.core_properties.subject = "Proposed reusable lifecycle template"; doc.core_properties.keywords = item["stage"]
    doc.add_paragraph(item["title"], "Title")
    for line in metadata_lines(item): doc.add_paragraph(line, "Subtitle")
    doc.add_heading("Authoring guide", 1)
    for line in guidance_lines(item): doc.add_paragraph(line)
    p = doc.add_paragraph(); p.add_run("Required inputs: ").bold = True; p.add_run("; ".join(item["requiredInputs"]) + ".")
    if item["wikiPath"]: doc.add_paragraph("Suggested ADO Wiki path: " + item["wikiPath"] + ". Confirm the active project's path before publishing.")
    doc.add_heading("Document control", 1)
    if item is EXAMPLE:
        doc.add_paragraph("This is fictional training content. There is no real project ID, ADO URL, execution evidence, approval or release authorization.")
    else:
        for label, value in control_fields(item):
            p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(3); p.add_run(label + ": ").bold = True; p.add_run(value)
            p.paragraph_format.space_after = Pt(2); p.paragraph_format.line_spacing = 1
            for run in p.runs: run.font.size = Pt(10)
    doc.add_heading("Document body", 1)
    for part in item["sections"]:
        doc.add_heading(part["title"], 2)
        if part["recommended"]:
            p = doc.add_paragraph("Recommended extension to the current workbench outline."); p.runs[0].italic = True
            p.paragraph_format.keep_with_next = True
        for index, entry in enumerate(part["fields"]):
            p = doc.add_paragraph(); p.add_run(entry["label"] + ": ").bold = True; p.add_run(entry["value"])
            p.paragraph_format.keep_with_next = index < len(part["fields"]) - 1
        for paragraph in part["paragraphs"]: doc.add_paragraph(paragraph)
        for data in part["tables"]: add_table(doc, data)
        if part["code"]:
            for line in part["code"]["text"].splitlines():
                p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(0); p.paragraph_format.line_spacing = 1
                run = p.add_run(line); run.font.name = "Courier New"; run.font.size = Pt(9)
    if item is not EXAMPLE:
        doc.add_heading("Completion review", 1)
        for check in item["completionChecks"] + COMMON_CHECKS:
            p = doc.add_paragraph("[ ] " + check); p.paragraph_format.space_after = Pt(3)
            for run in p.runs: run.font.size = Pt(10.5)
        doc.add_heading("Approval history", 1); add_table(doc, approval_table())
    doc.add_heading("References", 1)
    p = doc.add_paragraph("Reference links may require licensed access. No standards content is reproduced.")
    p.paragraph_format.keep_with_next = True
    for key in item["referenceKeys"]:
        p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(3); hyperlink(p, *REFERENCES[key])
        p.paragraph_format.keep_with_next = True
    if item["skillRefs"]:
        p = doc.add_paragraph("Related workbench skills: " + "; ".join(item["skillRefs"]))
        p.paragraph_format.space_after = Pt(3)
        for run in p.runs: run.font.size = Pt(9)
    return doc


def build():
    catalogue = {"packId": "kente-sdlc", "version": VERSION, "createdAt": CREATED, "status": "proposed",
                 "disclaimer": "Proposed KENTE templates for Admin review; not official MTN standards.", "templates": [], "examples": [],
                 "references": [{"id": key, "title": title, "url": url} for key, (title, url) in REFERENCES.items()]}
    for item in TEMPLATES + [EXAMPLE]:
        category = "examples" if item is EXAMPLE else item["stage"]
        stem = f"{item['id'].lower()}-{item['slug']}"
        md = OUT / "markdown" / category / (stem + ".md")
        word = OUT / "word" / category / (stem + ".docx")
        md.parent.mkdir(parents=True, exist_ok=True); word.parent.mkdir(parents=True, exist_ok=True)
        md.write_text(markdown(item), encoding="utf-8"); styled_document(item).save(word)
        entry = {key: item[key] for key in ["id", "slug", "title", "stage", "version", "owner", "reviewer", "approver", "purpose", "scope", "workspaceAvailability", "relatedWorkbenchDocumentIds", "wikiPath", "requiredInputs", "skillRefs"]}
        entry["files"] = {"word": str(word.relative_to(OUT)), "markdown": str(md.relative_to(OUT))}
        entry["sha256"] = {"word": hashlib.sha256(word.read_bytes()).hexdigest(), "markdown": hashlib.sha256(md.read_bytes()).hexdigest()}
        entry["sectionMappings"] = [{"documentId": PRIMARY[item["slug"]], "sectionId": part["sectionId"], "title": part["title"]} for part in item["sections"] if part["sectionId"]]
        entry["recommendedSections"] = [part["title"] for part in item["sections"] if part["recommended"]]
        catalogue["examples" if item is EXAMPLE else "templates"].append(entry)
    (OUT / "catalogue.json").write_text(json.dumps(catalogue, indent=2) + "\n", encoding="utf-8")
    lines = ["# KENTE SDLC Lifecycle Template Pack", "", f"Version {VERSION} | Proposed for Admin review | {CREATED}", "",
             "Twenty blank templates cover eight lifecycle stages. One separate fictional example demonstrates lineage, not actual execution or approval. This pack is not an official MTN standard.", "",
             "## Start here", "", "1. Select the template for your task from the index below.",
             "2. Make a project working copy; keep global Standards and patterns under Admin control.",
             "3. Read and remove the Authoring guide before publication. Fill placeholders, document non-applicability and retain control/history fields.",
             "4. Verify source revisions, required evidence and human approvals. Do not treat templates or example content as completed work.",
             "5. Publish only through an authorized project workflow. This pack performs no uploads or ADO writes.", "",
             "## Template index", "", "| ID | Stage | Template | Word | Markdown |", "| --- | --- | --- | --- | --- |"]
    for entry in catalogue["templates"]:
        lines.append(f"| {entry['id']} | {STAGES[entry['stage']]} | {entry['title']} | [Word]({entry['files']['word']}) | [Markdown]({entry['files']['markdown']}) |")
    example = catalogue["examples"][0]
    lines += ["", "## Fictional worked example", "", f"[Word]({example['files']['word']}) | [Markdown]({example['files']['markdown']})", "",
              "The example follows bundle pricing from BR/FR/AC through architecture, ADR, Epic/Feature/Story/Task, BDD and evidence requirements. Every execution and approval is pending; no result or signature is fabricated.", "",
              "## Upload to the current workbench", "", "1. Open Standards Setup and select an authorized Admin role.",
              "2. Open Document Templates and use its document upload control to select the required `.docx` file.",
              "3. Upload Reusable Solution Pattern under Reusable Patterns instead of Template Documents.",
              "4. Use a title containing template ID and version; copy its purpose into the description.",
              "5. Review the uploaded file and share the approved baseline according to your governance process.", "",
              "The reference library stores global PDF, Word and PowerPoint files. Managed templates are separate: in Standards > Document Templates, Admins can preview Import KENTE pack, import drafts, review full content and approve individual immutable versions. The fictional example remains learning material. No import, activation, external indexing or ADO publication happens automatically.", "",
              "Specialists use the Template control beside an artifact title to select an approved compatible version, review required inputs and evidence, and request a draft. Selection does not edit text. Drafts use Before / Proposed / Source evidence and require Apply; approval and ADO publishing remain separate. Future-stage templates remain reference-only where no workspace exists.", "",
              "## Workbench alignment", "", "Current workspace stage keys are `standards`, `business`, `hla` and `quality`. Canonical document IDs are `standards-os`, `brs`, `frs`, `api-contracts`, `hla-pack` and `qa-assurance`; project instances may prefix IDs with the project identifier.",
              "", "The catalogue records exact current section IDs/titles. Additional sections are explicitly recommended extensions. Solution Design, Execution, Delivery and Feedback are lifecycle assets, not new workspaces. Wiki paths without an existing mapper are recommendations, not supported automatic publish destinations.",
              "", "## Review and approval boundaries", "", "Applying text, approving a section, accepting a contract risk, signing off QA, approving a complete document and authorizing release are separate actions. Never pre-fill a human decision or claim a generated test was executed.",
              "", "## Provenance and references", "", "Content aligns with the current workbench structures and the supplied KENTE SDLC Domain Workflows and Mandatory Skill Catalogue dated 21 July 2026. Existing testing and QA skill IDs are linked in each applicable template; source catalogue text is not redistributed wholesale.",
              "", "Frameworks are reference anchors, not a claim of certification. Use your licensed catalogue editions and approved internal templates as authoritative. Public links can require membership or reject automated access; the TOGAF landing page returned HTTP 403 to automated retrieval during preparation.", ""]
    lines += [f"- [{title}]({url})" for title, url in REFERENCES.values()]
    lines += ["", "## Package and validation", "", "`catalogue.json` is the machine-readable index; `definitions.json` separates authoring guidance, content fields, section mappings and completion checks for local managed-template integration. `manifest.txt` lists shipped files and `checksums.sha256` verifies integrity. The ZIP contains the same files as this folder, excluding the ZIP itself.",
              "", "Regenerate using `scripts/build_kente_templates.py` with the bundled Python document runtime. Validate using `scripts/validate_kente_templates.py` and `node --import tsx --test tests/template-pack.test.mjs`. Render all Word files with the bundled document renderer and inspect every page before distributing a changed version.", ""]
    (OUT / "README.md").write_text("\n".join(lines), encoding="utf-8")
    export_definitions()
    package()
    print(json.dumps({"templates": len(TEMPLATES), "examples": 1, "directory": str(OUT)}))


def export_definitions():
    """Export authoring semantics separately from the downloadable document layout."""
    catalogue = json.loads((OUT / "catalogue.json").read_text())
    definitions = []
    for item, entry in zip(TEMPLATES, catalogue["templates"]):
        # Standalone assets can also guide the corresponding aggregate section.
        bindings = {"solution-pattern": [{"documentId": "standards-os", "sectionId": "patterns", "title": "Reusable Patterns"}],
                    "adr": [{"documentId": "hla-pack", "sectionId": "adrs", "title": "Architecture Decisions / ADRs"}]}
        definitions.append({**entry, "category": "patterns" if item["slug"] == "solution-pattern" else "templates",
                            "sectionMappings": bindings.get(item["slug"], entry["sectionMappings"]),
                            "authoringGuidance": item["guidance"], "contentSections": item["sections"],
                            "completionChecks": item["completionChecks"], "references": [
                                {"title": REFERENCES[key][0], "url": REFERENCES[key][1]} for key in item["referenceKeys"]]})
    (OUT / "definitions.json").write_text(json.dumps({"schemaVersion": 1, "packId": "kente-v1", "templates": definitions}, indent=2) + "\n")


def package():
    files = sorted(path for path in OUT.rglob("*") if path.is_file() and path.suffix != ".zip" and path.name not in ["manifest.txt", "checksums.sha256"])
    checksums = "".join(hashlib.sha256(path.read_bytes()).hexdigest() + "  " + path.relative_to(OUT).as_posix() + "\n" for path in files)
    (OUT / "checksums.sha256").write_text(checksums, encoding="ascii")
    manifest = files + [OUT / "checksums.sha256", OUT / "manifest.txt"]
    (OUT / "manifest.txt").write_text("\n".join(sorted(path.relative_to(OUT).as_posix() for path in manifest)) + "\n", encoding="ascii")
    with zipfile.ZipFile(OUT / "kente-sdlc-template-pack-v1.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for name in (OUT / "manifest.txt").read_text().splitlines():
            archive.write(OUT / name, arcname="kente-sdlc-v1/" + name)


if __name__ == "__main__":
    if "--definitions-only" in sys.argv:
        export_definitions()
        package()
    else:
        build()
