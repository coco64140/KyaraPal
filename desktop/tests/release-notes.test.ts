import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { notesSince, RELEASE_NOTES, type ReleaseNote } from '../src/renderer/release-notes';

const note = (version: string): ReleaseNote => ({ version, headline: version, added: [] });

describe('release notes', () => {
  it('exist for the version about to be published, first in the list', () => {
    expect(RELEASE_NOTES[0].version, 'Write the notes of this version in src/renderer/release-notes.ts').toBe(pkg.version);
    if (!RELEASE_NOTES[0].silent) expect(RELEASE_NOTES[0].added.length + (RELEASE_NOTES[0].fixed?.length ?? 0)).toBeGreaterThan(0);
  });

  it('exist for the Android version too', () => {
    const gradle = readFileSync(new URL('../../mobile/app/build.gradle.kts', import.meta.url), 'utf8');
    expect(RELEASE_NOTES.map((n) => n.version)).toContain(/versionName = "([^"]+)"/.exec(gradle)?.[1]);
  });

  it('cover every version skipped since the last look, and nothing beyond the installed one', () => {
    const notes = ['1.11.0', '1.10.0', '1.9.0', '1.5.0'].map(note);
    const versions = (installed: string, seen: string) => notesSince(installed, seen, notes).map((n) => n.version);
    expect(versions('1.10.0', '1.5.0')).toEqual(['1.10.0', '1.9.0']);
    expect(versions('1.10.0', '1.10.0')).toEqual([]);
    expect(versions('1.9.0', '')).toEqual(['1.9.0', '1.5.0']);
    expect(notesSince('1.12.0', '1.11.0', [{ ...note('1.12.0'), silent: true }, ...notes])).toEqual([]);
  });
});
