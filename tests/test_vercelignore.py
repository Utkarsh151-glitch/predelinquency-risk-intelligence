import subprocess

from ml.amex.schema import ROOT


def excluded() -> list[str]:
    command = ["git", "ls-files", "-i", "-c", "--exclude-from=.vercelignore"]
    return subprocess.run(command, cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()


def test_vercel_gets_the_whole_frontend_and_no_data_or_models():
    """An entry such as `data/` without a leading slash also drops frontend/src/data, and the build fails."""
    files = excluded()
    assert not [f for f in files if f.startswith("frontend/") and not f.endswith(".env.example")]
    tracked = subprocess.run(["git", "ls-files", "data", "ml", "app"], cwd=ROOT, capture_output=True, text=True, check=True)
    assert set(tracked.stdout.splitlines()) <= set(files)
