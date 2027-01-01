import importlib.util
import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

START = Path(__file__).resolve().parents[2] / "start.py"


def load_start():
    spec = importlib.util.spec_from_file_location("piggynest_start", START)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def wait_for(check, seconds=10):
    deadline = time.monotonic() + seconds
    while not check():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.05)


# Runs `start.run` in its own process, since it changes signal handling. The long-running
# program is a shell with a child, like npm starting Vite.
RUNNER = """
import importlib.util, sys
spec = importlib.util.spec_from_file_location("s", sys.argv[1]); s = importlib.util.module_from_spec(spec); spec.loader.exec_module(s)
s.listen_for_stop()
programs = {"backend": (["sh", "-c", "sleep 60 & echo $! > child; wait"], sys.argv[2], {}), "pages": (["sh", "-c", sys.argv[3]], sys.argv[2], {})}
sys.exit(s.run(programs, ["http://127.0.0.1:9/"], lambda: None))
"""


def start_runner(folder, second):
    runner = subprocess.Popen([sys.executable, "-c", RUNNER, str(START), str(folder), second],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    child = folder / "child"
    wait_for(lambda: child.exists() and child.read_text().strip())
    return runner, int(child.read_text())


def test_one_program_stopping_stops_the_other(tmp_path):
    runner, child = start_runner(tmp_path, "sleep 1; exit 3")
    _, err = runner.communicate(timeout=20)
    assert runner.returncode == 3
    assert "The pages stopped (exit code 3)" in err
    wait_for(lambda: not alive(child))


def test_ctrl_c_and_kill_stop_everything(tmp_path):
    for signum in (signal.SIGINT, signal.SIGTERM):
        folder = tmp_path / str(int(signum))
        folder.mkdir()
        runner, child = start_runner(folder, "sleep 60")
        runner.send_signal(signum)
        out, _ = runner.communicate(timeout=20)
        assert runner.returncode == 0
        assert "Stopping PiggyNest" in out
        wait_for(lambda: not alive(child))


def test_a_used_port_or_missing_install_is_explained(tmp_path, monkeypatch, capsys):
    start = load_start()
    monkeypatch.setattr(start, "BACKEND", tmp_path)
    monkeypatch.setattr(start, "FRONTEND", tmp_path)
    with socket.create_server(("127.0.0.1", 0)) as used, socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        monkeypatch.setattr(start, "BACKEND_PORT", used.getsockname()[1])
        monkeypatch.setattr(start, "PAGES_PORT", free.getsockname()[1])
        assert start.main() == 1
    err = capsys.readouterr().err
    assert "backend is not installed" in err and "npm install" in err
    assert f"Port {start.BACKEND_PORT}" in err
    assert f"Port {start.PAGES_PORT}" not in err
