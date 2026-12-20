"""Check the generated portfolio and local Markdown links without editing the site."""
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from markdown_it import MarkdownIt


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        attr = {"img": "src", "a": "href"}.get(tag)
        if attr:
            self.urls.append(dict(attrs).get(attr, ""))


def local_error(root, url):
    parsed = urlsplit(url)
    if parsed.scheme in {"http", "https", "mailto", "tel", "data"} or parsed.netloc:
        return
    if parsed.scheme:
        return "unsupported local URL"
    path = unquote(parsed.path)
    if not path:
        return None if url else "empty URL"
    if path.startswith("/") or "\\" in path or ".." in path.split("/"):
        return "use a path relative to the site root"
    target = root
    for part in path.split("/"):
        if part in {"", "."}:
            continue
        if not target.is_dir() or not any(p.name == part for p in target.iterdir()):
            return "missing path or incorrect letter case"
        target = target / part
        if not target.resolve().is_relative_to(root):
            return "outside site root"
    if target.is_file() and not target.stat().st_size:
        return "empty file"


def main():
    root = Path.cwd().resolve()
    builder = Path("tools/build_reports.py")
    if not (root / builder).is_file():
        sys.exit("Run from the portfolio root.")
    about_dir = root / "about"
    about_sources = sorted(about_dir.glob("*.md")) if about_dir.is_dir() else []
    sources = [root / "README.md", *sorted((root / "reports").glob("*.md")), *about_sources]
    errors = []
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        for source in [root / builder, *sources]:
            dest = stage / source.relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, dest)
        subprocess.run([sys.executable, str(stage / builder)], cwd=stage, check=True)
        generated = root / "reports.js"
        if not generated.exists() or generated.read_text(encoding="utf-8") != (
            stage / "reports.js"
        ).read_text(encoding="utf-8"):
            errors.append("Stale reports.js. Run python tools/build_reports.py.")

    md = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])
    for source in sources:
        refs = References()
        refs.feed(md.render(source.read_text(encoding="utf-8-sig")))
        for url in refs.urls:
            error = local_error(root, url)
            if error:
                errors.append(f"{source.relative_to(root)}: {url!r} ({error})")
    if errors:
        sys.exit("\n".join(errors))
    print(f"Generated content and local references checked in {len(sources)} Markdown files.")


if __name__ == "__main__":
    main()
