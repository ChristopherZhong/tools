import { LitElement, html, css } from 'lit';
import { customElement, property, query } from 'lit/decorators.js';
import { EditorView, basicSetup } from 'codemirror';
import { placeholder } from '@codemirror/view';
import { json } from '@codemirror/lang-json';
import { foldAll, unfoldAll } from '@codemirror/language';
import { yaml } from '@codemirror/lang-yaml';
import { EditorSelection, EditorState, Extension } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { MergeView } from '@codemirror/merge';
import { linter, lintGutter } from '@codemirror/lint';
import { validateContent } from '../utils/validation';
import { propertyAnnotationsPlugin, annotationTheme } from '../utils/annotations';
import { schemaHoverExtension } from '../utils/schema-hover';

interface CapturedViewState {
  anchor: number;
  head: number;
  hasFocus: boolean;
}

@customElement('diff-component')
export class DiffComponent extends LitElement {
  @property({ type: String }) mode: 'json' | 'yaml' = 'json';
  @property({ type: String }) theme: 'light' | 'dark' = 'light';
  @property({ type: String }) original = '';
  @property({ type: String }) modified = '';
  @property({ type: Boolean, reflect: true }) compareExpanded = false;
  @query('#diff-container') container!: HTMLElement;

  private mergeView?: MergeView;
  private editorView?: EditorView;
  private rebuildGeneration = 0;
  // Last known scroll position of the active scroll container, updated on
  // scroll events. Rebuilds cannot read it back from the DOM: flipping
  // `compareExpanded` reflects to a host attribute synchronously, which
  // restyles the old view (losing its height constraint) and collapses its
  // scrollTop to 0 before `updated()` runs.
  private lastScrollTop = 0;
  private detachScrollTrack?: () => void;

