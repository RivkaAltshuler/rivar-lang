import { EmptyFileSystem, URI } from 'langium';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { StreamLanguage } from '@codemirror/language';
import { EditorView, ViewPlugin, type ViewUpdate, type DecorationSet, Decoration } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { createRIVarServices } from '../packages/language/src/rivar-module.js';
import { isVarDecl, isConstructiveAssignment, isLocalTarget, isCrossTarget,
         isNumLit, isBinOp, isLocalRef, isCrossRef, isCall, isUnaryMinus, isProgram,
         type ClassDecl, type ExprNode, type Program, type VarDecl, type ConstructiveAssignment
       } from '../packages/language/src/generated/ast.js';
import { RIVar, Signal, createObservable, combineLatest } from '../packages/language/src/rivarts/index.js';

// ---- Langium services ----

const { shared, RIVar: RIVarServices } = createRIVarServices(EmptyFileSystem);

// ---- Examples ----

const EXAMPLES: { name: string; code: string }[] = [
    {
        name: 'Bag + Pump (cross-object)',
        code: [
            'class Bag {',
            '    var amount',
            '    var volume',
            '    var conc',
            '',
            '    amount := volume * conc',
            '    volume := amount / conc',
            '    conc   := amount / volume',
            '}',
            '',
            'class Pump(bag: Bag) {',
            '    var dose',
            '    var duration',
            '',
            '    bag.amount := dose * duration',
            '}',
        ].join('\n'),
    },
    {
        name: 'DosingBag (inheritance)',
        code: [
            'class Bag {',
            '    var amount',
            '    var volume',
            '    var conc',
            '',
            '    amount := volume * conc',
            '    volume := amount / conc',
            '    conc   := amount / volume',
            '}',
            '',
            'class DosingBag extends Bag {',
            '    var prescrDose',
            '    var adminDuration',
            '',
            '    // Adds a second input stream to amount',
            '    // without replacing the inherited equations',
            '    amount := prescrDose * adminDuration',
            '}',
        ].join('\n'),
    },
    {
        name: 'Temperature converter',
        code: [
            'class Temp {',
            '    var celsius',
            '    var fahrenheit',
            '',
            '    fahrenheit := celsius * 1.8 + 32',
            '    celsius    := (fahrenheit - 32) / 1.8',
            '}',
        ].join('\n'),
    },
    {
        name: 'Rectangle',
        code: [
            'class Rectangle {',
            '    var width',
            '    var height',
            '    var area',
            '    var perimeter',
            '',
            '    area      := width * height',
            '    perimeter := (width + height) * 2',
            '}',
        ].join('\n'),
    },
];

// ---- Inheritance resolution ----

type ResolvedClass = {
    decl: ClassDecl;
    vars: VarDecl[];
    assignments: { assignment: ConstructiveAssignment; ownerCls: ClassDecl }[];
    params: ClassDecl['params'];
};

function resolveClass(cls: ClassDecl, program: Program): ResolvedClass {
    // Walk inheritance chain from base to derived
    const chain: ClassDecl[] = [];
    let current: ClassDecl | undefined = cls;
    while (current) {
        chain.unshift(current);
        const superName = current.superClass?.$refText;
        current = superName ? program.classes.find(c => c.name === superName) : undefined;
    }

    // Collect vars — own names shadow inherited ones
    const varsSeen = new Set<string>();
    const vars: VarDecl[] = [];
    for (const c of chain) {
        for (const m of c.members) {
            if (isVarDecl(m) && !varsSeen.has(m.name)) {
                varsSeen.add(m.name);
                vars.push(m);
            }
        }
    }

    // Collect all assignments from the chain
    const assignments: { assignment: ConstructiveAssignment; ownerCls: ClassDecl }[] = [];
    for (const c of chain) {
        for (const m of c.members) {
            if (isConstructiveAssignment(m)) {
                assignments.push({ assignment: m, ownerCls: c });
            }
        }
    }

    // Collect params from the chain (base class params are available in subclass)
    const paramsSeen = new Set<string>();
    const params: ClassDecl['params'] = [];
    for (const c of chain) {
        for (const p of c.params) {
            if (!paramsSeen.has(p.name)) {
                paramsSeen.add(p.name);
                params.push(p);
            }
        }
    }

    return { decl: cls, vars, assignments, params };
}

