"""Read-only diagnostics for retained Android CI ZIPs; never an acceptance gate."""
import argparse
import hashlib
import json
import re
import zipfile
from pathlib import Path


FRAME = re.compile(r'^\S+\s+\S+\s+(\d+)\s+\d+\s+[IW]\s+MadgerOfflineGame:.*?MADGER_(OFFLINE_FRAME|EXPEDITION_FRAME_STALL) (\{.*\})$')


def protective_pause(log, run_id):
    """Corroborate a stall and the next same-PID paused draw for one run."""
    if not isinstance(run_id, str) or not run_id:
        return None
    last, pending = {}, {}
    for line in log.splitlines():
        m = FRAME.match(line)
        if not m:
            continue
        pid, kind, raw = m.groups()
        try:
            value = json.loads(raw)
        except json.JSONDecodeError:
            last.pop(pid, None)
            pending.pop(pid, None)
            continue
        if kind == 'EXPEDITION_FRAME_STALL':
            previous = last.get(pid, {})
            pending.pop(pid, None)
            if (previous.get('runId') == run_id and previous.get('mode') == 'running'
                    and value.get('phase') == 'running'
                    and isinstance(value.get('frameMs'), (int, float))
                    and value['frameMs'] > 400):
                pending[pid] = (previous, value)
            continue
        rendered, current = value.get('rendered') or {}, value.get('current') or {}
        old = pending.pop(pid, None)
        if (old and rendered.get('runId') == current.get('runId') == run_id
                and rendered.get('mode') == current.get('mode') == 'paused'
                and rendered.get('distance_m') == current.get('distance_m')):
            previous, stall = old
            return {'pid': int(pid), 'last_running_m': previous.get('distance_m'),
                    'paused_m': rendered.get('distance_m'), 'frame_ms': stall['frameMs'],
                    'prior_draw_ms': stall.get('drawMs'), 'triangles': stall.get('triangles'),
                    'resolution_scale': stall.get('resolutionScale')}
        last[pid] = rendered if rendered.get('runId') == current.get('runId') and rendered.get('mode') == current.get('mode') else {}
    return None


def inspect(archive, expected_sha256):
    digest = hashlib.sha256(Path(archive).read_bytes()).hexdigest()
    if digest != expected_sha256:
        raise ValueError('CI archive SHA-256 mismatch')
    with zipfile.ZipFile(archive) as z:
        def read(name):
            if z.namelist().count(name) != 1:
                raise ValueError('Missing or ambiguous evidence: ' + name)
            return json.loads(z.read(name))
        report = read('report.json')
        classic = read('legacy-burrow/foreground-kill-observation.json')
        children = [name for name in z.namelist() if re.fullmatch(r'host-diagnostics/emulator-child-\d+\.json', name)]
        if len(children) != 1:
            raise ValueError('Expected one supervised emulator child')
        child = read(children[0])
        before = (report.get('motion_windows') or {}).get('initial-running', {}).get('before', {})
        phases = classic.get('inner_phases', [])
        hierarchy = [p for p in phases if p.get('phase') == 'public_hierarchy_call']
        hierarchy_ms = round((hierarchy[0]['finished'] - hierarchy[0]['started']) * 1000, 3) if len(hierarchy) == 1 else None
        return {'scope': 'diagnostic only; no acceptance or root-cause claim',
                'archive_sha256': digest, 'apk_sha256': report['apk_sha256'],
                'expedition_status': report['status'],
                'protective_pause_corroboration': protective_pause(z.read('logcat.txt').decode('utf-8', errors='replace'), before.get('run_id')),
                'classic_status': classic['status'], 'classic_error': classic.get('error'),
                'classic_hierarchy_ms': hierarchy_ms,
                'classic_deadline_s': classic['max_age_seconds'],
                'classic_force_stop_completed': 'force_stop_completed' in classic,
                'emulator_supervision_status': child['status'],
                'emulator_return_code': child.get('returnCode'),
                'emulator_signal': child.get('signal')}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--sha256', required=True)
    args = parser.parse_args()
    print(json.dumps(inspect(args.archive, args.sha256), indent=2))
