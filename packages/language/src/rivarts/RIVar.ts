import { Subject } from './Observable.js';
import { Signal } from './Signal.js';
import { filter, map, share } from './Observable.js';
import type { Observable } from './Observable.js';

export class RIVar<T> extends Subject<Signal<T>> {
  name: string;
  streamOfChangesInSources: Observable<Signal<T>>[] = [];
  prev?: Signal<T>;

  constructor(name = 'Unknown') {
    super();
    this.name = name;
  }

  toString(): string {
    const value = this.prev?.value === undefined ? 'null' : this.prev?.value ?? 'no value';
    return `RIVar(${this.name}) = ${value}`;
  }

  set(source: Observable<Signal<T>>): void {
    const streamOfChangesInSource = source.pipe(
      filter(valueInSource => {
        const valueInTarget = this.prev ?? new Signal<T>(undefined, [0]);

        if (valueInSource === undefined) return false;

        if (valueInSource.isRejectedBySubsetCheck(valueInTarget)) return false;

        const comparison = valueInSource.compareTo(valueInTarget);
        return comparison > 0;
      }),
      map(valueInSource => valueInSource),
      share()
    );

    this.streamOfChangesInSources.push(streamOfChangesInSource);

    streamOfChangesInSource.subscribe(x => { this.next(x); });
  }

  next(value: Signal<T>): void {
    if (!this.prev || this.prev.compareTo(value) !== 0) {
      this.prev = value;
      super.next(value);
    } else {
      this.prev = value;
    }
  }
}