// ---- RIVar network ----

type Network = Map<string, RIVar<number>>; // key: "ClassName.varName"

function varKey(cls: string, v: string): string {
    return `${cls}.${v}`;
}

function buildNetwork(program: Program): Network {
    const net: Network = new Map();

    // Resolve each class (vars + full assignment chain)
    const resolved = program.classes.map(cls => resolveClass(cls, program));

    // First pass: create RIVar instances for all vars of all resolved classes
    for (const r of resolved) {
        for (const v of r.vars) {
            const key = varKey(r.decl.name, v.name);
            if (!net.has(key)) net.set(key, new RIVar<number>(key));
        }
    }

    // Second pass: wire assignments
    for (const r of resolved) {
        for (const { assignment, ownerCls: _ } of r.assignments) {
            const { target, expr } = assignment;

            let targetKey: string | undefined;
            if (isLocalTarget(target)) {
                // Resolve against the concrete class's var pool
                targetKey = varKey(r.decl.name, target.field);
            } else if (isCrossTarget(target)) {
                const param = r.params.find(p => p.name === target.obj);
                const typeName = param?.type.$refText;
                if (typeName) targetKey = varKey(typeName, target.field);
            }

            if (!targetKey || !net.has(targetKey)) continue;
            const targetVar = net.get(targetKey)!;

            const stream = buildExprStream(expr, r.decl.name, r.params, net);
            if (stream) targetVar.set(stream);
        }
    }

    return net;
}

type Params = ClassDecl['params'];
type OStream = import('../packages/language/src/rivarts/Observable.js').Observable<Signal<number>>;

// Collect all distinct reactive variable streams referenced in expr.
function collectRefs(expr: ExprNode, clsName: string, params: Params, net: Network, out: Map<string, OStream>): void {
    if (isNumLit(expr)) return;

    if (isLocalRef(expr)) {
        const key = varKey(clsName, expr.name);
        const rv = net.get(key);
        if (rv && !out.has(key)) out.set(key, rv);
        return;
    }

    if (isCrossRef(expr)) {
        const param = params.find(p => p.name === expr.obj);
        const typeName = param?.type.$refText;
        if (!typeName) return;
        const key = varKey(typeName, expr.field);
        const rv = net.get(key);
        if (rv && !out.has(key)) out.set(key, rv);
        return;
    }

    if (isUnaryMinus(expr)) { collectRefs(expr.operand, clsName, params, net, out); return; }
    if (isBinOp(expr))      { collectRefs(expr.left, clsName, params, net, out); collectRefs(expr.right, clsName, params, net, out); return; }
    if (expr.inner)          { collectRefs(expr.inner, clsName, params, net, out); return; }
}

// Evaluate expr as a pure function given a snapshot of variable values.
function evalExpr(expr: ExprNode, clsName: string, params: Params, vals: Map<string, number>): number | undefined {
    if (isNumLit(expr)) return expr.value;

    if (isLocalRef(expr)) return vals.get(varKey(clsName, expr.name));

    if (isCrossRef(expr)) {
        const param = params.find(p => p.name === expr.obj);
        const typeName = param?.type.$refText;
        if (!typeName) return undefined;
        return vals.get(varKey(typeName, expr.field));
    }

    if (isUnaryMinus(expr)) {
        const v = evalExpr(expr.operand, clsName, params, vals);
        return v === undefined ? undefined : -v;
    }

    if (isBinOp(expr)) {
        const l = evalExpr(expr.left,  clsName, params, vals);
        const r = evalExpr(expr.right, clsName, params, vals);
        if (l === undefined || r === undefined) return undefined;
        switch (expr.op) {
            case '+': return l + r;
            case '-': return l - r;
            case '*': return l * r;
            case '/': return r === 0 ? undefined : Number((l / r).toFixed(6));
        }
    }

    if (expr.inner) return evalExpr(expr.inner, clsName, params, vals);

    return undefined;
}

