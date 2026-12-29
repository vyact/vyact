import {describe, expect, it} from 'vitest';
import {groupContentParts, parseContent, renderMarkdown, splitStreamSafe} from './markdownUtils';

describe('renderMarkdown lists', () => {
    it('keeps expression meanings and examples inside their numbered item', () => {
        const html = renderMarkdown('1. **I’m going to + 동사**  \n   뜻: ~할 예정이에요.  \n   예: I’m going to eat rice.\n\n2. **I want to + 동사**\n   뜻: ~하고 싶어요.\n\nChoose a number');

        expect(html.match(/<ol class="markdown-list"/g)).toHaveLength(1);
        expect(html).toMatch(/<li value="1"[^>]*><strong>I’m going to \+ 동사<\/strong>\s*<br\/>뜻: ~할 예정이에요\.<br\/>예: I’m going to eat rice\.<\/li><li value="2"/);
        expect(html).toMatch(/<\/ol><div class="para-break"><\/div>Choose a number/);
    });

    it('keeps continuation paragraphs and returns from a nested list to its parent', () => {
        const html = renderMarkdown('1. Parent\n\n   Description\n   - Child\n     Child detail\n   Parent detail\n2. Next\nOutside');

        expect(html).toMatch(/Parent<div class="para-break"><\/div><br\/>Description/);
        expect(html).toMatch(/Child<br\/>Child detail<\/li><\/ul>Parent detail<\/li><li value="2"/);
        expect(html).toMatch(/Next<\/li><\/ol>Outside/);
    });

    it('keeps indented bullets inside their numbered parent and continues numbering', () => {
        const html = renderMarkdown('1. First\n   - Child A\n   - Child B\n2. Second');

        expect(html).toMatch(/<ol[^>]*><li value="1"[^>]*>First<ul[^>]*><li[^>]*>Child A<\/li><li[^>]*>Child B<\/li><\/ul><\/li><li value="2"[^>]*>Second<\/li><\/ol>/);
        expect(html).not.toContain('<br/>');
    });

    it('keeps checklist items and separate prose readable', () => {
        const html = renderMarkdown('- [ ] Pending\n- [x] Done\n\nNext paragraph');

        expect(html).toContain('<input type="checkbox" disabled');
        expect(html).toContain('checked');
        expect(html).toMatch(/<\/ul><div class="para-break"><\/div>Next paragraph/);
    });

    it('keeps numbered steps in one list across blank lines and nested bullets', () => {
        const html = renderMarkdown('1. First step\n2. A longer second step\n   - Detail A\n   - Detail B\n\n3. Third step\n\n4. Fourth step\n\nAfter the steps');

        expect(html.match(/<ol class="markdown-list"/g)).toHaveLength(1);
        expect(html).toMatch(/<li value="2"[^>]*>A longer second step<ul[^>]*>.*Detail A.*Detail B.*<\/ul><\/li><li value="3"/s);
        expect(html).toMatch(/<li value="3"[^>]*>Third step<\/li><li value="4"/);
        expect(html).toMatch(/<\/ol><div class="para-break"><\/div>After the steps/);
    });

    it('places checklist children below the parent task text', () => {
        const html = renderMarkdown('- [ ] Parent task\n  - Child detail\n- [x] Done task');

        expect(html).toMatch(/<li class="markdown-task-item"><span class="markdown-task-line">.*Parent task<\/span><\/span><ul[^>]*><li[^>]*>Child detail<\/li><\/ul><\/li>/s);
        expect(html).toContain('markdown-task-label--done');
    });

    it('keeps an indented child attached after a blank line', () => {
        const html = renderMarkdown('1. Parent\n\n  - Child\n2. Next');

        expect(html).toMatch(/<li value="1"[^>]*>Parent<ul[^>]*><li[^>]*>Child<\/li><\/ul><\/li><li value="2"/);
    });

    it('preserves distinct block and inline formats around lists', () => {
        const html = renderMarkdown('# Heading\n\nIntro with **bold**, `code`, [link](https://example.org/a_b), and $E=mc^2$.\n\n> First quote\n> Second quote\n\n---\n\n- [ ] Task\n- Item with *emphasis*\n\n$$a^2+b^2=c^2$$');

        expect(html).toContain('<h1');
        expect(html).toContain('<strong>bold</strong>');
        expect(html).toContain('<code');
        expect(html).toContain('href="https://example.org/a_b"');
        expect(html).toContain('katex');
        expect(html).toMatch(/<blockquote[^>]*>First quote<br\/>Second quote<\/blockquote>/);
        expect(html).toContain('<hr');
        expect(html).toContain('<input type="checkbox" disabled');
        expect(html).toContain('<em>emphasis</em>');
    });

    it('uses a bounded preview class for an image and keeps a long link intact', () => {
        const html = renderMarkdown('![Vyact icon](/vyact-icon.png)\n\n[문서_경로_설정_화면_사용_방법](https://example.org/docs/a_very_long_path_name_for_wrap_check)');

        expect(html).toContain('<img class="markdown-image" src="/vyact-icon.png" alt="Vyact icon" />');
        expect(html).not.toContain('alt="Vyact icon" /><br/>');
        expect(html).toContain('href="https://example.org/docs/a_very_long_path_name_for_wrap_check"');
        expect(html).toContain('>문서_경로_설정_화면_사용_방법</a>');
    });
});

