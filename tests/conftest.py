"""A small synthetic file with the AmEx layout. No competition data is used in the tests."""
import csv
import datetime as dt
import random

import pytest

COLUMNS = ["customer_ID", "S_2", "P_2", "D_39", "B_1", "D_63", "D_64", "D_66", "D_68", "B_30", "B_38", "D_114",
           "D_116", "D_117", "D_120", "D_126", "R_1", "S_3"]


@pytest.fixture
def raw_files(tmp_path):
    rng = random.Random(7)
    rows, labels = [], []
    for i in range(60):
        customer = f"{i:064x}"
        labels.append([customer, int(rng.random() < 0.3)])
        for month in range(rng.randint(1, 13)):
            row = {c: f"{rng.uniform(-1, 2):.12f}" for c in COLUMNS}
            row.update({c: f"{rng.randint(0, 6)}.0" for c in ("D_66", "D_68", "B_30", "B_38", "D_114", "D_116",
                                                             "D_117", "D_120")})
            row.update(customer_ID=customer, S_2=(dt.date(2017, 3, 5) + dt.timedelta(days=30 * month)).isoformat(),
                       D_63=rng.choice(["CO", "CR", "CL", "XZ", "XM", "XL"]), D_64=rng.choice(["-1", "O", "R", "U", ""]),
                       D_126=rng.choice(["-1.0", "0.0", "1.0"]))
            if rng.random() < 0.4:
                row["D_39"] = row["D_66"] = ""
            rows.append([row[c] for c in COLUMNS])
    data_csv, labels_csv = tmp_path / "train_data.csv", tmp_path / "train_labels.csv"
    for path, header, body in ((data_csv, COLUMNS, rows), (labels_csv, ["customer_ID", "target"], labels)):
        with open(path, "w", newline="") as f:
            csv.writer(f, lineterminator="\n").writerows([header, *body])
    return data_csv, labels_csv, tmp_path / "processed", rows
