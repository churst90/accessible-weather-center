/** The part of jsfive (NIST's HDF5 reader, public domain) the lightning reader uses. */
declare module "jsfive" {
  export interface Dataset {
    readonly value: ArrayLike<number> & Iterable<number>;
    readonly shape: number[];
    readonly dtype: string;
    /** Only the attributes kept compactly; a variable with many keeps them where jsfive doesn't read. */
    readonly attrs: Record<string, unknown>;
  }
  export class File {
    constructor(buffer: ArrayBuffer, filename?: string);
    readonly keys: string[];
    get(name: string): Dataset | undefined;
  }
}
