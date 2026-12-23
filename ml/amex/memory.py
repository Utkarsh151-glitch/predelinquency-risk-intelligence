"""Memory tracking for the data pipeline, so it can run on a 16 GB laptop."""
import threading

import psutil

GIB = 2**30
MIN_FREE_BYTES = 1 * GIB


class LowMemoryError(RuntimeError):
    pass


class MemoryTracker:
    """Samples this process's memory and the system's free memory in a background thread."""

    def __init__(self, interval: float = 0.05) -> None:
        self._process = psutil.Process()
        self._interval = interval
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._reset()

    def _reset(self) -> None:
        self.peak_rss = self._process.memory_info().rss
        self.min_free = psutil.virtual_memory().available

    def _run(self) -> None:
        while not self._stop.wait(self._interval):
            self.peak_rss = max(self.peak_rss, self._process.memory_info().rss)
            self.min_free = min(self.min_free, psutil.virtual_memory().available)

    def __enter__(self) -> "MemoryTracker":
        self._thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self._stop.set()
        self._thread.join()

    def lap(self) -> tuple[float, float]:
        """Return (peak process GiB, lowest free system GiB) since the last lap, then start a new one."""
        result = self.peak_rss / GIB, self.min_free / GIB
        self._reset()
        return result


def require_free_memory(limit: int = MIN_FREE_BYTES) -> None:
    free = psutil.virtual_memory().available
    if free < limit:
        raise LowMemoryError(
            f"Stopped: only {free / GIB:.2f} GiB of RAM is free (limit {limit / GIB:.2f} GiB). "
            "Close some applications and run the command again."
        )
