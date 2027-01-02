"""Pre-backend migration. Only the final atomic selection write publishes a store."""
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import uuid
from functools import partial
from pathlib import Path

from config.models import ES_ARTIFACTS, ES_DOWNLOAD_BASE, ES_VERSION
from services.es_distribution import DISK_RESERVE_GIB, DISK_WATERMARKS, GIB, PLUGINS, detect_platform, extract
from services.es_lifecycle import ElasticsearchLifecycle, read_json, run, write_json

IMAGE = f'vyact-es-update:{ES_VERSION}'
DISK_RESERVE = DISK_RESERVE_GIB * GIB


def progress(stage, percent, **detail):
    print('ES_UPDATE ' + json.dumps(dict(stage=stage, percent=percent, version=ES_VERSION, **detail)), flush=True)


def eligible(version):
    return bool(re.fullmatch(r'9\.\d+\.\d+', version)) and (
        tuple(map(int, version.split('.'))) < tuple(map(int, ES_VERSION.split('.'))))


def download_native(root, home):
    name, kind = ES_ARTIFACTS[detect_platform()]
    url = f'{ES_DOWNLOAD_BASE}/{name}'
    with urllib.request.urlopen(url + '.sha512', timeout=12) as response:
        checksum = response.read(512).decode().split()[0]
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        archive = Path(tmp) / name
        digest = hashlib.sha512()
        with urllib.request.urlopen(url, timeout=25) as response, archive.open('wb') as output:
            total = int(response.headers.get('Content-Length', 0))
            written = 0
            while chunk := response.read(1 << 20):
                digest.update(chunk)
                output.write(chunk)
                written += len(chunk)
                if written % (4 << 20) == 0:
                    progress('download', 5 + min(34, int(34 * written / total)) if total else 5,
                             received=written, total=total)
        if digest.hexdigest() != checksum:
            raise ValueError('Invalid Elasticsearch checksum')
        progress('install', 40)
        extract(archive, kind, tmp)
        unpacked = Path(tmp) / f'elasticsearch-{ES_VERSION}'
        plugin = unpacked / 'bin' / ('elasticsearch-plugin.bat' if os.name == 'nt' else 'elasticsearch-plugin')
        run([str(plugin), 'install', '--batch', *PLUGINS], timeout=300)
        unpacked.rename(home)


