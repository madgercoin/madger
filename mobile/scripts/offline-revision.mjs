import { readFileSync } from 'node:fs';

const revisionPattern = /^[0-9a-f]{40}$/;

/** Keep explicit selections honest while supporting ordinary checkout exports. */
export function selectBuildRevision(explicit, gitHead) {
  if (explicit !== undefined && !revisionPattern.test(explicit)) throw Error('MADGER_BUILD_REVISION must be a full lowercase Git revision');
  if (gitHead !== undefined && !revisionPattern.test(gitHead)) throw Error('Invalid Git HEAD revision');
  if (explicit !== undefined && gitHead !== undefined && explicit !== gitHead) throw Error('MADGER_BUILD_REVISION differs from Git HEAD');
  const selected = explicit ?? gitHead;
  if (!selected) throw Error('A Git checkout or explicit MADGER_BUILD_REVISION is required');
  return selected;
}

/** Expo's pinned web transform embeds its public config as a JSON string literal.
 * Parse that actual config; an unrelated revision token is not evidence.
 * Unrecognized output fails closed rather than evaluating generated JavaScript. */
export function verifyBundledBuildRevision(files, slug, revision, read = readFileSync) {
  if (typeof slug !== 'string' || !slug || !revisionPattern.test(revision)) throw Error('Invalid offline revision expectation');
  const manifests = [];
  for (const file of files) {
    const source = read(file, 'utf8');
    // Only JSON-object string literals are candidates. This avoids consuming
    // arbitrary JavaScript strings/regular expressions as a quote tokenizer.
    for (const match of source.matchAll(/"\{(?:\\[\s\S]|[^"\\])*"/g)) {
      let manifest;
      try { manifest = JSON.parse(JSON.parse(match[0])); } catch { continue; }
      if (!manifest || manifest.slug !== slug || typeof manifest.sdkVersion !== 'string') continue;
      const embedded = manifest.extra?.buildRevision;
      if (embedded !== revision) throw Error('Bundled Expo manifest revision mismatch: ' + file);
      manifests.push({ file, buildRevision: embedded });
    }
  }
  if (!manifests.length) throw Error('No matching bundled Expo manifest found');
  return { buildRevision: revision, manifestCount: manifests.length, manifests };
}
