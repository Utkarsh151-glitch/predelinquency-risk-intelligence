"""GRU over a customer's monthly statements, giving one default logit per customer."""
import torch
from torch import nn

from ml.amex.sequences import N_CODES, PADDING


class StatementGRU(nn.Module):
    """Embeddings + projected numeric channels -> 2-layer GRU -> last statement or attention pooling -> MLP."""

    def __init__(self, n_channels: int, n_categorical: int, hidden: int = 128, layers: int = 2, dropout: float = 0.2,
                 embedding: int = 4, pooling: str = "last") -> None:
        super().__init__()
        if pooling not in ("last", "attention"):
            raise ValueError(f"Unknown pooling: {pooling}")
        self.pooling = pooling
        self.embeddings = nn.ModuleList(nn.Embedding(N_CODES, embedding, PADDING) for _ in range(n_categorical))
        self.project = nn.Sequential(nn.Linear(n_channels, hidden), nn.LayerNorm(hidden), nn.GELU())
        # Separate layers instead of nn.GRU(dropout=...): that option crashes Python at exit with CUDA on Windows
        # (torch 2.16.0+cu132), which would hide real failures behind a wrong exit code.
        sizes = [hidden + embedding * n_categorical, *[hidden] * (layers - 1)]
        self.gru = nn.ModuleList(nn.GRU(size, hidden, batch_first=True) for size in sizes)
        self.between = nn.Dropout(dropout)
        self.attention = nn.Linear(hidden, 1) if pooling == "attention" else None
        self.head = nn.Sequential(nn.LayerNorm(hidden), nn.Dropout(dropout), nn.Linear(hidden, hidden // 2),
                                  nn.GELU(), nn.Linear(hidden // 2, 1))

    def forward(self, x: torch.Tensor, c: torch.Tensor, length: torch.Tensor) -> torch.Tensor:
        """x: (batch, 13, channels), c: (batch, 13, categoricals), length: (batch,). Sequences are left-padded."""
        steps = torch.arange(x.shape[1], device=x.device)
        # Move the padding to the right, so the GRU reads the real statements first and never sees padding before them.
        order = (steps + (x.shape[1] - length)[:, None]) % x.shape[1]
        x = x.gather(1, order[:, :, None].expand(-1, -1, x.shape[2]))
        c = c.gather(1, order[:, :, None].expand(-1, -1, c.shape[2]))

        embedded = [e(c[:, :, i]) for i, e in enumerate(self.embeddings)]
        states = torch.cat([self.project(x), *embedded], dim=-1)
        for i, layer in enumerate(self.gru):
            states, _ = layer(states if i == 0 else self.between(states))
        if self.attention is None:
            last = (length - 1)[:, None, None].expand(-1, 1, states.shape[2])
            pooled = states.gather(1, last).squeeze(1)
        else:
            real = steps[None, :] < length[:, None]
            weight = self.attention(states).squeeze(-1).float().masked_fill(~real, float("-inf")).softmax(dim=1)
            pooled = (states * weight[:, :, None]).sum(dim=1)
        return self.head(pooled).squeeze(-1)
