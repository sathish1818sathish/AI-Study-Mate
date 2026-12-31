declare module 'word-extractor' {
  interface WordDocument {
    getBody(): string;
    getHeaders?: () => string;
    getFooters?: () => string;
    getFootnotes?: () => string;
    getEndnotes?: () => string;
    getAnnotation?: () => string;
  }

  export default class WordExtractor {
    extract(fileOrBuffer: string | Buffer): Promise<WordDocument>;
  }
}
