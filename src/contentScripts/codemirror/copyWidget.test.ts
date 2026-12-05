import { markdown } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { vi, type Mocked } from 'vitest';

import { createEditorHarness } from '../../testUtils/editorHarness';
import { copyWidgetTheme, createCopyWidgetPlugin } from './copyWidget';
import { applyPluginSettings, createSettingsExtension } from './pluginSettings';
import type { PostMessageContext } from './types';

function createPostMessageContext(): Mocked<PostMessageContext> {
    return {
        postMessage: vi.fn().mockResolvedValue(undefined),
    };
}

function getCopyWidgetButton(): HTMLButtonElement {
    const button = document.querySelector('.cm-codeblock-copy-widget');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected copy widget button to be rendered.');
    }

    return button;
}

function getCopyWidgetButtons(): HTMLButtonElement[] {
    const buttons = Array.from(document.querySelectorAll('.cm-codeblock-copy-widget')).filter(
        (button): button is HTMLButtonElement => button instanceof HTMLButtonElement
    );

    if (buttons.length === 0) {
        throw new Error('Expected copy widget buttons to be rendered.');
    }

    return buttons;
}

function dispatchPointerDown(button: HTMLButtonElement, pointerType: string): void {
    const event = new Event('pointerdown', { bubbles: true });
    Object.defineProperty(event, 'pointerType', {
        value: pointerType,
    });
    button.dispatchEvent(event);
}

function dispatchPointerUp(button: HTMLButtonElement, pointerType: string): void {
    const event = new Event('pointerup', { bubbles: true });
    Object.defineProperty(event, 'pointerType', {
        value: pointerType,
    });
    button.dispatchEvent(event);
}

const gestureTestSettings = {
    enableLanguageAutocomplete: true,
    enableCopyWidget: true,
    enableLineNumbers: false,
    languages: [],
};

function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function createTitledBlockHarness(): ReturnType<typeof createEditorHarness> {
    const harness = createEditorHarness('```py title=math.py\nx = 1\n```\n|', {
        extensions: [
            markdown(),
            createSettingsExtension(),
            copyWidgetTheme,
            createCopyWidgetPlugin(createPostMessageContext()),
        ],
    });
    applyPluginSettings(harness.view, gestureTestSettings);
    return harness;
}

function pressOnOpeningLine(harness: ReturnType<typeof createEditorHarness>): void {
    harness.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    harness.view.dispatch({ selection: { anchor: 0 }, userEvent: 'select.pointer' });
}

