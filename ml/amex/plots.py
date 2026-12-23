"""Plots drawn from saved evaluation reports, never from typed-in numbers.

Run from the repo root:  python -m ml.amex.plots models/lgbm/val_report.json
"""
import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

BLUE, INK, MUTED, AXIS, GRID = "#257de0", "#191919", "#666666", "#c2c2c2", "#e7e7e7"


def style_axes(ax) -> None:
    ax.grid(color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(colors=MUTED, length=0)
    ax.xaxis.label.set_color(MUTED)
    ax.yaxis.label.set_color(MUTED)
    for side, spine in ax.spines.items():
        spine.set_visible(side in ("left", "bottom"))
        spine.set_color(AXIS)


def calibration_plot(report: dict, path: Path) -> None:
    table = report["metrics"]["calibration"]
    predicted, observed = ([100 * row[k] for row in table] for k in ("predicted", "observed"))
    fig, ax = plt.subplots(figsize=(6, 6), dpi=150)
    ax.plot([0, 100], [0, 100], color=MUTED, linewidth=1, linestyle=(0, (4, 4)))
    ax.text(98, 3, "Dashed line: perfect calibration", color=MUTED, fontsize=9, ha="right",
            bbox={"facecolor": "white", "edgecolor": "none", "pad": 2})
    ax.plot(predicted, observed, color=BLUE, linewidth=2, marker="o", markersize=8, markeredgecolor="white",
            markeredgewidth=1.5, clip_on=False, zorder=3)
    ax.set(xlim=(0, 100), ylim=(0, 100), aspect="equal", xlabel="Predicted probability of default (%)",
           ylabel="Observed default rate (%)")
    style_axes(ax)
    ax.set_title(f"{report['model']}: calibration on the {report['split']} split", loc="left", color=INK,
                 fontsize=12, fontweight="bold", pad=38)
    ax.text(0, 1.025, f"{report['metrics']['customers']:,} customers in {len(table)} equal groups.\nRelative to this "
            "subsampled dataset, not real default rates.", transform=ax.transAxes, color=MUTED, fontsize=9)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, facecolor="white", bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("report", type=Path)
    parser.add_argument("--out", type=Path, help="default: calibration.png next to the report")
    args = parser.parse_args()
    out = args.out or args.report.with_name("calibration.png")
    calibration_plot(json.loads(args.report.read_text(encoding="utf-8")), out)
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
