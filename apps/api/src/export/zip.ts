import { once } from 'node:events';
import type { Writable } from 'node:stream';

import { Zip, ZipDeflate } from 'fflate';

/**
 * Fixed time for every zip entry (from the study kit). Zip times are local time, so real times
 * would reveal the exporter's timezone; a constant also makes exports reproducible.
 */
const ZIP_MTIME = new Date(1980, 0, 1, 0, 0, 0);

/** Writes a zip to a stream entry by entry, compressing as it goes and respecting backpressure. */
export class ZipStream {
  private readonly zip: Zip;
  private readonly encoder = new TextEncoder();
  private failure: Error | null = null;
  private done: Promise<void>;

  constructor(private readonly out: Writable) {
    let finished!: () => void;
    this.done = new Promise((resolve) => {
      finished = resolve;
    });
    this.zip = new Zip((error, data, final) => {
      if (error) this.failure = error;
      else out.write(data);
      if (error || final) finished();
    });
  }

  /** Adds a text file from pieces of text (for example, CSV rows from a database cursor). */
  async addFile(name: string, pieces: AsyncIterable<string> | Iterable<string>): Promise<void> {
    const entry = new ZipDeflate(name, { level: 6 });
    entry.mtime = ZIP_MTIME;
    this.zip.add(entry);
    let buffer = '';
    for await (const piece of pieces) {
      buffer += piece;
      if (buffer.length >= 64 * 1024) {
        entry.push(this.encoder.encode(buffer));
        buffer = '';
        await this.drain();
      }
    }
    entry.push(this.encoder.encode(buffer), true);
    await this.drain();
  }

  async finish(): Promise<void> {
    this.zip.end();
    await this.done;
    if (this.failure) throw this.failure;
  }

  private async drain(): Promise<void> {
    if (this.failure) throw this.failure;
    if (this.out.writableNeedDrain) await once(this.out, 'drain');
  }
}
