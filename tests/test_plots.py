import numpy as np

from ml.amex.metrics import evaluate
from ml.amex.plots import calibration_plot


def test_calibration_plot_is_written(tmp_path):
    rng = np.random.default_rng(0)
    probability = rng.random(2000)
    report = {"model": "synthetic", "split": "val", "metrics": evaluate(rng.random(2000) < probability, probability)}
    calibration_plot(report, tmp_path / "figures" / "calibration.png")
    assert (tmp_path / "figures" / "calibration.png").read_bytes().startswith(b"\x89PNG")