describe('code file labels', () => {
    it('shows a project tree as text even when the model calls its fence Java', () => {
        const response = [
            'Project structure:',
            '```java',
            'pom.xml',
            'src/',
            '└── main/',
            '    ├── java/',
            '    └── resources/',
            '```',
        ].join('\n');
        const groups = groupContentParts(parseContent(response));

        expect(groups[1]).toMatchObject({
            type: 'codefiles',
            files: [{name: 'project-structure.txt', lang: 'text'}],
        });
    });

    it('uses a nearby properties filename and preserves Java class names', () => {
        const response = [
            'DemoApplication.java',
            '```java',
            'public class DemoApplication {}',
            '```',
            'application.properties',
            '```properties',
            'server.port=8080',
            '```',
        ].join('\n');
        const files = groupContentParts(parseContent(response))
            .filter(group => group.type === 'codefiles')
            .flatMap(group => group.files ?? []);

        expect(files.map(file => file.name)).toEqual(['DemoApplication.java', 'application.properties']);
    });

    it('removes shared fence indentation without changing relative code indentation', () => {
        const response = [
            'application.properties',
            '```properties',
            '   spring.application.name=DemoApplication',
            '   server.port=8080',
            '```',
            'DemoApplication.java',
            '```java',
            '   class DemoApplication {',
            '       void run() {}',
            '   }',
            '```',
        ].join('\n');
        const files = groupContentParts(parseContent(response))
            .filter(group => group.type === 'codefiles')
            .flatMap(group => group.files ?? []);

        expect(files[0].code.trimEnd()).toBe('spring.application.name=DemoApplication\nserver.port=8080');
        expect(files[1].code.trimEnd()).toBe('class DemoApplication {\n    void run() {}\n}');
    });
});


describe('fenced code boundaries', () => {
    it('preserves nested fences and blank table rows inside a longer fence', () => {
        const code = '```md\n| a | b |\n| - | - |\n\n| c | d |\n```\n';
        expect(parseContent('Before\n````\n' + code + '````\nAfter')).toEqual([
            {type: 'text', value: 'Before'},
            {type: 'code', value: code, lang: 'code'},
            {type: 'text', value: 'After'},
        ]);
    });
    it('ignores inline fence mentions and code strings when finding the closing fence', () => {
        const code = '// fences (``` or ~~~)\nconst pattern = /```.*?```/g;\n';
        const response = 'Fences (```) are text.\n```js\n' + code + '```\nDone';
        expect(parseContent(response)).toEqual([
            {type: 'text', value: 'Fences (```) are text.'},
            {type: 'code', value: code, lang: 'js'},
            {type: 'text', value: 'Done'},
        ]);
        expect(splitStreamSafe(response).pending).not.toBe('code');
    });
    it('requires a matching marker with sufficient length, including during streaming', () => {
        expect(parseContent('~~~~js\nhello\n~~~\n```\n~~~~~\nDone')[0]).toEqual({type: 'code', lang: 'js', value: 'hello\n~~~\n```\n'});
        expect(splitStreamSafe('Before\n````md\n```\nexample\n```')).toEqual({safe: 'Before\n', pending: 'code'});
    });
    it('preserves project and legacy code extraction', () => {
        expect(parseContent('```xml:vyproject\n<vyproject></vyproject>\n```')[0].type).toBe('project');
        expect(parseContent('{code}hello{code}')[0]).toEqual({type: 'code', value: 'hello', lang: 'code'});
    });
});

describe('inline code protection', () => {
    it('does not let an unmatched inline fence consume following paragraphs', () => {
        const html = renderMarkdown('Fences (```) are mentioned here.\n\n## Next heading\n\n`^[ \\t]*\\|[^\\r\\n]*\\|[ \\t]*$` matches **pipe rows**.\n\n- A `|` example');
        expect(html).toContain('Fences (```) are mentioned here.');
        expect(html).toMatch(/<h2[^>]*>Next heading<\/h2>/);
        expect(html).toMatch(/<code[^>]*>\^\[ \\t\]\*\\\|\[\^\\r\\n\]\*\\\|\[ \\t\]\*\$<\/code>/);
        expect(html).toContain('<strong>pipe rows</strong>');
        expect(html).not.toContain('<em>');
    });

    it('preserves literal backticks, formatting symbols, HTML, and dollar signs in code spans', () => {
        const html = renderMarkdown('``a `tick` **literal** <tag> $HOME`` and **bold**');
        expect(html).toMatch(/<code[^>]*>a `tick` \*\*literal\*\* &lt;tag&gt; \$HOME<\/code>/);
        expect(html).toContain('<strong>bold</strong>');
        expect(html).not.toContain('katex');
    });
});

it('renders escaped range tildes while preserving code and strikethrough', () => {
    const html = renderMarkdown('3\\~7월, **10\\~20%** and `3\\~7` and ~~old~~');
    expect(html).toContain('3~7월');
    expect(html).toContain('<strong>10~20%</strong>');
    expect(html).toContain('3\\~7</code>');
    expect(html).toContain('old</del>');
});
