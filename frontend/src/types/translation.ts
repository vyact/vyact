export type Translator = (...args: [key: string] | [key: string, options: Record<string, unknown>]) => string;
