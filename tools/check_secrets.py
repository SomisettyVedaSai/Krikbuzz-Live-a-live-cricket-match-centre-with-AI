"""Looks for keys and passwords in the files here and in every commit ever made.

    python tools/check_secrets.py

Exits with 1 if it finds one. Deleting a file is not enough: a key in an old commit is public the moment the
repository is. If that happens, replace the key at its provider first, then clean the history.
It knows common key shapes. It cannot recognise a password that looks like an ordinary word.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHAPES = {
    "Google or Gemini key": r"AIza[0-9A-Za-z_\-]{35}|AQ\.[A-Za-z0-9_\-]{40,}",
    "Groq key": r"gsk_[A-Za-z0-9]{30,}",
    "OpenRouter, OpenAI or Anthropic key": r"sk-(?:or-|ant-|proj-)?[A-Za-z0-9_\-]{24,}",
    "GitHub token": r"gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}",
    "AWS key": r"AKIA[0-9A-Z]{16}",
    "private key": r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
    "database address with a password": r"(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?)(?:\+\w+)?://[^\s:/@\"'`]+:[^\s@\"'`$<{]+@[\w.\-]+",
    "value in a settings file": r"(?m)^[+ ]?(?:SECRET_KEY|[A-Z_]*API_KEY|VAPID_PRIVATE_KEY)[ \t]*=[ \t]*[\"']?(?!change-this)[A-Za-z0-9_\-]{16,}",
}
# Written as examples in this repository. Local only: they open nothing on the internet
EXAMPLES = re.compile(r"://(?:user:password|krikbuzz:krikbuzz|postgres:postgres)@|test-secret-that-is-long-enough|[a-z]+_key_for_tests?")
SKIP = {".git", "node_modules", "dist", ".venv", "venv", "__pycache__", ".pytest_cache"}


def scan(text: str, where: str) -> list[str]:
    found = []
    for name, shape in SHAPES.items():
        for m in re.finditer(shape, text):
            if not EXAMPLES.search(m.group()):
                found.append(f"{where}, line {text.count(chr(10), 0, m.start()) + 1}: {name} ({m.group()[:7]}...)")
    return found


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, errors="replace").stdout


found, files = [], 0
tracked = git("ls-files", "-z").split("\0") if (ROOT / ".git").exists() else None
paths = [ROOT / p for p in tracked if p] if tracked else [p for p in ROOT.rglob("*") if p.is_file() and not SKIP & set(p.relative_to(ROOT).parts)]
for p in paths:
    rel = p.relative_to(ROOT).as_posix()
    if re.search(r"(^|/)\.env(\.(?!example)|$)", rel):
        found.append(f"{rel}: a settings file is " + ("in the repository" if tracked else "in this folder. Fine on your machine, as long as it is never committed"))
        if not tracked:
            found.pop()  # .gitignore keeps it out
        continue
    if p.stat().st_size < 3_000_000:
        files += 1
        found += scan(p.read_text(encoding="utf-8", errors="ignore"), rel)

commits = git("rev-list", "--all", "--count").strip() if tracked else ""
if commits:
    log = git("log", "--all", "-p", "--no-color", "--format=commit %h")
    for part in re.split(r"(?m)^commit (?=[0-9a-f]{7,}$)", log)[1:]:
        found += scan(part, f"commit {part[:7]}")
    names = git("log", "--all", "--name-only", "--format=").splitlines()
    found += [f"history: {n} was committed once" for n in sorted(set(names)) if re.search(r"(^|/)\.env(\.(?!example)|$)", n)]

print(f"Looked at {files} files" + (f" and {commits} commits." if commits else ". This folder has no git history yet, so only the files were checked."))
for f in dict.fromkeys(found):
    print(" -", f)
print("No keys found." if not found else f"{len(set(found))} to fix before this is public.")
sys.exit(1 if found else 0)
