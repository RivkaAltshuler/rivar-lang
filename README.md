# rivar-lang

A language workbench for defining reactive domain models where **constructive assignment** is a first-class concept.

Built on [Langium](https://langium.org/) and [rivarts](https://github.com/RIVarX/rivarjs).

---

## Motivation

In standard reactive programming, assigning a new value to a variable replaces its previous definition. This *destructive* model breaks down in real-world domain models, where the same variable may legitimately receive contributions from multiple sources — including feedback cycles.

`rivar-lang` is based on the semantic model introduced in:

> Rivka Altshuler and David H. Lorenz. *Escaping the DAG Dogma: Toward Modular Reactive Architectures.* Onward! '26, ACM SIGPLAN, Oakland, CA, USA.

The core idea is **constructive assignment**: writing `X := expr` does not sever existing definitions of `X` — it adds a new input stream to `X`. The variable's value is the deterministic convergence of all assigned streams, resolved by a local provenance-based algorithm that naturally handles cycles and glitches.

---

## What this repository is

A proof-of-concept language toolchain:

1. **A DSL** (`.rivar` files) for expressing reactive domain models with constructive assignments and merge policies
2. **A VSCode extension** for editing `.rivar` files with syntax highlighting, error detection, and code completion
3. **A code generator** that compiles `.rivar` models to TypeScript using `rivarts`
4. **A live form UI** that renders the domain model as an interactive form in the browser, showing reactive propagation in action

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
.rivar file
    │
    ├─ Langium parser → AST
    │       └─ Validator (type checks, ref resolution, policy conflicts)
    │
    └─ Code generator
            ├─ model.ts       pure domain layer: RIVar instances, no UI
            └─ ui-binding.ts  thin adapter: subscribe/next per framework
```

The domain layer (`model.ts`) has no dependency on any UI framework. The same `model.ts` can be connected to React, plain DOM, Angular, or any other UI by writing a new `ui-binding.ts`.

The live form is served by a Vite dev server that watches `.rivar` files and re-renders on save.

---

## Development status

This is a research proof-of-concept.

### Phase 1 — Language (current)
- [ ] Grammar: classes, vars, constructive assignment, inheritance, cross-object assignment
- [ ] VSCode extension with LSP (errors, completions)

### Phase 2 — Code Generator
- [ ] Compile `.rivar` → `model.ts` (RIVar + lift, using rivarts)
- [ ] `ui-binding.ts` separation from domain model

### Phase 3 — Live Form UI
- [ ] Vite dev server watching `.rivar` files
- [ ] Auto-generated form renders in browser, reactive propagation visible live

### Phase 4 — Merge Policies *(pending investigation of rivarts semantics)*
- [ ] Understand exact behavior of each policy in rivarts (`Latest`, `Strict`, `Retractable`, `ConflictSignaling`)
- [ ] Add `with <Policy>` syntax per variable in the grammar
- [ ] Reflect policy in the code generator
- [ ] Demonstrate policy differences in the live form

---

## Related

- [rivarts](https://github.com/RIVarX/rivarjs) — the runtime library this compiles to
- [langform-drug-poc](https://github.com/RIVarX/rivarjs) — earlier proof-of-concept using a fixed drug-administration form
- Onward! '26 paper — the theoretical foundation for constructive assignment and the provenance-based propagation algorithm
