import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from services import es_update as update
from services.es_lifecycle import ElasticsearchLifecycle, read_json, write_json


class UpdateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.service = ElasticsearchLifecycle(self.root, session='desktop')
        self.service.ready = Mock(return_value=False)
        home = self.root / 'elasticsearch-9.5.4'
        (home / 'bin').mkdir(parents=True)
        (home / 'config').mkdir()
        for name in ['bin/elasticsearch', 'bin/elasticsearch.bat', 'config/elasticsearch.yml', '.vyact_install_complete']:
            (home / name).touch()
        self.original = self.service.select('native', home)
        self.journal = self.root / 'es-update.json'

    def test_version_policy(self):
        self.assertTrue(update.eligible('9.5.9'))
        for version in [update.ES_VERSION, '9.10.0', '8.19.1', '10.0.0', '9.5.0-rc', '']:
            self.assertFalse(update.eligible(version))
        self.assertIn('elasticsearch:' + update.ES_VERSION, (Path(__file__).parents[1] / 'Dockerfile').read_text())

    def test_running_server_is_untouched(self):
        self.service.ready.return_value = True
        with patch.object(update, 'native') as migrate:
            update.update_before_start(self.service)
        migrate.assert_not_called()
        self.assertFalse(self.journal.exists())

    def test_failure_retains_original_and_limits_retries(self):
        with patch.object(update, 'native', side_effect=OSError('offline')) as migrate:
            for now in [0, 2, 86401, 172802, 259203]:
                with patch.object(update.time, 'time', return_value=now):
                    update.update_before_start(self.service)
        self.assertEqual(migrate.call_count, 3)
        self.assertFalse(read_json(self.journal)['pending'])
        self.assertEqual(read_json(self.service.selection_file), self.original)

    def test_crash_before_commit_recovers_only_staged_runtime(self):
        with patch.object(update, 'native', side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            update.update_before_start(self.service)
        with patch.object(update, 'recover') as recover:
            update.update_before_start(self.service)
            recover.assert_called_once()
        self.assertEqual(read_json(self.service.selection_file), self.original)

    def test_commit_publishes_staged_ownership_and_selection(self):
        selected = dict(mode='native', home=str(self.root / 'elasticsearch-9.6.0-staged'))
        def migrate(service, source, target, state, work):
            self.assertEqual(read_json(service.selection_file), self.original)
            write_json(target.selection_file, selected)
            target.record_owner(mode='native', pid=123)
        with patch.object(update, 'native', migrate):
            update.update_before_start(self.service)
        self.assertEqual(read_json(self.service.selection_file), selected)
        self.assertEqual(read_json(self.service.owner_file)['session'], 'desktop')
        state = read_json(self.journal)
        write_json(self.journal, dict(state, pending=True))
        with patch.object(update, 'recover') as recover:
            update.update_before_start(self.service)
            recover.assert_not_called()

    def test_changed_document_counts_reject_restore(self):
        source, target = Mock(), Mock()
        with patch.object(update, 'verify_node'), patch.object(update, 'repository'), \
             patch.object(update, 'api', return_value={'snapshot': {'state': 'SUCCESS', 'shards': {'failed': 0}}}), \
             patch.object(update, 'inventory', side_effect=[{'docs': 2}, {'docs': 1}]):
            with self.assertRaisesRegex(RuntimeError, 'counts'):
                update.migrate(source, target, dict(node='test', old='9.5.4'), '/snapshot', Mock(), Mock())
        source.stop.assert_called_once()

    def test_unowned_candidate_never_committed(self):
        with patch.object(update, 'native'):
            update.update_before_start(self.service)
        self.assertEqual(read_json(self.service.selection_file), self.original)
        self.assertFalse(self.service.owner_file.exists())

    def test_insufficient_disk_space_skips_download(self):
        data = self.root / 'data'
        data.mkdir()
        config = Path(self.original['home']) / 'config/elasticsearch.yml'
        config.write_text('path.data: ' + data.as_posix())
        with patch.object(update.shutil, 'disk_usage', return_value=Mock(free=0)), \
             patch.object(update, 'download_native') as download:
            update.update_before_start(self.service)
        download.assert_not_called()
        self.assertEqual(read_json(self.service.selection_file), self.original)
