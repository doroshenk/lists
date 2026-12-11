import type { Photos } from './photos';

/** An in-memory stand-in for the photo bucket, for tests. */
export class FakePhotos implements Photos {
  /** The names of what is in the bucket. */
  readonly names = new Set<string>();
  down = false;

  startUpload(name: string): ReturnType<Photos['startUpload']> {
    return Promise.resolve({ url: 'https://bucket.test/', fields: [{ name: 'key', value: name }] });
  }

  viewUrl(name: string): Promise<string> {
    return Promise.resolve(`https://bucket.test/${name}`);
  }

  async copy(from: string, to: string): Promise<boolean> {
    await Promise.resolve();
    if (this.down) throw new Error('S3 is down');
    if (!this.names.has(from)) return false;
    this.names.add(to);
    return true;
  }

  async delete(names: string[]): Promise<void> {
    await Promise.resolve();
    if (this.down) throw new Error('S3 is down');
    for (const name of names) this.names.delete(name);
  }
}
