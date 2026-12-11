"""Give Muse its process-group query in a macOS sandbox that rejects setuid /bin/ps."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def muse_test_path(scratch, env):
    path = env["PATH"]
    if sys.platform != "darwin":
        return path
    query = ["ps", "-axo", "pgid=,stat="]
    try:
        subprocess.run(query, env=env, cwd=scratch, stdout=subprocess.DEVNULL, check=True)
        return path
    except PermissionError as error:
        print(f"Muse cannot execute the system ps in this sandbox ({error.strerror}).", file=sys.stderr)

    # Compile an unprivileged reader of the same kernel table. Muse must still see
    # living descendants. An unavailable table fails the test.
    bindir = Path(tempfile.mkdtemp(prefix="muse-ps-", dir=scratch))
    subprocess.run(["/usr/bin/clang", str(Path(__file__).with_name("group-status.c")),
                    "-o", str(bindir / "ps")], env=env, cwd=scratch, check=True)
    path = str(bindir) + os.pathsep + path
    child_env = {**env, "PATH": path}

    def has_live_group(pgid):
        rows = subprocess.check_output(query, env=child_env, cwd=scratch, text=True).splitlines()
        return any(int(group) == pgid and not state.startswith("Z") for group, state in map(str.split, rows))

    with subprocess.Popen(["/bin/sleep", "10"], env=child_env, cwd=scratch, start_new_session=True) as child:
        try:
            if not has_live_group(child.pid):
                raise RuntimeError("The Muse test cannot observe a live child process group.")
        finally:
            child.terminate()
            child.wait()
        if has_live_group(child.pid):
            raise RuntimeError("The Muse test still sees an exited child process group.")
    print("Verified live and exited process groups in the sandbox.", file=sys.stderr)
    return path


if __name__ == "__main__":
    print(muse_test_path(sys.argv[1], os.environ))