  disconnectedCallback() {
    super.disconnectedCallback();
    this.destroyViews();
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      flex: 1 1 0%;
      min-height: 0;
      min-width: 0;
      max-width: 100%;
      height: 100%;
      width: 100%;
      overflow: hidden;
      box-sizing: border-box;
    }
    #diff-container {
      display: flex;
      flex-direction: column;
      flex: 1 1 0%;
      min-height: 0;
      min-width: 0;
      max-width: 100%;
      height: 100%;
      width: 100%;
      overflow: hidden;
      box-sizing: border-box;
    }

    /*
     * Scroll architecture:
     * - Collapsed: a single EditorView owns the scroll box (.cm-scroller).
     * - Expanded: a MergeView owns the scroll box (.cm-mergeView), as upstream
     *   @codemirror/merge intends: both panes share one vertical scroll
     *   position and CodeMirror inserts alignment spacers into the panes.
     *   The inner .cm-scroller elements must therefore keep CodeMirror's
     *   height:auto/overflow:visible merge styling — forcing each pane to
     *   scroll independently (and syncing scrollTop between panes, one of
     *   them hidden) makes large documents jump/rubber-band and breaks
     *   spacer alignment.
     */
    :host(:not([compareexpanded])) .cm-editor {
        height: 100% !important;
        width: 100% !important;
        display: flex !important;
        flex-direction: column !important;
        flex: 1 1 0% !important;
        min-width: 0 !important;
        min-height: 0 !important;
    }
    :host(:not([compareexpanded])) .cm-scroller {
        flex: 1 1 0% !important;
        min-height: 0 !important;
        min-width: 0 !important;
        overflow: auto !important;
        overscroll-behavior: contain;
    }
    .cm-mergeView {
        height: 100%;
        width: 100%;
        overflow: auto;
        overscroll-behavior: contain;
        /* Block (not flex): the editors wrapper must size to the tallest
           pane so this element becomes scrollable. A column-flex parent
           would shrink the wrapper to the viewport height. */
        display: block;
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
    }
    .cm-mergeViewEditors {
        display: flex;
        flex-direction: row;
        align-items: stretch;
        /* Grow with the tallest pane; .cm-mergeView is the scroll container. */
        height: auto;
        min-height: 100%;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .cm-mergeViewEditor {
        height: auto;
        flex: 1 1 0%;
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        box-sizing: border-box;
    }
    .cm-mergeViewEditor .cm-editor {
        width: 100%;
        display: flex;
        flex-direction: column;
        height: auto;
    }
    /* Ensure gutters and other elements don't break layout */
    .cm-mergeViewSpacer {
        width: 2px;
        background: var(--border);
        flex-shrink: 0;
    }
    .cm-gutters {
        display: flex;
        flex-direction: row;
    }
    .cm-line {
        white-space: pre-wrap !important;
    }

    /*
     * Persistent scrollbars: styled ::-webkit-scrollbar rules keep Blink/WebKit
     * scrollbars classic (non-overlay) so the thumb stays visible and draggable
     * instead of fading out; scrollbar-color/width cover Firefox.
     */
    :host(:not([compareexpanded])) .cm-scroller,
    .cm-mergeView {
        scrollbar-width: thin;
        scrollbar-color: rgba(130, 130, 130, 0.7) transparent;
        scrollbar-color: color-mix(in srgb, var(--text-muted, #888) 70%, transparent) transparent;
        scrollbar-gutter: stable;
    }
    :host(:not([compareexpanded])) .cm-scroller::-webkit-scrollbar,
    .cm-mergeView::-webkit-scrollbar {
        width: 12px;
        height: 12px;
    }
    :host(:not([compareexpanded])) .cm-scroller::-webkit-scrollbar-track,
    .cm-mergeView::-webkit-scrollbar-track {
        background: transparent;
    }
    :host(:not([compareexpanded])) .cm-scroller::-webkit-scrollbar-thumb,
    .cm-mergeView::-webkit-scrollbar-thumb {
        background-color: rgba(130, 130, 130, 0.55);
        background-color: color-mix(in srgb, var(--text-muted, #888) 55%, transparent);
        border: 3px solid transparent;
        background-clip: padding-box;
        border-radius: 8px;
    }
    :host(:not([compareexpanded])) .cm-scroller::-webkit-scrollbar-thumb:hover,
    .cm-mergeView::-webkit-scrollbar-thumb:hover {
        background-color: rgba(130, 130, 130, 0.85);
        background-color: color-mix(in srgb, var(--text-muted, #888) 85%, transparent);
        border: 3px solid transparent;
        background-clip: padding-box;
    }

    /* Diff highlights (only rendered in compare mode) */
    :host([compareexpanded]) .cm-merge-a .cm-changedLine,
    :host([compareexpanded]) .cm-deletedChunk {
        background-color: rgba(239, 68, 68, 0.15) !important;
    }
    :host([compareexpanded]) .cm-merge-b .cm-changedLine,
    :host([compareexpanded]) .cm-inlineChangedLine {
        background-color: rgba(34, 197, 94, 0.15) !important;
    }

    :host([compareexpanded]) .cm-merge-a .cm-changedText,
    :host([compareexpanded]) .cm-deletedText {
        background-color: rgba(239, 68, 68, 0.3) !important;
        text-decoration: line-through;
    }
    :host([compareexpanded]) .cm-merge-b .cm-changedText {
        background-color: rgba(34, 197, 94, 0.3) !important;
    }

    /* Line-based highlights (fallback/explicit) */
    :host([compareexpanded]) .cm-deletedLine {
        background-color: rgba(239, 68, 68, 0.15) !important;
        display: block;
    }
    :host([compareexpanded]) .cm-insertedLine {
        background-color: rgba(34, 197, 94, 0.15) !important;
        display: block;
    }

    /* Pane headers */
    .diff-headers {
      display: flex;
      background: var(--bg-sidebar, #1e1e1e);
      border-bottom: 1px solid var(--border, #333);
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted, #888);
      flex-shrink: 0;
      position: relative;
      align-items: center;
      min-height: 29px;
    }

    .diff-pane-title {
      flex: 1;
      padding: 6px 16px;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      min-width: 0;
    }

    .diff-pane-title:first-child {
      border-right: 1px solid var(--border, #333);
    }

    .diff-pane-title.modified-title {
      transition: max-width 0.3s ease, flex 0.3s ease, opacity 0.3s ease, padding 0.3s ease;
      overflow: hidden;
      white-space: nowrap;
      justify-content: flex-start;
    }

    :host(:not([compareexpanded])) .diff-pane-title.modified-title {
      max-width: 0 !important;
      flex: 0 0 0% !important;
      opacity: 0 !important;
      padding: 0 !important;
      pointer-events: none !important;
      border: none !important;
    }

    :host([compareexpanded]) .diff-pane-title.modified-title {
      max-width: 50% !important;
      flex: 1 1 0% !important;
      opacity: 1 !important;
      padding: 6px 16px !important;
    }

    .toggle-compare-btn {
      position: absolute;
      top: 50%;
      transform: translate(-50%, -50%);
      z-index: 10;
      background: var(--bg-card, #252526);
      color: var(--text-muted, #888);
      border: 1px solid var(--border, #333);
      border-radius: 4px;
      padding: 2px 6px;
      font-size: 11px;
      font-weight: bold;
      cursor: pointer;
      line-height: 1;
      transition: left 0.3s ease, background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    }

    :host(:not([compareexpanded])) .toggle-compare-btn {
      left: calc(100% - 16px);
    }

    :host([compareexpanded]) .toggle-compare-btn {
      left: 50%;
    }

    .toggle-compare-btn:hover {
      background: var(--border, #333);
      color: var(--text-main, #fff);
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.3);
    }

    .toggle-compare-btn:focus-visible {
      outline: 2px solid var(--accent, #007acc);
      outline-offset: 1px;
    }

    /* Dark theme adjustments */
    :host([compareexpanded][theme="dark"]) .cm-merge-a .cm-changedLine,
    :host([compareexpanded][theme="dark"]) .cm-deletedChunk {
        background-color: rgba(248, 113, 113, 0.2) !important;
    }
    :host([compareexpanded][theme="dark"]) .cm-merge-b .cm-changedLine,
    :host([compareexpanded][theme="dark"]) .cm-inlineChangedLine {
        background-color: rgba(74, 222, 128, 0.2) !important;
    }
    :host([compareexpanded][theme="dark"]) .cm-merge-a .cm-changedText,
    :host([compareexpanded][theme="dark"]) .cm-deletedText {
        background-color: rgba(248, 113, 113, 0.4) !important;
    }
    :host([compareexpanded][theme="dark"]) .cm-merge-b .cm-changedText {
        background-color: rgba(74, 222, 128, 0.4) !important;
    }
  `;

  private get primaryView(): EditorView | undefined {
    return this.mergeView?.a ?? this.editorView;
  }

  updated(changedProperties: Map<string, unknown>) {
    if (
      changedProperties.has('mode') ||
      changedProperties.has('theme') ||
      changedProperties.has('compareExpanded')
    ) {
      this.rebuildView();
      return;
    }

    if (changedProperties.has('original')) {
      const view = this.primaryView;
      if (view) this.syncViewDoc(view, this.original);
    }

    if (changedProperties.has('modified') && this.mergeView) {
      this.syncViewDoc(this.mergeView.b, this.modified);
    }
  }

  firstUpdated() {
    this.rebuildView();
  }

  private syncViewDoc(view: EditorView, text: string) {
    // Optimization: Fast O(1) length check skips doc.toString() rope allocations when content lengths differ,
    // and reuses doc.length directly when replacing view document content.
    const docLength = view.state.doc.length;
    if (text.length !== docLength || text !== view.state.doc.toString()) {
      view.dispatch({
        changes: { from: 0, to: docLength, insert: text }
      });
    }
  }

  private createExtensions(): Extension[] {
    const extensions: Extension[] = [
      basicSetup,
      EditorView.lineWrapping,
      this.mode === 'json' ? json() : yaml(),
      propertyAnnotationsPlugin,
      annotationTheme,
      schemaHoverExtension(this.mode),
      lintGutter(),
      linter(async (view) => await validateContent(view.state.doc.toString(), this.mode)),
    ];

    if (this.theme === 'dark') {
      extensions.push(oneDark);
    }

    return extensions;
  }

  private captureViewState(view?: EditorView): CapturedViewState | null {
    if (!view) return null;
    const selection = view.state.selection.main;
    return { anchor: selection.anchor, head: selection.head, hasFocus: view.hasFocus };
  }

  private restoreViewState(view: EditorView, captured: CapturedViewState | null) {
    if (!captured) return;
    const docLength = view.state.doc.length;
    const anchor = Math.min(Math.max(captured.anchor, 0), docLength);
    const head = Math.min(Math.max(captured.head, 0), docLength);
    view.dispatch({
      selection: EditorSelection.range(anchor, head)
    });
    if (captured.hasFocus) {
      view.focus();
    }
  }

  // Setting scrollTop synchronously on a just-created view is unreliable:
  // the scrollable overflow (and CodeMirror's first viewport measure) may
  // not exist yet, so the browser clamps it to 0 or CodeMirror overrides
  // it. Restore on the next frame, after layout/measurement has settled.
  private restoreScrollTop(getElement: () => HTMLElement | null, scrollTop: number) {
    const generation = ++this.rebuildGeneration;
    const attempt = (tries: number) => {
      if (generation !== this.rebuildGeneration) return;
      const element = getElement();
      if (!element) return;
      // The scrollable overflow may not exist until CodeMirror's first
      // measure/layout pass; assigning earlier would clamp to 0. Retry
      // until the target offset is reachable (bounded to ~1s of frames).
      const maxScrollTop = element.scrollHeight - element.clientHeight;
      if (maxScrollTop >= scrollTop || tries >= 60) {
        element.scrollTop = scrollTop;
      } else {
        requestAnimationFrame(() => attempt(tries + 1));
      }
    };
    requestAnimationFrame(() => attempt(0));
  }

  private trackScrollTop(element: HTMLElement) {
    this.detachScrollTrack?.();
    const onScroll = () => {
      this.lastScrollTop = element.scrollTop;
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    this.detachScrollTrack = () => element.removeEventListener('scroll', onScroll);
  }

  private destroyViews() {
    this.rebuildGeneration++;
    this.detachScrollTrack?.();
    this.detachScrollTrack = undefined;
    this.mergeView?.destroy();
    this.mergeView = undefined;
    this.editorView?.destroy();
    this.editorView = undefined;
    if (this.container) {
      this.container.replaceChildren();
    }
  }

  private rebuildView() {
    if (!this.container) return;

    const scrollTop = this.lastScrollTop;
    const originalState = this.captureViewState(this.primaryView);
    const modifiedState = this.captureViewState(this.mergeView?.b);

    this.destroyViews();
    const extensions = this.createExtensions();

    if (this.compareExpanded) {
      this.mergeView = new MergeView({
        a: {
          doc: this.original,
          extensions: [
              ...extensions,
              placeholder(`Type or paste original ${this.mode.toUpperCase()} content here...`),
              EditorView.editorAttributes.of({ 'aria-label': 'Original document content' }),
              EditorView.updateListener.of((update) => {
                  if (update.docChanged) {
                      const newContent = update.state.doc.toString();
                      if (newContent !== this.original) {
                          this.original = newContent;
                          this.dispatchEvent(new CustomEvent('original-changed', {
                              detail: { content: this.original }
                          }));
                      }
                  }
              })
          ]
        },
        b: {
          doc: this.modified,
          extensions: [
              ...extensions,
              placeholder(`Type or paste modified ${this.mode.toUpperCase()} content here...`),
              EditorView.editorAttributes.of({ 'aria-label': 'Modified document content' }),
              EditorView.updateListener.of((update) => {
                  if (update.docChanged) {
                      const newContent = update.state.doc.toString();
                      if (newContent !== this.modified) {
                          this.modified = newContent;
                          this.dispatchEvent(new CustomEvent('modified-changed', {
                              detail: { content: this.modified }
                          }));
                      }
                  }
              })
          ]
        },
        highlightChanges: true,
        gutter: true,
        parent: this.container,
        root: this.renderRoot as ShadowRoot
      });
      this.restoreViewState(this.mergeView.a, originalState);
      this.restoreViewState(this.mergeView.b, modifiedState);
      const mergeView = this.mergeView;
      this.trackScrollTop(mergeView.dom);
      this.restoreScrollTop(() => (this.mergeView === mergeView ? mergeView.dom : null), scrollTop);
    } else {
      this.editorView = new EditorView({
        state: EditorState.create({
          doc: this.original,
          extensions: [
            ...extensions,
            placeholder(`Type or paste original ${this.mode.toUpperCase()} content here...`),
            EditorView.editorAttributes.of({ 'aria-label': 'Original document content' }),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                const newContent = update.state.doc.toString();
                if (newContent !== this.original) {
                  this.original = newContent;
                  this.dispatchEvent(new CustomEvent('original-changed', {
                    detail: { content: this.original }
                  }));
                }
              }
            })
          ]
        }),
        parent: this.container,
        root: this.renderRoot as ShadowRoot
      });
      this.restoreViewState(this.editorView, originalState);
      const editorView = this.editorView;
      this.trackScrollTop(editorView.scrollDOM);
      this.restoreScrollTop(() => (this.editorView === editorView ? editorView.scrollDOM : null), scrollTop);
    }
  }

  foldAll() {
    const view = this.primaryView;
    if (view) foldAll(view);
    if (this.mergeView) foldAll(this.mergeView.b);
  }

  unfoldAll() {
    const view = this.primaryView;
    if (view) unfoldAll(view);
    if (this.mergeView) unfoldAll(this.mergeView.b);
  }

  private handleToggleCompare() {
    this.dispatchEvent(new CustomEvent('toggle-compare', {
      bubbles: true,
      composed: true
    }));
  }

  render() {
    return html`
      <div class="diff-headers">
        <div class="diff-pane-title">Original</div>
        <div class="diff-pane-title modified-title">Modified</div>
        <button
          type="button"
          class="toggle-compare-btn"
          @click="${this.handleToggleCompare}"
          title="${this.compareExpanded ? 'Collapse compare panel' : 'Expand compare panel'}"
          aria-label="${this.compareExpanded ? 'Collapse compare panel' : 'Expand compare panel'}"
          aria-expanded="${this.compareExpanded ? 'true' : 'false'}"
        >${this.compareExpanded ? '<<' : '>>'}</button>
      </div>
      <div id="diff-container"></div>
    `;
  }
}