// Build a single reactive stream for expr — combineLatest over all refs, then evaluate.
function buildExprStream(expr: ExprNode, clsName: string, params: Params, net: Network): OStream | undefined {
    const refs = new Map<string, OStream>();
    collectRefs(expr, clsName, params, net, refs);

    if (refs.size === 0) {
        // Expression is a pure constant — not reactive
        return undefined;
    }

    const keys    = [...refs.keys()];
    const streams = [...refs.values()];

    return combineLatest(streams, (...sigs: Signal<number>[]) => {
        const vals = new Map<string, number>();
        for (let i = 0; i < keys.length; i++) {
            if (sigs[i].value === undefined) return new Signal<number>(undefined, []);
            vals.set(keys[i], sigs[i].value as number);
        }
        const result = evalExpr(expr, clsName, params, vals);
        // Provenance = union of all input provenances (no literals added)
        const provenance = [...new Set(sigs.flatMap(s => s.prioritySet))];
        return new Signal<number>(result, provenance);
    });
}

// ---- Form rendering ----

const formOutput = document.querySelector<HTMLElement>('#form-output')!;
let subscriptions: Array<{ unsubscribe(): void }> = [];

function fmt(n: number): string {
    return n.toFixed(6).replace(/\.?0+$/, '') || '0';
}

function renderForm(program: Program, net: Network) {
    subscriptions.forEach(s => s.unsubscribe());
    subscriptions = [];

    if (program.classes.length === 0) {
        formOutput.innerHTML = emptyState();
        return;
    }

    const resolved = program.classes.map(cls => resolveClass(cls, program));
    const sections: string[] = [];

    for (const r of resolved) {
        if (r.vars.length === 0) continue;
        const superTag = r.decl.superClass?.$refText
            ? `<span class="extends-tag">extends ${r.decl.superClass.$refText}</span>`
            : '';
        const rows = r.vars.map(v => {
            const key = varKey(r.decl.name, v.name);
            const id = key.replace('.', '-');
            return `<tr>
                <td class="field-name">${v.name}</td>
                <td><input class="field-input" data-key="${key}" type="number" step="any" placeholder="—" /></td>
                <td class="field-computed" id="computed-${id}"></td>
            </tr>`;
        }).join('');
        sections.push(`<div class="form-section">
            <div class="form-class-name">${r.decl.name}${superTag}</div>
            <table class="result-table"><tbody>${rows}</tbody></table>
        </div>`);
    }

    formOutput.innerHTML = sections.length ? sections.join('') : emptyState();

    // Wire inputs ↔ network
    for (const r of resolved) {
        for (const v of r.vars) {
            const key = varKey(r.decl.name, v.name);
            const rivar = net.get(key);
            if (!rivar) continue;

            const input    = formOutput.querySelector<HTMLInputElement>(`input[data-key="${key}"]`);
            const computed = formOutput.querySelector<HTMLElement>(`#computed-${key.replace('.', '-')}`);
            if (!input || !computed) continue;

            input.addEventListener('input', () => {
                const v = parseFloat(input.value);
                if (!isNaN(v)) rivar.next(new Signal(v));
            });

            const sub = rivar.subscribe((sig: Signal<number>) => {
                if (sig.value === undefined) return;
                const display = fmt(sig.value);
                if (document.activeElement !== input && input.value !== display) input.value = display;
                computed.textContent = display;
                computed.classList.add('computed-flash');
                setTimeout(() => computed.classList.remove('computed-flash'), 300);
            });
            subscriptions.push(sub);
        }
    }
}

function emptyState(): string {
    return `<div class="empty-state">
        <div class="empty-icon">:=</div>
        <strong>Write a class to see the form</strong>
        <span>Variables and their reactive values appear here</span>
    </div>`;
}

// ---- Parse and render ----

let lastSource = '';

function parseAndRender(source: string) {
    if (source === lastSource) return;
    lastSource = source;

    const parseError = document.querySelector<HTMLElement>('#parse-error')!;
    const result = RIVarServices.parser.LangiumParser.parse(source);

    if (result.lexerErrors.length || result.parserErrors.length) {
        parseError.textContent = [
            ...result.lexerErrors.map((e: { message: string }) => `Lex: ${e.message}`),
            ...result.parserErrors.map((e: { message: string }) => `Parse: ${e.message}`),
        ].join('\n');
        parseError.hidden = false;
        return;
    }
    parseError.hidden = true;

    if (!isProgram(result.value)) return;
    const net = buildNetwork(result.value);
    renderForm(result.value, net);
}

// ---- Syntax highlighting ----

const language = StreamLanguage.define({
    token(stream) {
        if (stream.match(/\/\/.*$/))  { stream.skipToEnd(); return 'comment'; }
        if (stream.match(/\/\*/))     { stream.skipToEnd(); return 'comment'; }
        if (stream.match(/\b(class|extends|var)\b/)) return 'keyword';
        if (stream.match(/:=/))       return 'operator';
        if (stream.match(/[0-9]+(\.[0-9]+)?/)) return 'number';
        if (stream.match(/[_a-zA-Z]\w*/)) return 'variableName';
        stream.next();
        return null;
    }
});

// ---- Completions (Langium CompletionProvider -> CodeMirror) ----

async function rivarCompletions(context: CompletionContext) {
    const line = context.state.doc.lineAt(context.pos);
    const uri = URI.parse('file:///browser-editor.rivar');
    const document = shared.workspace.LangiumDocumentFactory.fromString(context.state.doc.toString(), uri);
    await shared.workspace.DocumentBuilder.build([document], { validation: false });
    const completionList = await RIVarServices.lsp.CompletionProvider!.getCompletion(document, {
        textDocument: { uri: uri.toString() },
        position: { line: line.number - 1, character: context.pos - line.from }
    });
    if (!completionList?.items.length) return null;
    const items = completionList.items.map(item => {
        const edit = item.textEdit;
        const range = edit && ('replace' in edit ? edit.replace : edit.range);
        const from = range
            ? context.state.doc.line(range.start.line + 1).from + range.start.character
            : context.matchBefore(/\w+/)?.from ?? context.pos;
        const insertText = edit?.newText ?? item.insertText ?? item.label;
        return { from, completion: { label: item.label, type: item.kind === 14 ? 'keyword' : 'text', apply: insertText || undefined } };
    });
    return { from: Math.min(...items.map(i => i.from)), options: items.map(i => i.completion), filter: false };
}

// ---- Editor ----

const editorParent = document.querySelector<HTMLElement>('#editor')!;
const lineCount    = document.querySelector<HTMLElement>('#line-count')!;
const exampleSelect = document.querySelector<HTMLSelectElement>('#example-select')!;

// Populate dropdown
EXAMPLES.forEach((ex, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = ex.name;
    exampleSelect.appendChild(opt);
});

const propagationPlugin = ViewPlugin.fromClass(class {
    decorations: DecorationSet = Decoration.none;
    constructor(view: EditorView) { parseAndRender(view.state.doc.toString()); }
    update(update: ViewUpdate) { if (update.docChanged) parseAndRender(update.state.doc.toString()); }
}, { decorations: v => v.decorations });

const editor = new EditorView({
    parent: editorParent,
    doc: EXAMPLES[0].code,
    extensions: [
        basicSetup,
        language,
        propagationPlugin,
        autocompletion({ override: [rivarCompletions], activateOnTyping: true }),
        EditorView.contentAttributes.of({ spellcheck: 'false' }),
        EditorView.updateListener.of(update => {
            if (update.docChanged) lineCount.textContent = `${update.state.doc.lines} lines`;
        })
    ]
});

exampleSelect.addEventListener('change', () => {
    const ex = EXAMPLES[parseInt(exampleSelect.value)];
    if (!ex) return;
    lastSource = '';
    editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: ex.code }
    });
});

lineCount.textContent = `${editor.state.doc.lines} lines`;
