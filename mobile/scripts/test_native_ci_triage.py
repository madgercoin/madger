import hashlib
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from native_ci_triage import inspect, protective_pause


def frame(pid, mode, distance, run='r'):
    state = {'runId': run, 'mode': mode, 'distance_m': distance}
    return line(pid, 'OFFLINE_FRAME', {'rendered': state, 'current': state})


def line(pid, kind, value):
    return f'12-10 19:48:46.077 {pid} {pid} I MadgerOfflineGame: LOG: MADGER_{kind} ' + json.dumps(value)


def stall(pid, ms=417):
    return line(pid, 'EXPEDITION_FRAME_STALL', {'phase': 'running', 'frameMs': ms, 'drawMs': 12})


class TriageTests(unittest.TestCase):
    def test_same_pid_and_run_pause(self):
        evidence = protective_pause('\n'.join([frame(7, 'running', 106), stall(7), frame(7, 'paused', 108)]), 'r')
        self.assertEqual((evidence['frame_ms'], evidence['paused_m']), (417, 108))

    def test_other_pid_run_threshold_and_intervening_draw_rejected(self):
        for tail in ([frame(8, 'paused', 108)], [frame(7, 'paused', 108, 'other')],
                     [frame(7, 'running', 107), frame(7, 'paused', 108)]):
            self.assertIsNone(protective_pause('\n'.join([frame(7, 'running', 106), stall(7), *tail]), 'r'))
        self.assertIsNone(protective_pause('\n'.join([frame(7, 'running', 106), stall(7, 400), frame(7, 'paused', 108)]), 'r'))
        self.assertIsNone(protective_pause('\n'.join([stall(7), frame(7, 'paused', 108)]), 'r'))

    def test_archive_hash_and_missing_evidence_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'x.zip'
            with zipfile.ZipFile(p, 'w') as z:
                z.writestr('report.json', '{}')
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                inspect(p, '0' * 64)
            with self.assertRaisesRegex(ValueError, 'Missing or ambiguous'):
                inspect(p, hashlib.sha256(p.read_bytes()).hexdigest())


if __name__ == '__main__':
    unittest.main()
