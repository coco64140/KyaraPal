/** Translation dictionary: nested sections of strings, read by dotted keys. */
export interface TranslationTree {
  [key: string]: string | TranslationTree;
}
