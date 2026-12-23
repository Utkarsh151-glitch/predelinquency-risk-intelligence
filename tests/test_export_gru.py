import numpy as np
import pytest

torch = pytest.importorskip("torch")
ort = pytest.importorskip("onnxruntime")

from ml.amex import export_gru as eg  # noqa: E402
from ml.amex.gru import StatementGRU  # noqa: E402


@pytest.mark.parametrize("pooling", ["last", "attention"])
def test_onnx_gives_the_same_scores_for_any_batch_size(tmp_path, pooling):
    model = StatementGRU(5, 2, hidden=8, pooling=pooling).eval()
    eg.export(model, 5, 2, tmp_path / "m.onnx")
    session = ort.InferenceSession(tmp_path / "m.onnx", providers=["CPUExecutionProvider"])
    rng = np.random.default_rng(0)
    for n in (1, 7):
        x, c = rng.normal(size=(n, 13, 5)).astype(np.float32), rng.integers(1, 11, (n, 13, 2))
        length = rng.integers(1, 14, n)
        with torch.no_grad():
            expected = model(torch.from_numpy(x), torch.from_numpy(c), torch.from_numpy(length)).numpy()
        assert eg.onnx_logits(session, x, c, length) == pytest.approx(expected, abs=1e-5)
