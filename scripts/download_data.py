"""Download the AmEx Default Prediction training files from Kaggle into data/raw/.

Run from the repo root:  python scripts/download_data.py

You must first accept the competition rules at
https://www.kaggle.com/competitions/amex-default-prediction and save an API token
(https://www.kaggle.com/settings/api) as ~/.kaggle/access_token.

Only the training data and labels are fetched. The competition test set has no public labels,
so it cannot be used for evaluation, and skipping it saves about 34 GB.
"""
import argparse
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
COMPETITION = "amex-default-prediction"
RULES_URL = f"https://www.kaggle.com/competitions/{COMPETITION}/rules"
FILES = ("train_labels.csv", "train_data.csv")
GIB = 2**30
COPY_BUFFER = 16 * 2**20


def remote_sizes(api) -> dict[str, int]:
    listing = api.competition_list_files(COMPETITION)
    sizes = {f.name: int(f.total_bytes) for f in listing.files}
    missing = [name for name in FILES if name not in sizes]
    if missing:
        raise RuntimeError(f"Kaggle did not list the expected files: {missing}")
    return sizes


def is_complete(path: Path, expected_bytes: int) -> bool:
    return path.is_file() and path.stat().st_size == expected_bytes


def extract(archive: Path, name: str) -> None:
    """Extract one member through a .part file, so an interrupted run never looks finished."""
    part = archive.with_name(f"{name}.part")
    with zipfile.ZipFile(archive) as zf, zf.open(name) as src, open(part, "wb") as dst:
        shutil.copyfileobj(src, dst, COPY_BUFFER)  # zipfile checks the CRC at end of file
    part.replace(archive.with_name(name))


def fetch(api, name: str, expected_bytes: int) -> None:
    target = RAW_DIR / name
    if is_complete(target, expected_bytes):
        print(f"{name}: already complete, skipping")
        return

    try:
        api.competition_download_file(COMPETITION, name, path=str(RAW_DIR), quiet=False)
    except Exception as exc:
        response = getattr(exc, "response", None)
        if response is not None and "RulesAcceptanceRequired" in response.text:
            sys.exit(f"This Kaggle account has not accepted the competition rules yet: {RULES_URL}")
        raise
    archive = RAW_DIR / f"{name}.zip"
    if archive.exists():
        print(f"{name}: extracting ({archive.stat().st_size / GIB:.2f} GiB compressed)")
        extract(archive, name)

    if not is_complete(target, expected_bytes):
        actual = target.stat().st_size if target.exists() else 0
        raise RuntimeError(f"{name}: expected {expected_bytes} bytes, got {actual}")
    archive.unlink(missing_ok=True)
    print(f"{name}: OK, {expected_bytes} bytes")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--list", action="store_true", help="Show file sizes and free disk space, then exit.")
    args = parser.parse_args()

    from kaggle.api.kaggle_api_extended import KaggleApi

    api = KaggleApi()
    api.authenticate()
    sizes = remote_sizes(api)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    todo = [name for name in FILES if not is_complete(RAW_DIR / name, sizes[name])]
    # The archive and the extracted CSV exist side by side for a moment, so allow for twice the size.
    needed = 2 * sum(sizes[name] for name in todo)
    free = shutil.disk_usage(RAW_DIR).free
    for name in FILES:
        print(f"{name}: {sizes[name]} bytes ({sizes[name] / GIB:.2f} GiB)")
    print(f"Free disk: {free / GIB:.1f} GiB, needed at most: {needed / GIB:.1f} GiB")
    if args.list:
        return
    if free < needed:
        sys.exit("Not enough free disk space.")
    for name in FILES:
        fetch(api, name, sizes[name])


if __name__ == "__main__":
    main()
