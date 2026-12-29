# rivar-lang

A language workbench for defining reactive domain models where **constructive assignment** is a first-class concept.

Built on [Langium](https://langium.org/) and [rivarts](https://github.com/RIVarX/rivarjs).

**Try it:** [the rivar-lang playground](https://rivkaaltshuler.github.io/rivar-lang/)

---

## Motivation

In standard reactive programming, assigning a new value to a variable replaces its previous definition. This *destructive* model breaks down in real-world domain models, where the same variable may legitimately receive contributions from multiple sources — including feedback cycles.

`rivar-lang` is based on the semantic model introduced in:

> Rivka Altshuler and David H. Lorenz. *Escaping the DAG Dogma: Toward Modular Reactive Architectures.* Onward! '26, ACM SIGPLAN, Oakland, CA, USA.

The core idea is **constructive assignment**: writing `X := expr` does not sever existing definitions of `X` — it adds a new input stream to `X`. The variable's value is the deterministic convergence of all assigned streams, resolved by a local provenance-based algorithm that naturally handles cycles and glitches.

---

## What this repository is

A proof-of-concept language toolchain. What exists today:

1. **A DSL** (`.rivar` files) for expressing reactive domain models with classes, inheritance and constructive assignments
2. **A [browser playground](https://rivkaaltshuler.github.io/rivar-lang/)** with a syntax-highlighting editor, autocompletion, parse errors, and a live form that renders the model as inputs and shows reactive propagation in action, built on `rivarts`

Planned (see *Development status*): merge policies, a generated data language as an alternative to the form, a code generator that compiles `.rivar` to TypeScript, and a VS Code extension.

---

## The Language

### Classes and variables

```rivar
class Bag {
    var amount
    var volume
    var conc

    amount := volume * conc
    volume := amount / conc
    conc   := amount / volume
}
```

Each `var` declares a reactive instance variable. The `:=` operator is **constructive** — multiple assignments to the same variable are all active simultaneously. When `volume` changes, `amount` recomputes; the provenance-based algorithm detects and discards the resulting cyclic echo, leaving the system in a consistent state.

### Cross-object assignment

A class can contribute to another class's variables by injecting a new input stream:

```rivar
class Pump(bag: Bag) {
    var dose
    var duration

    bag.amount := dose * duration
}
```

The `Pump` does not own `bag.amount` — it adds to it. `Bag`'s internal equations remain intact.

### Inheritance

Subclasses extend their parent's reactive definitions without replacing them:

```rivar
class DosingBag extends Bag {
    var prescrDose
    var adminDuration

    amount := prescrDose * adminDuration
}
```

`DosingBag` adds a new input stream to `amount`. The inherited equations `amount := volume * conc` etc. remain fully active.

---

## Architecture

```
.rivar source (CodeMirror editor in the browser)
    │
    ├─ Langium services          packages/language/src
    │     ├─ rivar.langium         grammar → AST
    │     ├─ rivar-validator.ts    duplicate variable / class names (not yet run by the playground)
    │     └─ rivar-completion.ts   completions: keywords, class names,
    │                              variables, parameters, 'param.' fields
    │
    └─ web/main.ts               playground
          ├─ resolveClass          inheritance chain → vars, assignments, params
          ├─ buildNetwork          one RIVar per Class.var; each := adds an input stream
          └─ renderForm            one input per var, bound to its RIVar
```

- The Langium services run directly in the browser (no language server process); the editor calls the `CompletionProvider` as a function. The same services can later back a VS Code language server.
- The network has one instance per class, so a parameter such as `bag: Bag` refers to the single `Bag` in the model.
- `rivarts` is embedded as a copy in `packages/language/src/rivarts/`, not installed from npm.
- The playground is built with Vite and deployed to GitHub Pages by `.github/workflows/deploy.yml`.

**Planned, not implemented:** a code generator that compiles `.rivar` to `model.ts` (pure domain layer, no UI dependency) plus a thin `ui-binding.ts` per UI framework, and a VS Code extension.

---

## Development status

This is a research proof-of-concept. The work is organized by topic, not by sequential phase. There is the base language, and the applications and integrations that present and use it.

### Language
The base language: grammar, semantics and checks.
- [x] Grammar: classes, vars, constructive assignment, inheritance, cross-object assignment
- [x] Arithmetic expressions (`+ - * /`, unary minus, parentheses)
- [x] Validator: duplicate variable and class names (implemented, but the playground only reports parse errors; it does not run validation)
- [ ] Function calls: parsed by the grammar, but not evaluated on `main` (`isCall` is not handled in `web/main.ts`)
- [ ] Conditional logic: `if/else` (or `? :`) and comparisons (`<`, `>`, `>=`, `<=`). Required for clinical usefulness, since dosing rules cannot be expressed without it
- [ ] Unit types (`mg`, `mL`, `kg`)

*Merge policies (pending investigation of rivarts semantics)*
- [ ] Understand exact behavior of each policy in rivarts (`Latest`, `Strict`, `Retractable`, `ConflictSignaling`)
- [ ] Add `with <Policy>` syntax per variable in the grammar

### Applications and Integrations
Ways to present the language and use it. Each builds on the base language.

#### Playground
The browser playground presents the idea. It has two modes over the same model.

*Form mode*
- [x] Editor plus a live form that shows reactive propagation, deployed at https://rivkaaltshuler.github.io/rivar-lang/
- [x] Completions (Langium `CompletionProvider` wired to CodeMirror)
- [ ] Vite dev server watching `.rivar` files (the playground edits source in the browser, not files on disk)
- [ ] Demonstrate merge-policy differences in the live form

*Language mode (a generated language as an alternative to the form)*
- [ ] Define the data-language syntax: values are entered per class field, numbers only for now (e.g. `Bag { amount = 100  volume = 300 }`)
- [ ] Generate the language from the class definitions: field names and classes come from the model, not from a fixed grammar
- [ ] LSP completions for it (class names, missing fields), so it competes with the form for ease of entry
- [ ] Automatic calculation in the editor: computed fields are filled in, and editing a value updates the dependent fields (same propagation approach as `langform-drug-poc`)
- [ ] Form / Language mode toggle
- [ ] Instance handling: more than one instance per class, references between instances (composition), and instance identity. Identity depends on the domain (e.g. patient and time for drug doses) and is more than name resolution, so naming instances is deferred

#### VS Code extension
Edit `.rivar` in a familiar tool.
- [ ] Language server entry point and extension package (the Langium services already exist, and the playground calls them directly)
- [ ] Live form preview inside VS Code

#### Code generator
Run the model outside the playground.
- [ ] Compile `.rivar` → `model.ts` (RIVar + lift, using rivarts)
- [ ] `ui-binding.ts` separation from domain model
- [ ] Reflect merge policies in the generated code

*Network building currently lives in `web/main.ts`; the branch `refactor/modularize-model` (not merged) splits it into `web/model.ts` and `rivar-semantics.ts`.*

### Domain Packages
- [ ] Reusable libraries of validated domain models (pharmacokinetics, fluid balance, weight-based dosing) that organizations can adopt, extend, and audit

---

## Vision: Domain Knowledge That Runs

### The Problem

In regulated domains — clinical medicine, pharmacology, medical devices, engineering — domain knowledge lives in Word documents, PDFs, and Excel spreadsheets. These artifacts describe relationships between variables ("dose = weight × 0.5 mg/kg, halved if renal function < 30 ml/min"), but they cannot be executed, validated, or version-controlled as logic. When the knowledge changes, documents drift. When two experts disagree, there is no formal representation of the disagreement.

### The Opportunity

`rivar-lang` is a language in which domain experts — not programmers — can write that knowledge directly:

```rivar
class Patient {
    var weight
    var renalFunction
}

class Drug {
    var dose
    dose := weight * 0.5
    dose := renalFunction < 30 ? weight * 0.25 : weight * 0.5
}
```

This is simultaneously:
- **Executable** — the playground renders a live form; change `weight`, see `dose` update instantly
- **Auditable** — every change is a git commit; who changed which equation, when, and why
- **Validatable** — conflicting equations are surfaced immediately, not discovered in production
- **Communicable** — the same file is both the specification and the running system

### The Target User

The primary user is not a software developer. It is a **domain expert** who currently maintains Excel models or Word documents describing complex interdependencies. The language is designed to be readable and writable by that person directly, without a programmer as intermediary.

### Product Direction

The order and status of the work are tracked in *Development status* above; the headings below only describe the product intent.

**Playground (current)** — Development status, Applications and Integrations → Playground
A browser-based editor where domain experts write `.rivar` models and see a reactive form immediately. Demonstrates the concept; suitable for workshops, demos, and research validation.

**VSCode Extension** — Development status, Applications and Integrations → VS Code extension
Edit `.rivar` files locally with syntax highlighting, error detection, and live form preview. Enables domain experts to work in a familiar tool with version control.

**Conditional Logic and Types** — Development status, Language
Add `if/else`, comparisons (`<`, `>`, `>=`), and unit types (`mg`, `mL`, `kg`). This is the threshold for clinical usefulness — without conditionals, dosing rules cannot be expressed.

**Merge Policies** — Development status, Language → Merge policies
When two sources assign to the same variable and disagree, what happens? The language exposes this explicitly:
```rivar
var dose with StrictConflict    // error if two sources disagree
var amount with Priority(pump)  // pump's value wins
```
This turns disagreements between domain experts into first-class language constructs rather than silent data corruption.

**Domain Packages** — Development status, Domain Packages
Reusable libraries of validated domain models (pharmacokinetics, fluid balance, weight-based dosing) that organizations can adopt, extend, and audit.

### Why This Approach

Existing tools force a choice: either use a general-purpose programming language (requires a developer) or use a constraint solver (requires surrendering encapsulation to a centralized planner). `rivar-lang` is neither. It is a language designed around the semantic insight that cyclic dependencies are convergence points, not errors — which means domain experts can express bidirectional relationships naturally, without workarounds, and without exposing the topology to a global coordinator.

The theoretical foundation is published and peer-reviewed. The implementation is open source.

---

## Related

- [rivarts](https://github.com/RIVarX/rivarjs) — the runtime library this compiles to
- [langform-drug-poc](https://github.com/RIVarX/rivarjs) — earlier proof-of-concept using a fixed drug-administration form
- Onward! '26 paper — the theoretical foundation for constructive assignment and the provenance-based propagation algorithm
