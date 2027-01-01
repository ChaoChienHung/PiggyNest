#!/usr/bin/env python3
"""Start PiggyNest for everyday use with one command: `python3 start.py`.

Builds the pages, then runs the backend and the pages together until Ctrl-C. If either one
stops, so does the other. The computer and the phone (docs/workflows/phone-access-workflow.md)
open the same pages. For development, run `uvicorn --reload` and `npm run dev` instead.
Needs only the standard library, so any Python 3 can run it.
"""
import os
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
BACKEND_PORT = 8000
PAGES_PORT = 4174
PHONE_PORT = 10443
START_TIMEOUT = 60
STOP_TIMEOUT = 10


# Set by Ctrl-C, a closed terminal, or `kill`. Only noted, never raised: an exception while a
# program is being started would lose track of it and leave it running.
stop_requested = threading.Event()


def listen_for_stop():
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, lambda *_: stop_requested.set())


def port_in_use(port):
    with socket.socket() as probe:
        probe.settimeout(1)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def problems():
    """What must be fixed before starting, in the order to fix it."""
    found = []
    if not (BACKEND / "venv/bin/python").exists():
        found.append("The backend is not installed yet: follow Quick start in README.md.")
    if not (FRONTEND / "node_modules").is_dir():
        found.append("The frontend is not installed yet: run `npm install` in frontend/.")
    for port, name in ((BACKEND_PORT, "backend"), (PAGES_PORT, "phone pages")):
        if port_in_use(port):
            found.append(f"Port {port} is already in use, probably by PiggyNest's {name}. "
                         "Press Ctrl-C in the terminal running it, then try again.")
    return found


def answers(url):
    try:
        with urllib.request.urlopen(url, timeout=2):
            return True
    except (urllib.error.URLError, OSError):
        return False


def stop(processes):
    """End each program with everything it started."""
    for process in processes:
        signal_group(process, signal.SIGTERM)
    deadline = time.monotonic() + STOP_TIMEOUT
    for process in processes:
        try:
            process.wait(max(0.1, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            pass
        # Also reaches a child that outlived the program that started it.
        signal_group(process, signal.SIGKILL)
        process.wait()


def signal_group(process, signum):
    try:
        os.killpg(process.pid, signum)
    except (ProcessLookupError, PermissionError):
        pass


def run(programs, ready_urls, on_ready):
    """Run `{name: (command, folder, extra environment)}` together; returns the exit code.

    `on_ready` is called once every address answers, asked in order.
    """
    processes = {}
    ready = False
    deadline = time.monotonic() + START_TIMEOUT
    try:
        for name, (command, folder, extra) in programs.items():
            # Its own process group, so stopping it also stops what npm starts.
            processes[name] = subprocess.Popen(command, cwd=folder, env={**os.environ, **extra}, start_new_session=True)
        while not stop_requested.is_set():
            for name, process in processes.items():
                if process.poll() is not None:
                    print(f"\nThe {name} stopped (exit code {process.returncode}), so PiggyNest is stopping. "
                          "The reason is in the lines above.", file=sys.stderr)
                    return process.returncode or 1
            if not ready and all(answers(url) for url in ready_urls):
                ready = True
                on_ready()
            elif not ready and time.monotonic() > deadline:
                print(f"\nPiggyNest did not answer within {START_TIMEOUT} seconds, so it is stopping.", file=sys.stderr)
                return 1
            time.sleep(0.3)
        print("\nStopping PiggyNest...")
        return 0
    finally:
        stop(list(processes.values()))


def phone_hosts():
    try:
        lines = (FRONTEND / ".env").read_text().splitlines()
    except OSError:
        return []
    values = [line.split("=", 1)[1] for line in lines if line.startswith("PIGGYNEST_ALLOWED_HOSTS=")]
    return [host.strip() for host in values[-1].strip("\"' ").split(",") if host.strip()] if values else []


def print_addresses():
    print("\nPiggyNest is ready.")
    print(f"  This computer: http://127.0.0.1:{PAGES_PORT}")
    for host in phone_hosts():
        print(f"  Phone:         https://{host}:{PHONE_PORT}  (Tailscale on)")
    print("  Press Ctrl-C to stop.\n", flush=True)


def main():
    found = problems()
    if found:
        print("\n".join(found), file=sys.stderr)
        return 1
    listen_for_stop()
    try:
        print("Building the pages...", flush=True)
        built = subprocess.run(["npm", "run", "--silent", "phone:build"], cwd=FRONTEND).returncode == 0
        if stop_requested.is_set():
            return 0
        if not built:
            print("\nThe pages could not be built, so nothing was started.", file=sys.stderr)
            return 1
    except FileNotFoundError:
        print("npm was not found: install Node.js first.", file=sys.stderr)
        return 1
    return run(
        {
            "backend": ([str(BACKEND / "venv/bin/python"), "-m", "uvicorn", "app.main:app", "--port", str(BACKEND_PORT)], BACKEND, {}),
            "pages": (["npm", "run", "--silent", "phone:serve", "--", "--port", str(PAGES_PORT)], FRONTEND,
                      {"PIGGYNEST_BACKEND_URL": f"http://127.0.0.1:{BACKEND_PORT}"}),
        },
        # The backend first: the pages log an error for each request it cannot take yet.
        [f"http://127.0.0.1:{port}/api/v1/auth/setup" for port in (BACKEND_PORT, PAGES_PORT)],
        print_addresses,
    )


if __name__ == "__main__":
    sys.exit(main())
