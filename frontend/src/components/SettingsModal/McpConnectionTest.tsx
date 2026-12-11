import {useId, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {api} from '../../services/api';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import CustomSelect from '../CustomSelect/CustomSelect';

type ConnectionResult = Awaited<ReturnType<typeof api.testMcpConnection>>;
type ToolResult = Awaited<ReturnType<typeof api.testMcpTool>>;

function createArgumentsTemplate(schema?: Record<string, unknown>): string {
    const required = schema?.required;
    if (!Array.isArray(required)) return '{}';

    return JSON.stringify(Object.fromEntries(
        required.filter((name): name is string => typeof name === 'string').map(name => [name, '']),
    ), null, 2);
}

export default function McpConnectionTest({serverId, config}: {
    serverId: string;
    config: Record<string, unknown>;
}) {
    const {t} = useTranslation('settings');
    const argumentsId = useId();
    const [connection, setConnection] = useState<{config: typeof config; result: ConnectionResult}>();
    const [busy, setBusy] = useState<'connect' | 'call'>();
    const [selectedTool, setSelectedTool] = useState('');
    const [input, setInput] = useState('{}');
    const [invalidInput, setInvalidInput] = useState(false);
    const [confirmation, setConfirmation] = useState<{tool: string; args: Record<string, unknown>; config: typeof config}>();
    const [toolResult, setToolResult] = useState<ToolResult>();

    const result = connection?.config === config ? connection.result : undefined;
    const tool = result?.tools.find(candidate => candidate.name === selectedTool);

    const connect = async () => {
        setBusy('connect');
        setConnection(undefined);
        setToolResult(undefined);
        setInput('{}');
        setInvalidInput(false);
        try {
            const result = await api.testMcpConnection(serverId, config);
            setConnection({config, result});
            const firstTool = result.tools[0];
            setSelectedTool(firstTool?.name ?? '');
            setInput(createArgumentsTemplate(firstTool?.input_schema));
        } catch {
            setConnection({config, result: {status: 'failed', tools: []}});
        } finally {
            setBusy(undefined);
        }
    };

    const confirmToolCall = () => {
        if (!tool) return;
        try {
            const args = JSON.parse(input);
            if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error();
            setConfirmation({tool: tool.name, args, config});
        } catch {
            setInvalidInput(true);
        }
    };

    const runTool = async (call: NonNullable<typeof confirmation>) => {
        setConfirmation(undefined);
        if (call.config !== config) return;
        setBusy('call');
        setToolResult(undefined);
        try {
            setToolResult(await api.testMcpTool(serverId, call.config, call.tool, call.args));
        } catch {
            setToolResult({status: 'unconfirmed'});
        } finally {
            setBusy(undefined);
        }
    };

    return (
        <section className="mcp-test-panel">
            <div className="mcp-test-header">
                <button type="button" className="mcp-icon-btn" disabled={Boolean(busy)} onClick={() => void connect()}>
                    {t('mcp.connectionTest.button')}
                </button>
                <span role="status" className={result && result.status !== 'connected' ? 'mcp-err' : undefined}>
                    {busy === 'connect' ? t('mcp.connectionTest.pending') : result && t(
                        `mcp.connectionTest.${result.status}`, {count: result.tools.length},
                    )}
                </span>
            </div>
            {tool && result && (
                <>
                    <CustomSelect options={result.tools.map(({name}) => ({value: name, label: name}))}
                                  ariaLabel={t('mcp.connectionTest.tool')} value={selectedTool} disabled={Boolean(busy)}
                                  onChange={name => {
                                      setSelectedTool(name);
                                      const selected = result.tools.find(candidate => candidate.name === name);
                                      setInput(createArgumentsTemplate(selected?.input_schema));
                                      setInvalidInput(false);
                                      setToolResult(undefined);
                                  }}/>
                    {tool.description && <div className="mcp-desc">{tool.description}</div>}
                    <details key={tool.name}>
                        <summary>{t('mcp.connectionTest.schema')}</summary>
                        <pre className="mcp-test-json">{JSON.stringify(tool.input_schema, null, 2)}</pre>
                    </details>
                    <div className="mcp-field">
                        <label className="mcp-field-label" htmlFor={argumentsId}>{t('mcp.connectionTest.arguments')}</label>
                        <textarea className="mcp-input mcp-textarea" id={argumentsId} value={input}
                                  spellCheck={false} disabled={Boolean(busy)} aria-invalid={invalidInput}
                                  onChange={event => {
                                      setInput(event.target.value);
                                      setInvalidInput(false);
                                      setToolResult(undefined);
                                  }}/>
                    </div>
                    {invalidInput && <div role="alert" className="mcp-err">{t('mcp.connectionTest.invalidArguments')}</div>}
                    <div>
                        <button type="button" className="mcp-icon-btn" disabled={Boolean(busy)} onClick={confirmToolCall}>
                            {t('mcp.connectionTest.run')}
                        </button>
                    </div>
                </>
            )}
            <span role="status" className={toolResult && toolResult.status !== 'completed' ? 'mcp-err' : undefined}>
                {busy === 'call' ? t('mcp.connectionTest.running') : toolResult && t(
                    `mcp.connectionTest.${toolResult.status}`,
                )}
            </span>
            {toolResult?.result !== undefined && (
                <pre className="mcp-test-json">{JSON.stringify(toolResult.result, null, 2)}</pre>
            )}
            {confirmation?.config === config && (
                <ConfirmModal title={t('mcp.connectionTest.confirm', {tool: confirmation.tool})}
                              description={t('mcp.connectionTest.sideEffects')} actionLayout="horizontal"
                              options={[
                                  {label: t('mcp.cancel'), value: 'cancel'},
                                  {label: t('mcp.connectionTest.run'), value: 'run', variant: 'danger'},
                              ]}
                              onClose={() => setConfirmation(undefined)}
                              onSelect={value => {
                                  if (value === 'run') void runTool(confirmation);
                                  else setConfirmation(undefined);
                              }}/>
            )}
        </section>
    );
}
