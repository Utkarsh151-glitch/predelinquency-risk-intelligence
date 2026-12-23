"""Train the GRU on the GPU. Fits on train, early-stops on validation. The test split is never read here.

Run from the repo root:
  python -m ml.amex.train_gru --name final --seed 42
  python -m ml.amex.train_gru --name last --set pooling=last     (try another setting)
  python -m ml.amex.train_gru --name final --estimate            (only predicts how long the run would take)

Each run is written to models/gru/<name>-seed<seed>/ (not in git): best.pt, val_predictions.npy and log.json.
"""
import argparse
import json
import math
import queue
import threading
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from ml.amex import schema as sc
from ml.amex import sequences as sq
from ml.amex.gru import StatementGRU
from ml.amex.memory import GIB, MemoryTracker, require_free_memory
from ml.amex.metrics import evaluate

OUT_DIR = sc.ROOT / "models" / "gru"
MAX_MINUTES = 60
# The final settings, chosen on validation. Longer schedules overfit after about five epochs.
CONFIG = {
    "hidden": 128, "layers": 2, "dropout": 0.4, "embedding": 4, "pooling": "attention",
    "batch_size": 512, "learning_rate": 2e-3, "weight_decay": 1e-2, "epochs": 6, "patience": 4,
}
MODEL_KEYS = ("hidden", "layers", "dropout", "embedding", "pooling")


def batches(data: sq.Sequences, size: int, rng: np.random.Generator | None = None, ahead: int = 8):
    """Read batches from disk in a background thread. Shuffled when rng is given, and then partial batches are dropped."""
    n = len(data.y)
    order = np.arange(n) if rng is None else rng.permutation(n)
    end = n if rng is None else n - n % size
    ready: queue.Queue = queue.Queue(ahead)
    stop = threading.Event()

    def put(item) -> bool:
        while not stop.is_set():
            try:
                ready.put(item, timeout=0.2)
                return True
            except queue.Full:
                continue
        return False

    def read() -> None:
        try:
            for start in range(0, end, size):
                rows = np.sort(order[start:start + size])
                arrays = (data.x[rows], data.c[rows], data.length[rows], data.y[rows])
                if not put([torch.from_numpy(np.ascontiguousarray(a)) for a in arrays]):
                    return
            put(None)
        except BaseException as error:  # hand the error to the training loop instead of hanging it
            put(error)

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    try:
        while (item := ready.get()) is not None:
            if isinstance(item, BaseException):
                raise item
            yield item
    finally:
        stop.set()
        reader.join()


def to_device(batch, device):
    x, c, length, y = batch
    if device.type == "cuda":
        x, c, length, y = (t.pin_memory().to(device, non_blocking=True) for t in (x, c, length, y))
    return x.float(), c.long(), length.long(), y.float()


def build_model(config: dict, n_channels: int, n_categorical: int) -> StatementGRU:
    return StatementGRU(n_channels, n_categorical, **{k: config[k] for k in MODEL_KEYS})


@torch.no_grad()
def predict(model: nn.Module, data: sq.Sequences, device: torch.device, size: int = 4096) -> np.ndarray:
    model.eval()
    logits = []
    for batch in batches(data, size):
        x, c, length, _ = to_device(batch, device)
        with torch.autocast(device.type, torch.float16, enabled=device.type == "cuda"):
            logits.append(model(x, c, length).float().cpu())
    return torch.sigmoid(torch.cat(logits)).double().numpy()


def set_seed(seed: int) -> None:
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    torch.backends.cudnn.benchmark = False
    torch.backends.cudnn.deterministic = True


