import numpy as np
import pytest

torch = pytest.importorskip("torch")

from ml.amex import sequences as sq  # noqa: E402
from ml.amex import train_gru as tg  # noqa: E402
from ml.amex.gru import StatementGRU  # noqa: E402


def example(n=6, channels=5, categoricals=2, seed=0):
    rng = np.random.default_rng(seed)
    x = torch.tensor(rng.normal(size=(n, 13, channels)), dtype=torch.float32)
    c = torch.tensor(rng.integers(1, sq.N_CODES, (n, 13, categoricals)))
    return x, c, torch.tensor([1, 2, 5, 9, 12, 13][:n])


@pytest.mark.parametrize("pooling", ["last", "attention"])
def test_padding_never_changes_the_output(pooling):
    x, c, length = example()
    model = StatementGRU(5, 2, hidden=8, pooling=pooling).eval()
    before = model(x, c, length)
    for i, n in enumerate(length):  # overwrite the padded statements with noise
        x[i, :13 - n], c[i, :13 - n] = 99.0, 7
    assert torch.allclose(model(x, c, length), before, atol=1e-5)


@pytest.mark.parametrize("pooling", ["last", "attention"])
def test_padded_customer_matches_the_same_customer_without_padding(pooling):
    x, c, length = example()
    model = StatementGRU(5, 2, hidden=8, pooling=pooling).eval()
    alone = model(x[2:3, 8:], c[2:3, 8:], torch.tensor([5]))  # customer 2 has 5 statements
    assert torch.allclose(model(x, c, length)[2], alone[0], atol=1e-5)


def test_latest_and_oldest_statements_both_matter():
    x, c, length = example()
    model = StatementGRU(5, 2, hidden=8).eval()
    before = model(x, c, length)[5]
    for step in (0, 12):
        changed = x.clone()
        changed[5, step] += 3
        assert not torch.isclose(model(changed, c, length)[5], before, atol=1e-6)


@pytest.fixture
def folder(tmp_path):
    """Synthetic sequences where the last value of channel 0 carries the signal."""
    rng = np.random.default_rng(5)
    for split, n in (("train", 1200), ("val", 500)):
        x = rng.normal(size=(n, 13, 4)).astype(np.float16)
        arrays = {"x": x, "c": rng.integers(1, sq.N_CODES, (n, 13, 2)).astype(np.int8),
                  "length": rng.integers(1, 14, n).astype(np.int8), "idx": np.arange(n),
                  "y": (x[:, -1, 0] + 0.3 * rng.normal(size=n) > 0.7).astype(np.int8)}
        (tmp_path / split).mkdir()
        for name, array in arrays.items():
            np.save(tmp_path / split / f"{name}.npy", array)
    return tmp_path


def test_batches_cover_every_customer_once(folder):
    data = sq.load("train", folder)
    assert sum(len(b[3]) for b in tg.batches(data, 100)) == 1200
    shuffled = torch.cat([b[0][:, 0, 1] for b in tg.batches(data, 100, np.random.default_rng(0))])
    assert np.array_equal(np.sort(shuffled.numpy()), np.sort(np.asarray(data.x[:, 0, 1])))


def test_training_learns_and_saves_the_best_epoch(folder, tmp_path):
    config = {**tg.CONFIG, "hidden": 16, "batch_size": 100, "epochs": 6, "learning_rate": 1e-2, "dropout": 0.2,
              "pooling": "last"}
    log = tg.train(config, 1, tmp_path / "run", folder, device="cpu")
    assert log["metrics"]["roc_auc"] > 0.9
    assert log["metrics"]["amex_metric"] == pytest.approx(max(e["val_amex_metric"] for e in log["epochs"]), abs=1e-5)

    saved = torch.load(tmp_path / "run" / "best.pt", weights_only=True)
    model = tg.build_model(saved["config"], saved["n_channels"], saved["n_categorical"])
    model.load_state_dict(saved["model"])
    again = tg.predict(model, sq.load("val", folder), torch.device("cpu"))
    assert again == pytest.approx(np.load(tmp_path / "run" / "val_predictions.npy"), abs=1e-6)


def test_unknown_setting_is_rejected():
    assert tg.parse_changes(["hidden=256", "dropout=0.3"]) == {"hidden": 256, "dropout": 0.3}
    with pytest.raises(SystemExit):
        tg.parse_changes(["hiden=256"])
