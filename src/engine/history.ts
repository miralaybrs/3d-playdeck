export class HistoryStack<T> {
  private past: T[] = [];
  private future: T[] = [];

  clear(): void {
    this.past = [];
    this.future = [];
  }

  push(prevState: T): void {
    this.past.push(prevState);
    this.future = [];
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(currentState: T): T | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(currentState);
    return prev;
  }

  redo(currentState: T): T | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(currentState);
    return next;
  }

  get length(): number {
    return this.past.length;
  }
}
