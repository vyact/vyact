const languages: [RegExp, string][] = [
    [/^#{1,6}\s/, 'md'],
    [/^(from |def |#)/, 'python'],
    [/^(import |const |function |class )/, 'tsx'],
    [/^(public |package )/, 'java'],
    [/^</, 'html'],
];

export function pastedTextFile({label, content}: {label: string; content: string}) {
    const start = content.trimStart();
    const lang = languages.find(([pattern]) => pattern.test(start))?.[1] ?? 'text';
    return {name: label, lang, code: content};
}
