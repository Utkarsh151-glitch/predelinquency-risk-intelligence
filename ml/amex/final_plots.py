"""ROC, precision-recall and calibration plots of the final evaluation, drawn from ml/metrics.json.

Run from the repo root:  python -m ml.amex.final_plots
"""
import argparse
import json
from pathlib import Path

from ml.amex import schema as sc
from ml.amex.plots import INK, MUTED, plt, style_axes

NAMES = {"lightgbm": "LightGBM", "gru": "GRU", "ensemble": "Ensemble"}
COLORS = {"lightgbm": "#257de0", "gru": "#f47230", "ensemble": "#00b894"}
DASH = (0, (4, 4))


def _figure(panels: int, title: str, subtitle: str):
    fig, axes = plt.subplots(1, panels, figsize=(5.2 * panels, 6), dpi=150)
    fig.subplots_adjust(left=0.07, right=0.98, bottom=0.17, top=0.78, wspace=0.22)
    fig.text(0.07, 0.94, title, color=INK, fontsize=14, fontweight="bold")
    fig.text(0.07, 0.895, subtitle, color=MUTED, fontsize=10)
    for ax in axes:
        style_axes(ax)
        ax.tick_params(pad=6)
        ax.locator_params(nbins=5)
    return fig, axes


def _panel(ax, title: str, xlabel: str, ylabel: str, xlim, ylim) -> None:
    ax.set(xlabel=xlabel, ylabel=ylabel, xlim=xlim, ylim=ylim)
    ax.set_title(title, loc="left", color=INK, fontsize=11)


def _save(fig, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, facecolor="white")
    plt.close(fig)


def _curve_plot(report: dict, path: Path, title: str, metric: str, x: str, y: str, labels, zoom) -> None:
    fig, axes = _figure(2, title, f"{report['customers']:,} customers of the {report['split']} split. The curves "
                        "nearly overlap, so the right panel zooms in.")
    curves = report["curves"]
    for ax, name, (xlim, ylim) in zip(axes, ("Full range", "Zoomed in"), (((0, 100), (0, 100)), zoom)):
        _panel(ax, name, *labels, xlim, ylim)
        for model, label in NAMES.items():
            ax.plot([100 * v for v in curves[x]], [100 * v for v in curves[model][y]], color=COLORS[model], linewidth=2,
                    label=f"{label} ({report['models'][model]['metrics'][metric]:.4f})")
    if metric == "roc_auc":
        axes[0].plot([0, 100], [0, 100], color=MUTED, linewidth=1, linestyle=DASH)
        axes[0].text(60, 52, "Random guessing", color=MUTED, fontsize=9)
    fig.legend(*axes[0].get_legend_handles_labels(), loc="lower center", ncol=3, frameon=False, labelcolor=INK,
               title={"roc_auc": "Area under the ROC curve", "pr_auc": "Average precision"}[metric])
    _save(fig, path)


def calibration_panels(report: dict, path: Path) -> None:
    fig, axes = _figure(3, f"Calibration on the {report['split']} split",
                        f"{report['customers']:,} customers in 10 equal groups per model. Relative to this subsampled "
                        "dataset, not real default rates.")
    for ax, (model, label) in zip(axes, NAMES.items()):
        result = report["models"][model]
        _panel(ax, f"{label} ({result['probability']})", "Predicted probability of default (%)",
               "Observed default rate (%)", (0, 100), (0, 100))
        ax.plot([0, 100], [0, 100], color=MUTED, linewidth=1, linestyle=DASH)
        ax.plot(*([100 * row[k] for row in result["calibration"]] for k in ("predicted", "observed")), linewidth=2,
                color=COLORS[model], marker="o", markersize=8, markeredgecolor="white", markeredgewidth=1.5,
                clip_on=False, zorder=3)
    fig.text(0.07, 0.04, "Dashed line: perfect calibration.", color=MUTED, fontsize=9)
    _save(fig, path)


def draw(report: dict, folder: Path) -> None:
    _curve_plot(report, folder / "roc.png", "ROC curves", "roc_auc", "false_positive_rate", "tpr",
                ("Non-defaulters flagged (%)", "Defaulters found (%)"), ((0, 20), (75, 100)))
    _curve_plot(report, folder / "pr.png", "Precision-recall curves", "pr_auc", "recall", "precision",
                ("Recall: defaulters found (%)", "Precision (%)"), ((50, 100), (40, 100)))
    calibration_panels(report, folder / "calibration.png")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--report", type=Path, default=sc.ROOT / "ml" / "metrics.json")
    parser.add_argument("--out", type=Path, default=sc.ROOT / "docs" / "figures")
    args = parser.parse_args()
    draw(json.loads(args.report.read_text(encoding="utf-8")), args.out)
    print(f"Wrote roc.png, pr.png and calibration.png to {args.out}")


if __name__ == "__main__":
    main()
