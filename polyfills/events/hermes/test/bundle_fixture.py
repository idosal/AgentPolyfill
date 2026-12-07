"""Build a local plugin distribution using the file and entry operations in a bundle manifest."""
import ast
from contextlib import contextmanager
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from unittest import SkipTest

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "bundle-manifest.json"


@contextmanager
def local_relay(folder):
    from e2e_test import wait_for

    source = ROOT.parent / "claude-code/mod/relay"
    if not (source / "node_modules/wrangler").is_dir():
        raise SkipTest("requires the local Workers relay runtime")
    # The Workers harness writes relative to its own folder. Keep that state in the test profile.
    shutil.copytree(source / "src", folder / "src")
    (folder / "test").mkdir()
    shutil.copyfile(source / "test/harness.ts", folder / "test/harness.ts")
    shutil.copyfile(source / "wrangler.jsonc", folder / "wrangler.jsonc")
    (folder / "node_modules").symlink_to(source / "node_modules", target_is_directory=True)
    script = """
        import { startRelay } from './test/harness.ts';
        import { writeFileSync } from 'node:fs';
        const relay = await startRelay({ OPEN_RELAY: '1' });
        writeFileSync('origin', relay.origin);
        for await (const _ of process.stdin) {}
        await relay.stop();
    """
    with subprocess.Popen(["node", "--input-type=module", "-e", script], cwd=folder, stdin=subprocess.PIPE,
                          env={"HOME": str(folder), "PATH": os.environ["PATH"]}) as proc:
        try:
            origin = folder / "origin"
            address = wait_for(lambda: (origin.exists() and origin.read_text()) or proc.poll() is not None,
                               30, "the local Workers relay")
            if proc.poll() is not None:
                raise RuntimeError(f"Workers relay exited with status {proc.returncode}")
            yield address
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()


def copy_asset(source, target):
    # The helper is immutable. A hard link keeps multi-publisher fixtures small.
    source, target = Path(source), Path(target)
    if source.name == "helper.mjs":
        if target.exists() and source.samefile(target):
            return target
        if target.exists():
            target.unlink()
        os.link(source, target)
        return target
    with source.open("rb") as src, target.open("wb") as dst:
        shutil.copyfileobj(src, dst)
    return target


def build(root, owner, folder="assets/optional events", version=None):
    manifest = json.loads(MANIFEST.read_text())
    base = root / folder
    for file in manifest["files"]:
        target = base / file["to"]
        target.parent.mkdir(parents=True, exist_ok=True)
        copy_asset(ROOT / file["from"], target)
    if version:
        words = base / "dist/words.json"
        words.write_text(json.dumps({**json.loads(words.read_text()), "version": version}))
    for file, ops in manifest["entry"].items():
        path = root / file
        path.parent.mkdir(exist_ok=True, parents=True)
        def render(line, literal=False):
            return line.replace("{owner}", repr(owner) if literal else owner).replace(
                "{folder}", repr(folder) if literal else folder)
        if "jsonSet" in ops:
            data = json.loads(path.read_text()) if path.exists() else {}
            for op in ops["jsonSet"]:
                node = data
                for key in op["path"][:-1]:
                    node = node.setdefault(key, {})
                node[op["path"][-1]] = render(op["value"])
            path.write_text(json.dumps(data))
        if "createLines" in ops and not path.exists():
            path.write_text("\n".join(map(render, ops["createLines"])) + "\n")
        if "pythonRegister" in ops:
            source = path.read_text() if path.exists() else ""
            defs = [node for node in ast.parse(source).body
                    if isinstance(node, ast.FunctionDef) and node.name == "register"]
            source_lines = source.splitlines(keepends=True)
            if defs:
                first = defs[0].body[0]
                index = first.lineno - 1
                indent = " " * first.col_offset
            else:
                source_lines.append("\ndef register(ctx):\n")
                index = len(source_lines)
                indent = "    "
            source_lines[index:index] = [indent + render(line, literal=True) + "\n"
                                         for line in ops["pythonRegister"]]
            path.write_text("".join(source_lines))
    return base


def native(root, name):
    for module in tuple(sys.modules):
        if module.startswith(name + "."):
            del sys.modules[module]
    spec = importlib.util.spec_from_file_location(name, root / "runtime/__init__.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod
