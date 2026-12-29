import { AstUtils } from 'langium';
import { DefaultCompletionProvider, type CompletionAcceptor, type CompletionContext, type NextFeature } from 'langium/lsp';
import { isVarDecl, isClassDecl, isCrossRef, isCrossTarget, type ClassDecl, type Param } from './generated/ast.js';

const COMPLETION_KIND_VARIABLE = 6;

// Suggests the variables of the enclosing class (including inherited ones)
// where an expression operand or a local assignment target is expected,
// plus the class parameters and, after 'param.', the variables of the parameter's class.
export class RIVarCompletionProvider extends DefaultCompletionProvider {

    protected override completionFor(context: CompletionContext, next: NextFeature, acceptor: CompletionAcceptor) {
        const cls = AstUtils.getContainerOfType(context.node, isClassDecl);
        if (cls) {
            for (const name of this.candidateNames(cls, context, next)) {
                acceptor(context, { label: name, kind: COMPLETION_KIND_VARIABLE, sortText: '0' + name });
            }
        }
        return super.completionFor(context, next, acceptor);
    }

    private candidateNames(cls: ClassDecl, context: CompletionContext, next: NextFeature): string[] {
        if (this.followsDot(context)) {
            // 'obj.' — only the variables of the class of parameter 'obj'
            const node = context.node;
            const objName = isCrossRef(node) || isCrossTarget(node) ? node.obj : undefined;
            const paramClass = this.params(cls).find(p => p.name === objName)?.type.ref;
            return next.property === 'field' && paramClass ? this.variableNames(paramClass) : [];
        }
        const localName = next.property === 'name' && next.type === 'LocalRef';
        const localTarget = next.property === 'field' && next.type === 'LocalTarget';
        return localName || localTarget
            ? [...this.variableNames(cls), ...this.params(cls).map(p => p.name)]
            : [];
    }

    private followsDot(context: CompletionContext): boolean {
        return context.textDocument.getText().slice(0, context.tokenOffset).trimEnd().endsWith('.');
    }

    private params(cls: ClassDecl): Param[] {
        const seen = new Set<string>();
        const params: Param[] = [];
        const visited = new Set<ClassDecl>();
        for (let c: ClassDecl | undefined = cls; c && !visited.has(c); c = c.superClass?.ref) {
            visited.add(c);
            for (const p of c.params) {
                if (!seen.has(p.name)) { seen.add(p.name); params.push(p); }
            }
        }
        return params;
    }

    private variableNames(cls: ClassDecl): string[] {
        const names = new Set<string>();
        const visited = new Set<ClassDecl>();
        for (let c: ClassDecl | undefined = cls; c && !visited.has(c); c = c.superClass?.ref) {
            visited.add(c);
            for (const m of c.members) {
                if (isVarDecl(m)) names.add(m.name);
            }
        }
        return [...names];
    }
}
