import json
import struct
import subprocess
import time
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BINARY = ROOT / 'target/x86_64-unknown-linux-gnu/release/cpr-reset-planner'
IDENTITY = dict(instance_id='isolated-test', generation=1, incarnation='test-only')
ACCOUNT = dict(account_id='acct_demo', provider_id='openai', credential_revision=1,
               name='private@example.invalid', email='private@example.invalid',
               upstream_user_id='private-user', upstream_account_id='private-workspace',
               authentication_kind='oauth', enabled=True, plan_type='pro',
               credential_state='active', has_refresh_token=True)


def encode(data):
    return json.dumps(data, separators=(',', ':')).encode()


def send(meta, data=None, body=b''):
    prefix = b'' if data is None else encode(data)
    metadata = encode(dict(meta, data_bytes=len(prefix)))
    process.stdin.write(struct.pack('>IQ', len(metadata), len(prefix) + len(body)) + metadata + prefix + body)
    process.stdin.flush()


def receive():
    header, size = struct.unpack('>IQ', process.stdout.read(12))
    meta = json.loads(process.stdout.read(header))
    length = meta.get('data_bytes', 0)
    data = json.loads(process.stdout.read(length)) if length else None
    return meta, data, process.stdout.read(size - length)


def run(call_id, path, query='', scenario='normal'):
    context = dict(IDENTITY, call_id=call_id, stage='management', timeout_ms=45000,
                   resource_stream=False, resource_scope_id=f'test-{call_id}')
    send(dict(type='call', id=call_id, method='management.handle', context=context),
         dict(method='GET', path=path, query=query, content_type=None,
              headers=[dict(name='cookie', value=list(b'private-header'))]))
    callbacks, bodies = [], {}
    while True:
        meta, params, body = receive()
        if meta['type'] in ('suspend', 'callback_consumed'):
            continue
        if meta['type'] == 'resume':
            send(dict(meta, type='resumed'))
            continue
        if meta['type'] == 'result':
            assert meta['id'] == call_id and b'private' not in body and not bodies
            return params['status'], json.loads(body), callbacks
        assert meta['type'] == 'callback' and meta['parent_id'] == call_id
        method = meta['method']
        callbacks.append(method)
        result, payload = {}, b''
        if method == 'host.auth.list':
            request = json.loads(body)
            assert request['provider_id'] == 'openai' and request['limit'] == 200 and not params
            if request['cursor'] is None:
                payload = encode(dict(accounts=[ACCOUNT], next_cursor='acct_demo'))
            else:
                assert request['cursor'] == 'acct_demo'
                payload = encode(dict(accounts=[dict(ACCOUNT, account_id='acct_off', enabled=False),
                                                dict(ACCOUNT, account_id='acct_key', authentication_kind='api_key')],
                                      next_cursor=None))
        elif method == 'host.auth.get_runtime':
            assert not params and json.loads(body) == {'account_id': 'acct_demo'}
            account = ACCOUNT.copy()
            if 'host.http.dispatch' in callbacks:
                account['credential_revision'] = 2
                if scenario == 'rebind':
                    account['upstream_account_id'] = 'private-replacement'
            payload = encode(account)
        elif method == 'host.http.dispatch':
            assert not body and not params['headers'] and params['body'] == {'kind': 'empty'}
            assert params['method'] == 'GET' and params['settings'] is None and 0 < params['timeout_ms'] <= 16000
            first = callbacks.count(method) == 1
            endpoint = 'reset-credits' if first else 'personal-info'
            assert params['uri'] == f'/api/admin/accounts/{endpoint}?accountId=acct_demo'
            if first:
                data = dict(availableCount=1, credits=[dict(id='private-card', title='private-title',
                            status='available', expiresAt='2099-01-01T00:00:00Z', resetType='codex_rate_limits')])
            else:
                assert 'host.services.call' in callbacks
                data = dict(profile={'name': 'private-profile'}, subscription=dict(expiresAt='2099-02-01T00:00:00Z'))
            content = encode(dict(code=200, data=data))
            bodies[endpoint] = [content[:7], content[7:]]
            status = 429 if first and scenario == 'limit' else 200
            result = dict(status=status, version='HTTP/1.1', headers=[], body=dict(kind='handle', handle=endpoint),
                          response=None, session=False)
        elif method == 'host.http.body_read':
            chunks = bodies[params['handle']]
            result = dict(eof=not chunks, trailers=None)
            if chunks:
                payload = chunks.pop(0)
            else:
                del bodies[params['handle']]
        elif method == 'host.http.body_close':
            assert scenario == 'limit' and params['handle'] == 'reset-credits'
            del bodies[params['handle']]
        elif method == 'host.services.call':
            assert 'host.http.dispatch' in callbacks and not bodies and not body
            assert params == dict(operation='accounts.reset_credit_automation_status', input='acct_demo')
            result = {'Ok': dict(enabled=True, lead_minutes=10, weekly_trigger_remaining_percent=0,
                                 next_discovery_at=None, next_consume_at=None, last_result='pending')}
        elif method == 'host.data.quota.details':
            assert not params and json.loads(body) == {'account_id': 'acct_demo'}
            now = int(time.time()) * 1000
            windows = [dict(key=f'codex:{period}s', limit_id='codex', group='shortTerm', label='private-label',
                            window_seconds=period, used_percent=33, reset_at_ms=now + 600000, limit_reached=False)
                       for period in (604800, 18000)]
            payload = encode(dict(schema_version=1, account_id='acct_demo', observed_at_ms=now,
                                  windows=windows, limit_reached=False))
        else:
            raise AssertionError(f'unexpected callback: {method}')
        send(dict(type='result', id=meta['id']), result, payload)


with subprocess.Popen([BINARY], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={}) as process:
    try:
        send(dict(type='hello', handshake=dict(IDENTITY, protocol_version=7, artifact_sha256='a' * 64,
                  plugin_id='xiaoyu.reset-planner', contributes={'management': dict(
                      version=2, stages=['management'], id='xiaoyu.reset-planner.management')})), {})
        ready, _, _ = receive()
        assert ready['type'] == 'ready' and ready['protocol_version'] == 7
        status, data, calls = run(1, 'accounts')
        assert status == 200 and not data['partial'] and [row['enabled'] for row in data['accounts']] == [True, False]
        assert calls == ['host.auth.list'] * 2
        status, data, calls = run(3, 'snapshot', 'id=acct_demo&fresh=1')
        assert status == 200 and not data['issues'] and data['inventory']['count'] == 1
        assert data['automation']['threshold'] == 0 and data['automation']['result'] == 'pending'
        assert calls.count('host.http.dispatch') == 2 and calls.count('host.auth.get_runtime') == 3
        status, data, calls = run(5, 'history', 'id=acct_demo&days=28')
        assert status == 404 and not calls
        status, data, calls = run(7, 'snapshot', 'id=acct_demo', 'limit')
        assert status == 200 and data['inventory'] is None and data['subscription'] and data['issues']
        assert calls.count('host.http.body_close') == 1
        status, data, calls = run(9, 'snapshot', 'id=acct_demo', 'rebind')
        assert status == 409 and list(data) == ['error'] and 'host.services.call' not in calls
        status, data, calls = run(11, 'snapshot', 'id=acct_demo&id=acct_demo')
        assert status == 400 and not calls
        send(dict(type='shutdown'))
        assert process.wait(timeout=5) == 0
        print('PASS protocol v7: six requests; paged accounts, history rejected, split bodies, native GET order, '
              'OAuth revision, 429 close, rebind 409, duplicate query 400, redaction and callback allowlist')
    finally:
        if process.poll() is None:
            process.kill()
