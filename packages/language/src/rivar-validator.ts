import type { ValidationAcceptor, ValidationChecks } from 'langium';
import type { RIVarAstType, ClassDecl, Program } from './generated/ast.js';
import type { RIVarServices } from './rivar-module.js';

export function registerValidationChecks(services: RIVarServices) {
    const registry = services.validation.ValidationRegistry;
    const validator = services.validation.RIVarValidator;
    const checks: ValidationChecks<RIVarAstType> = {
        ClassDecl: validator.checkClassDecl,
        Program: validator.checkProgram,
    };
    registry.register(checks, validator);
}

export class RIVarValidator {

    checkClassDecl = (cls: ClassDecl, accept: ValidationAcceptor): void => {
        // Duplicate var names within the same class
        const seen = new Set<string>();
        for (const member of cls.members) {
            if (member.$type === 'VarDecl') {
                if (seen.has(member.name)) {
                    accept('error', `Duplicate variable '${member.name}' in class '${cls.name}'.`, {
                        node: member,
                        property: 'name'
                    });
                }
                seen.add(member.name);
            }
        }
    };

    checkProgram = (program: Program, accept: ValidationAcceptor): void => {
        // Duplicate class names
        const seen = new Set<string>();
        for (const cls of program.classes) {
            if (seen.has(cls.name)) {
                accept('error', `Duplicate class name '${cls.name}'.`, {
                    node: cls,
                    property: 'name'
                });
            }
            seen.add(cls.name);
        }
    };
}
