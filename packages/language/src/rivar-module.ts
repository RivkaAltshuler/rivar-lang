import { type Module, inject } from 'langium';
import {
    createDefaultModule,
    createDefaultSharedModule,
    type DefaultSharedModuleContext,
    type LangiumServices,
    type LangiumSharedServices,
    type PartialLangiumServices
} from 'langium/lsp';
import { RIVarGeneratedModule, RIVarGeneratedSharedModule } from './generated/module.js';
import { RIVarValidator, registerValidationChecks } from './rivar-validator.js';
import { RIVarCompletionProvider } from './rivar-completion.js';

export type RIVarAddedServices = {
    validation: {
        RIVarValidator: RIVarValidator
    }
}

export type RIVarServices = LangiumServices & RIVarAddedServices;

export const RIVarModule: Module<RIVarServices, PartialLangiumServices & RIVarAddedServices> = {
    lsp: {
        CompletionProvider: (services) => new RIVarCompletionProvider(services)
    },
    validation: {
        RIVarValidator: () => new RIVarValidator()
    }
};

export function createRIVarServices(context: DefaultSharedModuleContext): {
    shared: LangiumSharedServices,
    RIVar: RIVarServices
} {
    const shared = inject(
        createDefaultSharedModule(context),
        RIVarGeneratedSharedModule
    );
    const RIVar = inject(
        createDefaultModule({ shared }),
        RIVarGeneratedModule,
        RIVarModule
    );
    shared.ServiceRegistry.register(RIVar);
    registerValidationChecks(RIVar);
    if (!context.connection) {
        shared.workspace.ConfigurationProvider.initialized({});
    }
    return { shared, RIVar };
}
