"""Render every template using the bundled document renderer and retain a QA index."""

import argparse
import json
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--renderer", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dpi", type=int, default=100)
    parser.add_argument("--only", nargs="*", default=[])
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    pack = root / "templates/kente-sdlc/v1"
    catalogue = json.loads((pack / "catalogue.json").read_text())
    args.output.mkdir(parents=True, exist_ok=True)
    index_path = args.output / "render-index.json"
    results = json.loads(index_path.read_text()) if args.only and index_path.exists() else []
    for item in catalogue["templates"] + catalogue["examples"]:
        if args.only and item["id"] not in args.only: continue
        output = args.output / item["id"]
        for old_page in output.glob("page-*.png"): old_page.unlink()
        completed = subprocess.run([sys.executable, str(args.renderer), str(pack / item["files"]["word"]),
                                    "--output_dir", str(output), "--dpi", str(args.dpi), "--emit_pdf"],
                                   text=True, capture_output=True, timeout=120)
        (args.output / (item["id"] + ".log")).write_text(completed.stdout + completed.stderr)
        if completed.returncode:
            raise RuntimeError(item["id"] + ": " + completed.stderr)
        pages = sorted(output.glob("page-*.png"), key=lambda path: int(path.stem.split("-")[-1]))
        if not pages: raise RuntimeError("No pages: " + item["id"])
        record = {"id": item["id"], "title": item["title"], "pages": [str(path) for path in pages]}
        results = [existing for existing in results if existing["id"] != item["id"]] + [record]
        print(item["id"] + ": " + str(len(pages)) + " pages", flush=True)
        (args.output / "render-index.json").write_text(json.dumps(results, indent=2) + "\n")
    print("Rendered " + str(len(results)) + " documents, " + str(sum(len(record["pages"]) for record in results)) + " pages.")


if __name__ == "__main__": main()
