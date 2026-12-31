import unittest
from unittest.mock import AsyncMock, patch

from services.stock_analysis.chat_history import append_stock_conversation, get_stock_conversation, list_stock_conversations, delete_stock_conversations, scope_query


class StockChatHistoryTests(unittest.IsolatedAsyncioTestCase):
    async def test_delete_current_or_all_analysis_history(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        es.delete_by_query.return_value = {'deleted': 150}
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            for symbol in ('005930.KS', 'MARKET-KR', None):
                self.assertEqual(await delete_stock_conversations(symbol), {'deleted': 150})
                es.delete_by_query.assert_awaited_with(
                    index='stock_analysis_conversations', refresh=True,
                    query=scope_query(symbol) if symbol else {'match_all': {}})

    async def test_list_filters_by_symbol_and_omits_messages(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        es.search.return_value = {'hits': {'hits': [{'_id': 'chat', '_source': {'symbol': '005930', 'title': 'Question'}}]}}
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            result = await list_stock_conversations('005930.KS')
        self.assertEqual(result[0]['id'], 'chat')
        self.assertEqual(es.search.call_args.kwargs['query'], {'term': {'symbol': '005930'}})
        self.assertEqual(es.search.call_args.kwargs['source_excludes'], ['messages'])

    async def test_other_symbols_conversations_are_not_returned(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        es.get.return_value = {'_id': 'chat', '_source': {'symbol': '000660', 'messages': []}}
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            self.assertIsNone(await get_stock_conversation('005930', 'chat'))

    async def test_appends_turn_without_replacing_existing_messages(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            await append_stock_conversation('005930.KS', 'chat', 'Question', 'Answer')
        request = es.update.call_args.kwargs
        self.assertEqual(request['upsert']['symbol'], '005930')
        self.assertTrue(all(message['timestamp'] for message in request['script']['params']['messages']))
        self.assertEqual([{key: message[key] for key in ('role', 'content')} for message in request['script']['params']['messages']], [
            {'role': 'user', 'content': 'Question'}, {'role': 'assistant', 'content': 'Answer'},
        ])
        self.assertIn('addAll', request['script']['source'])

    async def test_market_history_includes_legacy_group_scopes(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        es.search.return_value = {'hits': {'hits': []}}
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            await list_stock_conversations('MARKET-KR')
        self.assertEqual(es.search.call_args.kwargs['query'], {'bool': {'should': [
            {'term': {'symbol': 'MARKET-KR'}}, {'prefix': {'symbol': 'G-KR-'}}], 'minimum_should_match': 1}})

    async def test_legacy_group_history_can_be_opened_only_in_same_market(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        es.get.return_value = {'_id': 'chat', '_source': {'symbol': 'G-KR-abc123', 'messages': []}}
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            self.assertIsNotNone(await get_stock_conversation('MARKET-KR', 'chat'))
            self.assertIsNone(await get_stock_conversation('MARKET-US', 'chat'))

    async def test_appending_legacy_group_history_uses_market_scope(self):
        es = AsyncMock()
        es.indices.exists.return_value = True
        with patch('services.stock_analysis.chat_history.get_es', return_value=es):
            await append_stock_conversation('G-KR-abc123', 'chat', 'Question', 'Answer')
        request = es.update.call_args.kwargs
        self.assertEqual(request['upsert']['symbol'], 'MARKET-KR')
        self.assertEqual(request['script']['params']['legacy_prefix'], 'G-KR-')
