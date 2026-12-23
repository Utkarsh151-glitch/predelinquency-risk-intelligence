"""Export a trained GRU to ONNX for CPU use and check that it gives the same scores as PyTorch.

Run from the repo root:  python -m ml.amex.export_gru models/gru/final-seed42
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch

from ml.amex import sequences as sq
from ml.amex.train_gru import build_model

CHECKED = 2_000
MAX_GAP = 1e-4


def load_model(run: Path) -> torch.nn.Module:
    saved = torch.load(run / "best.pt", map_location="cpu", weights_only=True)
    model = build_model(saved["config"], saved["n_channels"], saved["n_categorical"])
    model.load_state_dict(saved["model"])
    return model.eval()


def export(model: torch.nn.Module, n_channels: int, n_categorical: int, path: Path) -> None:
    example = (torch.zeros(2, sq.STEPS, n_channels), torch.ones(2, sq.STEPS, n_categorical, dtype=torch.long),
               torch.tensor([sq.STEPS, 3]))
    batch = torch.export.Dim("batch")
    torch.onnx.export(model, example, path, input_names=["x", "c", "length"], output_names=["logit"], dynamo=True,
                      external_data=False, dynamic_shapes=({0: batch}, {0: batch}, {0: batch}), verbose=False)


def onnx_logits(session: ort.InferenceSession, x, c, length) -> np.ndarray:
    return session.run(None, {"x": np.asarray(x, np.float32), "c": np.asarray(c, np.int64),
                              "length": np.asarray(length, np.int64)})[0]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    model, data = load_model(args.run), sq.load("val")
    path = args.run / "model.onnx"
    export(model, data.x.shape[2], data.c.shape[2], path)
    session = ort.InferenceSession(path, providers=["CPUExecutionProvider"])

    x, c, length = (np.asarray(a[:CHECKED]) for a in (data.x, data.c, data.length))
    with torch.no_grad():
        expected = model(torch.from_numpy(x).float(), torch.from_numpy(c).long(), torch.from_numpy(length).long())
    gap = float(np.abs(onnx_logits(session, x, c, length) - expected.numpy()).max())
    if gap > MAX_GAP:
        raise ValueError(f"ONNX and PyTorch scores differ by up to {gap:.6f}")
    started = time.perf_counter()
    for i in range(200):
        onnx_logits(session, x[i:i + 1], c[i:i + 1], length[i:i + 1])
    report = {"file_mib": round(path.stat().st_size / 2**20, 2), "customers_checked": CHECKED, "largest_logit_gap": gap,
              "ms_per_customer_cpu": round((time.perf_counter() - started) * 1000 / 200, 2)}
    (args.run / "onnx_report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report))


if __name__ == "__main__":
    main()