def train(config: dict, seed: int, out_dir: Path, folder: Path = sq.SEQUENCES_DIR, device: str = "cuda",
          estimate_batches: int = 0, max_minutes: float = MAX_MINUTES) -> dict:
    """Train one model. With estimate_batches > 0, only time that many batches and return the predicted run time."""
    require_free_memory()
    device = torch.device(device)
    amp = device.type == "cuda"
    set_seed(seed)
    rng = np.random.default_rng(seed)
    data = sq.load("train", folder)
    model = build_model(config, data.x.shape[2], data.c.shape[2]).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), config["learning_rate"], weight_decay=config["weight_decay"])
    per_epoch = len(data.y) // config["batch_size"]
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, config["learning_rate"],
                                                   total_steps=per_epoch * config["epochs"], pct_start=0.15)
    scaler = torch.amp.GradScaler(device.type, enabled=amp)
    loss_function = nn.BCEWithLogitsLoss()
    if amp:
        torch.cuda.reset_peak_memory_stats()

    log = {"config": config, "seed": seed, "parameters": sum(p.numel() for p in model.parameters()), "epochs": []}
    best, waited, run_started = -math.inf, 0, time.perf_counter()
    with MemoryTracker() as memory:
        for epoch in range(1, config["epochs"] + 1):
            model.train()
            started, total, steps = time.perf_counter(), 0.0, 0
            data = sq.load("train", folder)  # reopening lets Windows drop the pages read in the last epoch
            for batch in batches(data, config["batch_size"], rng):
                x, c, length, y = to_device(batch, device)
                with torch.autocast(device.type, torch.float16, enabled=amp):
                    loss = loss_function(model(x, c, length), y)
                optimizer.zero_grad(set_to_none=True)
                scaler.scale(loss).backward()
                scaler.unscale_(optimizer)
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                before = scaler.get_scale()
                scaler.step(optimizer)
                scaler.update()
                if scaler.get_scale() >= before:  # the optimizer really stepped
                    schedule.step()
                total, steps = total + loss.detach(), steps + 1
                if steps % 200 == 0:
                    require_free_memory()
                if steps == estimate_batches:
                    total.item()
                    seconds = (time.perf_counter() - started) / steps * per_epoch
                    return {"epoch_seconds": seconds, "run_minutes": seconds * config["epochs"] / 60}
            train_loss = float(total) / steps
            train_seconds = time.perf_counter() - started
            val = sq.load("val", folder)
            probability = predict(model, val, device)
            metrics = evaluate(val.y, probability)
            peak, free = memory.lap()
            row = {"epoch": epoch, "train_loss": round(train_loss, 5), "train_seconds": round(train_seconds, 1),
                   "epoch_seconds": round(time.perf_counter() - started, 1),
                   "learning_rate": round(schedule.get_last_lr()[0], 7),
                   **{f"val_{k}": round(metrics[k], 5) for k in ("amex_metric", "normalized_gini", "top4_capture",
                                                                 "roc_auc", "brier")},
                   "gpu_peak_gib": round(torch.cuda.max_memory_allocated() / GIB, 3) if amp else None,
                   "gpu_reserved_gib": round(torch.cuda.max_memory_reserved() / GIB, 3) if amp else None,
                   "peak_process_gib": round(peak, 2), "min_free_ram_gib": round(free, 2)}
            log["epochs"].append(row)
            print(json.dumps(row), flush=True)
            if metrics["amex_metric"] > best:
                best, waited = metrics["amex_metric"], 0
                out_dir.mkdir(parents=True, exist_ok=True)
                torch.save({"model": model.state_dict(), "config": config, "n_channels": data.x.shape[2],
                            "n_categorical": data.c.shape[2]}, out_dir / "best.pt")
                np.save(out_dir / "val_predictions.npy", probability)
                log.update(best_epoch=epoch, metrics=metrics)
            else:
                waited += 1
            log["total_minutes"] = round((time.perf_counter() - run_started) / 60, 2)
            (out_dir / "log.json").write_text(json.dumps(log, indent=2))
            if waited >= config["patience"]:
                break
            if log["total_minutes"] / epoch * config["epochs"] > max_minutes and epoch == 1:
                raise RuntimeError(f"This run would take longer than {max_minutes} minutes")
    return log


def parse_changes(pairs: list[str]) -> dict:
    changes = {}
    for pair in pairs:
        key, value = pair.split("=", 1)
        if key not in CONFIG:
            raise SystemExit(f"Unknown setting: {key}")
        changes[key] = type(CONFIG[key])(value)
    return changes


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--name", required=True)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--set", nargs="*", default=[], metavar="KEY=VALUE")
    parser.add_argument("--estimate", action="store_true")
    args = parser.parse_args()
    if not torch.cuda.is_available():
        raise SystemExit("No CUDA GPU found")
    config = {**CONFIG, **parse_changes(args.set)}
    out_dir = OUT_DIR / f"{args.name}-seed{args.seed}"
    if args.estimate:
        print(json.dumps(train(config, args.seed, out_dir, estimate_batches=150)))
        return
    log = train(config, args.seed, out_dir)
    print(f"{out_dir.name}: best epoch {log['best_epoch']}, AmEx {log['metrics']['amex_metric']:.5f}, "
          f"{log['total_minutes']} min")


if __name__ == "__main__":
    main()