describe('createCopyWidgetPlugin', () => {
    it('copies quoted fenced code without block quote markers', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('> ```txt\n> first line\n> second line\n> ```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            getCopyWidgetButton().click();

            expect(context.postMessage).toHaveBeenCalledWith({
                command: 'copyCodeBlock',
                text: 'first line\nsecond line',
            });
        } finally {
            harness.destroy();
        }
    });

    it('labels the button with the language only and hides the options', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```js ln start=3\nconst a = 1;\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const button = getCopyWidgetButton();
            expect(button.textContent).toBe('js');
            expect(button.getAttribute('aria-label')).toBe('Copy js code block');
            expect(harness.view.contentDOM.querySelector('.cm-line')?.textContent).toBe('```js');
        } finally {
            harness.destroy();
        }
    });

    it.each([
        ['a top-level block', '```py title="utils/math.py" ln\nx = 1\n```\n|', ''],
        ['a quoted block', '> ```py title="utils/math.py"\n> x = 1\n> ```\n|', '> '],
    ])('shows the title in place of the opening fence of %s', (_name, doc, prefix) => {
        const context = createPostMessageContext();
        const harness = createEditorHarness(doc, {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const openingLine = harness.view.contentDOM.querySelector('.cm-line');
            const title = openingLine?.querySelector<HTMLElement>('.cm-codeblock-title');
            expect(title?.textContent).toBe('utils/math.py');
            expect(title?.style.getPropertyValue('--cm-codeblock-copy-label-chars')).toBe('2');
            expect(openingLine?.textContent).toBe(`${prefix}utils/math.pypy`);
            expect(getCopyWidgetButton().textContent).toBe('py');
        } finally {
            harness.destroy();
        }
    });

    it('reveals the opening fence instead of the title while the cursor is on that line', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```py title=math.py\nx = 1\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            harness.view.dispatch({ selection: { anchor: 0 } });

            expect(document.querySelector('.cm-codeblock-title')).toBeNull();
            expect(harness.view.contentDOM.querySelector('.cm-line')?.textContent).toBe('```py title=math.py');
        } finally {
            harness.destroy();
        }
    });

    it('reveals opening fences covered by a selection while leaving untouched blocks rendered', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness(
            'before\n```py title=first.py\nx = 1\n```\nmiddle\n```js title=second.js\ny = 2\n```\n|',
            {
                extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
            }
        );

        try {
            applyPluginSettings(harness.view, gestureTestSettings);

            const { doc } = harness.view.state;
            // Select across the first block (from "before" to "middle"), not reaching the second block.
            harness.view.dispatch({
                selection: { anchor: doc.line(1).from, head: doc.line(5).to },
            });

            expect(document.querySelectorAll('.cm-codeblock-title')).toHaveLength(1);
            expect(document.querySelector('.cm-codeblock-title')?.textContent).toBe('second.js');
            expect(getCopyWidgetButtons()).toHaveLength(1);
            expect(harness.view.contentDOM.querySelectorAll('.cm-line')[1]?.textContent).toBe('```py title=first.py');

            // Selecting only inside the first block's body does not reveal its opening fence.
            harness.view.dispatch({
                selection: { anchor: doc.line(3).from, head: doc.line(3).to },
            });

            expect(document.querySelectorAll('.cm-codeblock-title')).toHaveLength(2);
            expect(getCopyWidgetButtons()).toHaveLength(2);
        } finally {
            harness.destroy();
        }
    });

    it('copies plain fenced code content unchanged', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```txt\nplain text\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const initialCursor = harness.getCursor();
            const button = getCopyWidgetButton();

            dispatchPointerDown(button, 'mouse');
            button.click();

            expect(context.postMessage).toHaveBeenCalledWith({
                command: 'copyCodeBlock',
                text: 'plain text',
            });

            expect(harness.getCursor()).toBe(initialCursor);
            expect(document.querySelector('.cm-codeblock-copy-widget')).not.toBeNull();
        } finally {
            harness.destroy();
        }
    });

    it('moves the cursor before copying for touch activations', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```txt\nplain text\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const button = getCopyWidgetButton();

            dispatchPointerDown(button, 'touch');
            dispatchPointerUp(button, 'touch');
            button.click();

            expect(context.postMessage).toHaveBeenCalledWith({
                command: 'copyCodeBlock',
                text: 'plain text',
            });

            expect(harness.getCursor()).toBe(harness.view.state.doc.line(2).from);
        } finally {
            harness.destroy();
        }
    });

    it('does not carry touch state into a later mouse click', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```txt\nplain text\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const initialCursor = harness.getCursor();
            const button = getCopyWidgetButton();

            dispatchPointerDown(button, 'touch');
            dispatchPointerUp(button, 'touch');
            dispatchPointerDown(button, 'mouse');
            button.click();

            expect(context.postMessage).toHaveBeenCalledWith({
                command: 'copyCodeBlock',
                text: 'plain text',
            });

            expect(harness.getCursor()).toBe(initialCursor);
        } finally {
            harness.destroy();
        }
    });

    it('moves the cursor for successive touch taps on different widgets', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```txt\nfirst\n```\n\n```js\nsecond\n```\n|', {
            extensions: [markdown(), createSettingsExtension(), copyWidgetTheme, createCopyWidgetPlugin(context)],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            const [firstButton] = getCopyWidgetButtons();
            assert(firstButton, 'Expected the first copy widget button.');

            dispatchPointerDown(firstButton, 'touch');
            dispatchPointerUp(firstButton, 'touch');
            firstButton.click();

            expect(context.postMessage).toHaveBeenNthCalledWith(1, {
                command: 'copyCodeBlock',
                text: 'first',
            });
            expect(harness.getCursor()).toBe(harness.view.state.doc.line(2).from);

            const [, updatedSecondButton] = getCopyWidgetButtons();
            assert(updatedSecondButton, 'Expected the second copy widget button after the update.');

            dispatchPointerDown(updatedSecondButton, 'touch');
            dispatchPointerUp(updatedSecondButton, 'touch');
            updatedSecondButton.click();

            expect(context.postMessage).toHaveBeenNthCalledWith(2, {
                command: 'copyCodeBlock',
                text: 'second',
            });
            expect(harness.getCursor()).toBe(harness.view.state.doc.line(6).from);
        } finally {
            harness.destroy();
        }
    });

    it('suppresses the widget for an opening fence line held by a non-primary cursor', () => {
        const context = createPostMessageContext();
        const harness = createEditorHarness('```txt\nfirst\n```\n\n```js\nsecond\n```\n|', {
            extensions: [
                markdown(),
                createSettingsExtension(),
                copyWidgetTheme,
                createCopyWidgetPlugin(context),
                EditorState.allowMultipleSelections.of(true),
            ],
        });

        try {
            applyPluginSettings(harness.view, {
                enableLanguageAutocomplete: true,
                enableCopyWidget: true,
                enableLineNumbers: false,
                languages: [],
            });

            // Both blocks show a copy widget when no cursor is on an opening fence line.
            expect(getCopyWidgetButtons()).toHaveLength(2);

            const firstOpeningLineFrom = harness.view.state.doc.line(1).from;
            const docEnd = harness.view.state.doc.length;

            // Primary cursor at the end of the doc; a secondary cursor on the first block's
            // opening fence. The first block's widget should be suppressed even though the
            // primary cursor is elsewhere.
            harness.view.dispatch({
                selection: EditorSelection.create(
                    [EditorSelection.cursor(firstOpeningLineFrom), EditorSelection.cursor(docEnd)],
                    1
                ),
            });

            const buttons = getCopyWidgetButtons();
            expect(buttons).toHaveLength(1);
            expect(buttons[0]).toHaveProperty('textContent', 'js');
        } finally {
            harness.destroy();
        }
    });

    describe('during a mouse gesture', () => {
        it('keeps the header until the mouse is released', async () => {
            const harness = createTitledBlockHarness();

            try {
                pressOnOpeningLine(harness);
                expect(document.querySelector('.cm-codeblock-title')).not.toBeNull();
                expect(document.querySelector('.cm-codeblock-copy-widget')).not.toBeNull();

                document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
                await nextFrame();

                expect(document.querySelector('.cm-codeblock-title')).toBeNull();
                expect(document.querySelector('.cm-codeblock-copy-widget')).toBeNull();
                expect(harness.view.contentDOM.querySelector('.cm-line')?.textContent).toBe('```py title=math.py');
            } finally {
                harness.destroy();
            }
        });

        it('keeps the header while dragging across a code block and reveals it on mouseup', async () => {
            const harness = createEditorHarness('before\n```py title=math.py\nx = 1\n```\nafter|', {
                extensions: [
                    markdown(),
                    createSettingsExtension(),
                    copyWidgetTheme,
                    createCopyWidgetPlugin(createPostMessageContext()),
                ],
            });
            applyPluginSettings(harness.view, gestureTestSettings);

            try {
                const { doc } = harness.view.state;
                harness.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
                harness.view.dispatch({
                    selection: { anchor: doc.line(1).from, head: doc.line(5).to },
                    userEvent: 'select.pointer',
                });

                expect(document.querySelector('.cm-codeblock-title')).not.toBeNull();
                expect(document.querySelector('.cm-codeblock-copy-widget')).not.toBeNull();

                document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
                await nextFrame();

                expect(document.querySelector('.cm-codeblock-title')).toBeNull();
                expect(document.querySelector('.cm-codeblock-copy-widget')).toBeNull();
                expect(harness.view.contentDOM.querySelectorAll('.cm-line')[1]?.textContent).toBe(
                    '```py title=math.py'
                );
            } finally {
                harness.destroy();
            }
        });

        it('reveals the header immediately when the selection changes by other means', () => {
            const harness = createTitledBlockHarness();

            try {
                pressOnOpeningLine(harness);
                harness.view.dispatch({ selection: { anchor: 1 }, userEvent: 'select' });

                expect(document.querySelector('.cm-codeblock-title')).toBeNull();
            } finally {
                harness.destroy();
            }
        });

        it('reveals the header immediately when the document changes', () => {
            const harness = createTitledBlockHarness();

            try {
                pressOnOpeningLine(harness);
                harness.view.dispatch({ changes: { from: harness.view.state.doc.length, insert: 'a' } });

                expect(document.querySelector('.cm-codeblock-title')).toBeNull();
            } finally {
                harness.destroy();
            }
        });
    });
});
