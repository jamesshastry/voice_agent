// Cutting a token stream into sentences a voice can start on.

export class SentenceQueue {
  private pending = '';
  /** Returns sentences that are complete enough to speak. */
  push(token: string): string[] {
    this.pending += token;
    const out: string[] = [];
    for (;;) {
      const guarded = this.pending.replace(/\b(Dr|Mr|Mrs|Ms|Prof|e\.g|i\.e|U\.S)\./g, (m) => m.replaceAll('.', '\u0000'));
      const match = guarded.match(/^[\s\S]*?[.!?](?=\s+[A-Z"']|\s*$)/);
      // A sentence at the very end might still grow, so wait for more text
      // unless enough has piled up that silence would cost more.
      if (!match || (match[0].length === this.pending.length && this.pending.length < 180)) break;
      out.push(this.pending.slice(0, match[0].length).trim());
      this.pending = this.pending.slice(match[0].length).trimStart();
      if (!this.pending) break;
    }
    if (this.pending.length >= 220) {
      const cut = this.pending.lastIndexOf(' ', 200);
      if (cut > 40) { out.push(this.pending.slice(0, cut).trim()); this.pending = this.pending.slice(cut + 1); }
    }
    return out.filter(Boolean);
  }
  flush(): string[] {
    const rest = this.pending.trim();
    this.pending = '';
    return rest ? [rest] : [];
  }
}
