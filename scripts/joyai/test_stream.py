"""CPU checks for submission, backpressure, tail padding and failure handling."""
import unittest
from types import SimpleNamespace
import numpy as np
from run import stream, WIDTH, HEIGHT


class Echo:
    def __init__(self):
        self.queue = []
        self.pending = []
        self.closed = False

    def push_frame(self, frame, meta, *, drain_results):
        assert not drain_results and len(self.queue) < 2
        self.pending.append((frame, meta))
        if meta["seq"] == 0 or len(self.pending) == 8:
            self.submit(None)

    def submit(self, valid):
        frames, metas = zip(*self.pending)
        self.queue.append(SimpleNamespace(jpegs=frames, source_metas=metas, valid_count=valid))
        self.pending = []

    def flush_pending(self):
        if self.pending:
            valid = len(self.pending)
            self.pending.extend([self.pending[-1]] * (8 - valid))
            self.submit(valid)

    def inflight_chunks(self):
        return len(self.queue)

    def wait_async_result(self, timeout):
        return self.queue.pop(0)

    def close(self):
        self.closed = True


class TestStream(unittest.TestCase):
    def test_roundtrip(self):
        for count in (1, 8, 9, 48, 92):
            frames = (np.broadcast_to(np.uint8(i), (HEIGHT, WIDTH, 3)) for i in range(count))
            session = Echo()
            self.assertEqual([x[0, 0, 0] for x in stream(session, frames, count)], list(range(count)))
            self.assertTrue(session.closed)

    def test_missing_frame(self):
        session = Echo()
        with self.assertRaises(ValueError):
            list(stream(session, [], 1))
        self.assertTrue(session.closed)

    def test_out_of_order(self):
        session = Echo()
        session.push_frame(np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8), {"seq": 1}, drain_results=False)
        with self.assertRaises(ValueError):
            list(stream(session, [], 1))
        self.assertTrue(session.closed)


if __name__ == "__main__":
    unittest.main()