def api(port, path='', method='GET', body=None, timeout=10):
    request = urllib.request.Request(f'http://127.0.0.1:{port}/{path}', method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={'Content-Type': 'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=timeout) as response:
        return json.load(response)


def wait_until_ready(service, attempts):
    for _ in range(attempts):
        if service.ready():
            return True
        time.sleep(1)
    return False


def verify_node(service, version, node):
    if not wait_until_ready(service, 120):
        raise RuntimeError('Elasticsearch did not become ready')
    info = service.request()
    if info['version']['number'] != version or info['name'] != node:
        raise RuntimeError('Unexpected Elasticsearch node')
    health = api(service.port, '_cluster/health?wait_for_status=yellow&timeout=60s', timeout=65)
    if health['timed_out'] or health['number_of_nodes'] != 1:
        raise RuntimeError('Cluster unavailable')
    nodes = api(service.port, '_nodes/plugins')['nodes']
    plugins = {p['name'] for p in next(iter(nodes.values()))['plugins']}
    if not set(PLUGINS) <= plugins:
        raise RuntimeError('Missing analysis plugins')


def inventory(port):
    api(port, '_refresh', 'POST')
    indices = api(port, '_cat/indices?format=json&expand_wildcards=all&h=index,status')
    counts = {}
    for item in indices:
        name = item['index']
        if name.startswith('.'):
            continue
        if item['status'] != 'open':
            raise RuntimeError('Closed index')
        result = api(port, f'{urllib.parse.quote(name, safe="")}/_search?size=0&track_total_hits=true')
        if result['_shards']['failed'] or result['timed_out']:
            raise RuntimeError('Index search failed')
        counts[name] = result['hits']['total']['value']
    return counts


def repository(port, name, location, readonly):
    api(port, '_snapshot/' + name, 'PUT', {'type': 'fs', 'settings': {
        'location': location, 'readonly': readonly}})


def ensure_disk_watermarks(port):
    settings = api(port, '_cluster/settings?flat_settings=true&include_defaults=true')
    durable = {**settings.get('defaults', {}), **settings.get('persistent', {})}
    transient = {key: None for key in DISK_WATERMARKS if key in settings.get('transient', {})}
    if not transient and all(durable.get(key) == value for key, value in DISK_WATERMARKS.items()):
        return
    # ES validates the three units together. Do not mix percentages and byte values.
    body = {'persistent': DISK_WATERMARKS}
    if transient:
        body['transient'] = transient
    if not api(port, '_cluster/settings', 'PUT', body).get('acknowledged'):
        raise RuntimeError('Elasticsearch did not acknowledge disk settings')


def configure_managed_disk(service):
    """Only change the verified local Vyact single-node cluster."""
    selection = read_json(service.selection_file) or {}
    if selection.get('mode') == 'native':
        home = Path(selection['home'])
        if home not in service.native_homes() or not (home / '.vyact_install_complete').exists():
            return False
        config = (home / 'config/elasticsearch.yml').read_text(encoding='utf-8')
        if not managed_native_owner(service, home, home.name.split('-')[1], native_data(config)):
            return False
    elif selection.get('mode') == 'docker':
        container = service.docker_container()
        if not container or not container['State']['Running']:
            return False
        version = container['Config']['Labels'].get('org.opencontainers.image.version')
        if not version or not matches_running_node(service, container, version):
            return False
        if len(service.request('_nodes?filter_path=nodes.*.name')['nodes']) != 1:
            return False
    else:
        return False
    ensure_disk_watermarks(service.port)
    return True


def check_restore_space(port, store_bytes):
    nodes = api(port, '_nodes/stats/fs?filter_path=nodes.*.fs.total')['nodes']
    disk = next(iter(nodes.values()))['fs']['total']
    if disk['available_in_bytes'] - store_bytes < DISK_RESERVE:
        raise RuntimeError('Insufficient headroom to restore Elasticsearch safely')


def migrate(source, target, state, location, start_source, start_target):
    name = state['node']
    repo = '_snapshot/' + name
    progress('backup', 50)
    start_source()
    verify_node(source, state['old'], name)
    expected = inventory(source.port)
    repository(source.port, name, location, False)
    try:
        snapshot = api(source.port, repo + '/backup?wait_for_completion=true', 'PUT', {}, 1800)
        if snapshot['snapshot']['state'] != 'SUCCESS':
            raise RuntimeError('Incomplete snapshot')
    finally:
        api(source.port, repo, 'DELETE')
    source.stop()
    progress('restore', 70)
    start_target()
    verify_node(target, ES_VERSION, name)
    repository(target.port, name, location, True)
    check_restore_space(target.port, state['store_bytes'])
    ensure_disk_watermarks(target.port)
    result = api(target.port, repo + '/backup/_restore?wait_for_completion=true', 'POST',
                 {'include_global_state': True}, 1800)
    if result['snapshot']['shards']['failed']:
        raise RuntimeError('Incomplete restore')
    # Restoring global state can bring back settings from the old cluster.
    ensure_disk_watermarks(target.port)
    api(target.port, repo, 'DELETE')
    progress('verify', 92)
    verify_node(target, ES_VERSION, name)
    if inventory(target.port) != expected:
        raise RuntimeError('Index counts changed')


def native_data(config):
    match = re.search(r'^path\.data: (.+)$', config, re.M)
    if not match:
        raise RuntimeError('Missing native Elasticsearch data path')
    return Path(match[1]).resolve()


def managed_native_owner(service, home, version, data):
    owner = read_json(service.owner_file)
    if (not owner or not owner.get('session') or owner.get('home') != str(home)
            or not service.matches_native_process(owner)):
        return None
    # ES runs a server JVM below the launcher (and cmd.exe on Windows).
    # The responding node must use the selected installation and the same store.
    info = service.request('_nodes/settings?filter_path=cluster_name,nodes.*.version,nodes.*.settings.path')
    nodes = list(info['nodes'].values())
    if info['cluster_name'] != 'vyact-es' or len(nodes) != 1 or nodes[0]['version'] != version:
        return None
    paths = nodes[0]['settings']['path']
    stores = paths['data'] if isinstance(paths['data'], list) else [paths['data']]
    if Path(paths['home']).resolve() != home or [Path(p).resolve() for p in stores] != [data]:
        return None
    return owner


def prepare_native_cutover(service, state, config):
    selection = state['selection']
    home = Path(selection['home'])
    if (read_json(service.selection_file) != selection
            or (home / 'config/elasticsearch.yml').read_text(encoding='utf-8') != config):
        raise RuntimeError('Native selection or configuration changed during update')
    owner = state.get('native_owner')
    if owner:
        if managed_native_owner(service, home, state['old'], native_data(config)) != owner:
            raise RuntimeError('Native Elasticsearch identity changed during update')
        if not service.stop_native_process(owner):
            raise RuntimeError('Could not stop the selected native launcher')
    if service.ready():
        raise RuntimeError('Elasticsearch endpoint is still in use')


def native(service, source, target, state, work):
    root = service.root
    old = Path(state['selection']['home'])
    home = root / f"elasticsearch-{ES_VERSION}-{state['node']}"
    data = work / 'data'
    repo = work / 'snapshot'
    config = (old / 'config/elasticsearch.yml').read_text(encoding='utf-8')
    current = native_data(config)
    if not current.is_dir() or root not in current.parents:
        raise RuntimeError('Unknown native data directory')
    size = sum(p.stat().st_size for p in current.rglob('*') if p.is_file())
    state['store_bytes'] = size
    if shutil.disk_usage(root).free < DISK_RESERVE + 4 * GIB + 2 * size:
        raise RuntimeError('Not enough space')
    progress('download', 5)
    download_native(root, home)
    data.mkdir()
    repo.mkdir()
    original_config = config
    config = re.sub(r'^path\.data: .*$', lambda _: 'path.data: ' + data.as_posix(), config, flags=re.M)
    config = re.sub(r'^node\.name: .*$', 'node.name: ' + state['node'], config, flags=re.M)
    config = re.sub(r'^path\.repo: .*\n?', '', config, flags=re.M)
    (home / 'config/elasticsearch.yml').write_text(config + '\npath.repo: ' + repo.as_posix() + '\n', encoding='utf-8')
    options = old / 'config/jvm.options.d/vyact.options'
    if options.exists():
        shutil.copyfile(options, home / 'config/jvm.options.d/vyact.options')
    (home / '.vyact_install_complete').touch()
    args = [f'-Ehttp.port={source.port}', '-Etransport.port=0', f'-Epath.repo={repo.as_posix()}',
            f"-Enode.name={state['node']}"]
    prepare_native_cutover(service, state, original_config)
    migrate(source, target, state, repo.as_posix(), lambda: source.start_native(old, args),
            lambda: target.start_native(home))


def docker_identity(container):
    return container['Id'], container['State']['StartedAt'], container['State']['Running']


def matches_running_node(service, container, version):
    config = container['Config']
    env = dict(entry.split('=', 1) for entry in config.get('Env', []) if '=' in entry)
    node = service.request()
    return (node['name'] == env.get('node.name', config['Hostname'])
            and node['cluster_name'] == 'rag-cluster'
            and node['version']['build_type'] == 'docker'
            and node['version']['number'] == version)


def prepare_docker_cutover(service, original, state):
    # The build can take minutes. Never stop a replacement or a restarted container.
    current = service.docker_container()
    if (not current or docker_identity(current) != docker_identity(original)
            or read_json(service.selection_file) != state['selection']):
        raise RuntimeError('Docker selection changed during update')
    if current['State']['Running']:
        if not matches_running_node(service, current, state['old']):
            raise RuntimeError('Unexpected Elasticsearch endpoint')
        run(['docker', 'stop', '--time', '90', current['Id']], timeout=105)
        stopped = service.docker_container()
        if not stopped or stopped['Id'] != current['Id'] or stopped['State']['Running']:
            raise RuntimeError('Original container did not stop')
    if service.ready():
        raise RuntimeError('Elasticsearch endpoint is still in use')


def docker(service, source, target, state, work, original):
    mounts = [m for m in original['Mounts'] if m['Destination'] == '/usr/share/elasticsearch/data']
    if len(mounts) != 1 or mounts[0]['Type'] != 'volume' or original['HostConfig'].get('AutoRemove'):
        raise RuntimeError('Unknown Docker storage')
    volume = mounts[0]['Name']
    node = state['node']
    repo = work / 'snapshot'
    repo.mkdir()
    if sys.platform.startswith('linux'):
        # The parent is private (0700). Docker's uid 1000 needs write access inside the bind mount.
        if os.getuid() == 0:
            os.chown(repo, 1000, -1)
        elif os.getuid() != 1000:
            repo.chmod(0o777)
    location = '/mnt/vyact-snapshot'
    usage = run(['docker', 'run', '--rm', '-v', volume + ':/data:ro', '--entrypoint', 'sh',
                 original['Image'], '-c', 'du -sk /data && df -Pk /data'], timeout=60).splitlines()
    size = int(usage[0].split()[0]) * 1024
    state['store_bytes'] = size
    docker_free = int(usage[-1].split()[3]) * 1024
    if (docker_free < DISK_RESERVE + 4 * GIB + size
            or shutil.disk_usage(work).free < DISK_RESERVE + 2 * size):
        raise RuntimeError('Not enough space')
    progress('download', 5)
    dockerfile = Path(__file__).resolve().parents[1] / 'Dockerfile'
    subprocess.run(['docker', 'build', '-t', IMAGE, '-'], input=dockerfile.read_bytes(), check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, timeout=600,
                   **({'creationflags': subprocess.CREATE_NO_WINDOW} if os.name == 'nt' else {}))
    progress('install', 40)
    prepare_docker_cutover(service, original, state)

    def launch(instance, image, store, suffix):
        name = node + suffix
        write_json(instance.selection_file, {'mode': 'docker', 'container': name})
        run(['docker', 'create', '--name', name, '--label', 'com.docker.compose.project=vyact',
             '--label', 'com.docker.compose.service=elasticsearch', '--ulimit', 'memlock=-1:-1',
             '-p', f'127.0.0.1:{instance.port}:9200', '-v', store + ':/usr/share/elasticsearch/data',
             '-v', f'{repo}:{location}' + (':ro' if instance is target else ''),
             '-e', 'ES_JAVA_OPTS=-Xms512m -Xmx512m', '-e', 'discovery.type=single-node',
             '-e', 'xpack.security.enabled=false', '-e', 'xpack.security.http.ssl.enabled=false',
             '-e', 'cluster.name=rag-cluster', '-e', 'node.name=' + node, '-e', 'path.repo=' + location, image])
        instance.start()
    migrate(source, target, state, location, lambda: launch(source, original['Image'], volume, '-backup'),
            lambda: launch(target, IMAGE, node + '-data', '-live'))


def staging(service, work, role, port, session):
    instance = ElasticsearchLifecycle(service.root, port, session)
    instance.selection_file = work / (role + '.json')
    instance.owner_file = work / (role + '-owner.json')
    return instance


def recover(service, state):
    work = service.root / state['node']
    for role, port in [('source', state['port']), ('target', service.port)]:
        instance = staging(service, work, role, port, state['session'])
        if instance.owner_file.exists():
            instance.stop()
            if instance.owner_file.exists() and instance.ready():
                raise RuntimeError('Cannot verify ownership of staged Elasticsearch')


def update_before_start(service):
    journal = service.root / 'es-update.json'
    state = read_json(journal)
    selection = read_json(service.selection_file)
    if state and state.get('pending'):
        if selection == state['selection']:
            recover(service, state)
        state['pending'] = False
        try:
            write_json(journal, state)
        except OSError:
            return
    ready = service.ready()
    if not selection:
        # Discovery can identify a live native home without requiring Docker.
        selection = service.discover(ready, None if ready else service.docker_container())
        if not selection:
            return
    attempts = state['attempts'] if state and state['version'] == ES_VERSION and state['selection'] == selection else 0
    if attempts and (attempts >= 3 or time.time() < state['time'] + 86400):
        return
    try:
        native_owner = None
        if selection['mode'] == 'native':
            home = Path(selection['home'])
            if home not in service.native_homes() or not (home / '.vyact_install_complete').exists():
                return
            old = home.name.split('-')[1]
            if not eligible(old):
                return
            if not ready:
                # A launcher may still be warming up while its HTTP endpoint is unavailable.
                # Do not launch a second JVM against the same data directory.
                existing = read_json(service.owner_file)
                if existing and existing.get('home') == str(home) and service.matches_native_process(existing):
                    ready = wait_until_ready(service, 30)
                    if not ready:
                        return
            if ready:
                config = (home / 'config/elasticsearch.yml').read_text(encoding='utf-8')
                native_owner = managed_native_owner(service, home, old, native_data(config))
                if not native_owner:
                    return
            update = native
        elif selection['mode'] == 'docker':
            container = service.docker_container()
            if not container or (ready and not container['State']['Running']):
                return
            old = container['Config']['Labels'].get('org.opencontainers.image.version', '')
            if not eligible(old) or (ready and not matches_running_node(service, container, old)):
                return
            update = partial(docker, original=container)
        else:
            return
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        state = dict(version=ES_VERSION, old=old, selection=selection, session=service.session,
                     node='vyact-' + uuid.uuid4().hex[:16], port=port, pending=True,
                     attempts=attempts + 1, time=time.time())
        if native_owner:
            state['native_owner'] = native_owner
        work = service.root / state['node']
        work.mkdir(mode=0o700)
        write_json(journal, state)
        progress('check', 2)
        source = staging(service, work, 'source', port, service.session)
        target = staging(service, work, 'target', service.port, service.session)
        update(service, source, target, state, work)
        owner = read_json(target.owner_file)
        candidate = read_json(target.selection_file)
        if not owner or owner.get('session') != service.session or not candidate:
            raise RuntimeError('Missing staged runtime identity')
        if read_json(service.selection_file) != selection:
            raise RuntimeError('Elasticsearch selection changed during migration')
        write_json(service.owner_file, owner)
        write_json(service.selection_file, candidate)
    except Exception as error:
        print(f'Elasticsearch update deferred: {error}', file=sys.stderr)
        if state and state.get('pending'):
            recover(service, state)
            progress('fallback', 0)
    else:
        progress('done', 100)
    if state and state.get('pending'):
        state['pending'] = False
        try:
            write_json(journal, state)
        except OSError as error:
            # Selection is authoritative. A pending journal is reconciled on next launch.
            print(f'Could not finalize update journal: {error}', file=sys.stderr)
