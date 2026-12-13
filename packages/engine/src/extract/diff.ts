import semver from 'semver';
import type {
  ExtractedDependencyChange,
  PackageJsonDiffInput,
} from '../model/types.js';

const DEP_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

export interface ParsedDiffArtifacts {
  readonly changedFiles: readonly string[];
  readonly dependencyChanges: readonly ExtractedDependencyChange[];
  readonly addedTextLines: readonly string[];
  readonly removedTextLines: readonly string[];
}

export function coerceCleanSemver(rawSpec: string): string {
  const trimmed = rawSpec.trim();
  const valid = semver.valid(trimmed);
  if (valid) return valid;
  const min = semver.minVersion(trimmed);
  if (min) return min.version;
  const coerced = semver.coerce(trimmed);
  if (coerced) return coerced.version;
  return '0.0.0';
}

function normalizePath(p: string): string {
  return p
    .trim()
    .replace(/\\/g, '/')
    .replace(/^[ab]\//, '')
    .replace(/^\.\//, '');
}

function extractDepsFromPackageJsonObject(rawJson: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!rawJson || !rawJson.trim()) return out;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    for (const section of DEP_SECTIONS) {
      const block = parsed[section];
      if (block && typeof block === 'object' && !Array.isArray(block)) {
        for (const [pkg, spec] of Object.entries(block as Record<string, unknown>)) {
          if (typeof spec === 'string') {
            out.set(pkg, spec);
          }
        }
      }
    }
  } catch {
    // Malformed JSON degrades gracefully without throwing
  }
  return out;
}

export function diffPackageJsonPair(input: PackageJsonDiffInput): readonly ExtractedDependencyChange[] {
  const sourceFile = normalizePath(input.path ?? 'package.json');
  const beforeMap = extractDepsFromPackageJsonObject(input.before);
  const afterMap = extractDepsFromPackageJsonObject(input.after);
  const allNames = new Set([...beforeMap.keys(), ...afterMap.keys()]);
  const changes: ExtractedDependencyChange[] = [];

  for (const name of [...allNames].sort((a, b) => a.localeCompare(b))) {
    const prev = beforeMap.get(name);
    const next = afterMap.get(name);
    if (prev === undefined && next !== undefined) {
      changes.push({
        name,
        rawSpec: next,
        version: coerceCleanSemver(next),
        intent: 'introduce',
        sourceFile,
        excerpt: `+"${name}": "${next}"`,
      });
    } else if (prev !== undefined && next === undefined) {
      changes.push({
        name,
        rawSpec: prev,
        version: coerceCleanSemver(prev),
        intent: 'remove',
        sourceFile,
        excerpt: `-"${name}": "${prev}"`,
      });
    } else if (prev !== undefined && next !== undefined && prev !== next) {
      changes.push({
        name,
        rawSpec: next,
        version: coerceCleanSemver(next),
        previousVersion: coerceCleanSemver(prev),
        intent: 'modify',
        sourceFile,
        excerpt: `-"${name}": "${prev}" -> +"${name}": "${next}"`,
      });
    }
  }

  return changes;
}

const PKG_ENTRY_RE = /^\s*"(@?[a-z0-9._-]+(?:\/[a-z0-9._-]+)?)"\s*:\s*"([^"]+)"\s*,?\s*$/i;
const METADATA_KEYS = new Set([
  'name',
  'version',
  'description',
  'main',
  'module',
  'types',
  'type',
  'license',
  'author',
  'homepage',
  'private',
  'packageManager',
]);

/**
 * Deterministically parses a unified git diff (and optional structured package.json before/after)
 * into changed file paths, added/removed/modified dependencies, and added/removed lines.
 */
export function parseSubjectDiffs(input: {
  readonly explicitChangedFiles?: readonly string[] | undefined;
  readonly unifiedDiff?: string | undefined;
  readonly packageJsonDiff?: PackageJsonDiffInput | undefined;
}): ParsedDiffArtifacts {
  const files = new Set<string>(
    (input.explicitChangedFiles ?? []).map(normalizePath).filter((p) => p.length > 0),
  );
  const addedLines: string[] = [];
  const removedLines: string[] = [];

  // Track package.json line-level +/- entries per file
  const pkgAddedByFile = new Map<string, Map<string, string>>();
  const pkgRemovedByFile = new Map<string, Map<string, string>>();

  if (input.unifiedDiff) {
    let currentFile = '';
    for (const rawLine of input.unifiedDiff.split(/\r?\n/)) {
      if (rawLine.startsWith('diff --git ')) {
        const match = rawLine.match(/^diff --git a\/(\S+)\s+b\/(\S+)/);
        if (match?.[2]) {
          currentFile = normalizePath(match[2]);
          files.add(currentFile);
        }
        continue;
      }
      if (rawLine.startsWith('+++ ')) {
        const target = rawLine.slice(4).trim();
        if (target !== '/dev/null') {
          currentFile = normalizePath(target);
          files.add(currentFile);
        }
        continue;
      }
      if (rawLine.startsWith('--- ') || rawLine.startsWith('@@')) {
        continue;
      }

      const isPackageJson =
        currentFile === 'package.json' || currentFile.endsWith('/package.json');

      if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
        const content = rawLine.slice(1);
        addedLines.push(content);
        if (isPackageJson) {
          const m = content.match(PKG_ENTRY_RE);
          const pkgName = m?.[1];
          const spec = m?.[2];
          if (pkgName && spec && !METADATA_KEYS.has(pkgName)) {
            const bucket = pkgAddedByFile.get(currentFile) ?? new Map<string, string>();
            bucket.set(pkgName, spec);
            pkgAddedByFile.set(currentFile, bucket);
          }
        }
      } else if (rawLine.startsWith('-') && !rawLine.startsWith('---')) {
        const content = rawLine.slice(1);
        removedLines.push(content);
        if (isPackageJson) {
          const m = content.match(PKG_ENTRY_RE);
          const pkgName = m?.[1];
          const spec = m?.[2];
          if (pkgName && spec && !METADATA_KEYS.has(pkgName)) {
            const bucket = pkgRemovedByFile.get(currentFile) ?? new Map<string, string>();
            bucket.set(pkgName, spec);
            pkgRemovedByFile.set(currentFile, bucket);
          }
        }
      }
    }
  }

  const depChangesByKey = new Map<string, ExtractedDependencyChange>();

  // Merge unified diff package.json hunks
  const allPkgFiles = new Set([...pkgAddedByFile.keys(), ...pkgRemovedByFile.keys()]);
  for (const pkgFile of [...allPkgFiles].sort()) {
    files.add(pkgFile);
    const added = pkgAddedByFile.get(pkgFile) ?? new Map<string, string>();
    const removed = pkgRemovedByFile.get(pkgFile) ?? new Map<string, string>();
    const names = new Set([...added.keys(), ...removed.keys()]);
    for (const name of [...names].sort()) {
      const aSpec = added.get(name);
      const rSpec = removed.get(name);
      if (aSpec !== undefined && rSpec === undefined) {
        depChangesByKey.set(`${pkgFile}:${name}`, {
          name,
          rawSpec: aSpec,
          version: coerceCleanSemver(aSpec),
          intent: 'introduce',
          sourceFile: pkgFile,
          excerpt: `+"${name}": "${aSpec}"`,
        });
      } else if (rSpec !== undefined && aSpec === undefined) {
        depChangesByKey.set(`${pkgFile}:${name}`, {
          name,
          rawSpec: rSpec,
          version: coerceCleanSemver(rSpec),
          intent: 'remove',
          sourceFile: pkgFile,
          excerpt: `-"${name}": "${rSpec}"`,
        });
      } else if (aSpec !== undefined && rSpec !== undefined && aSpec !== rSpec) {
        depChangesByKey.set(`${pkgFile}:${name}`, {
          name,
          rawSpec: aSpec,
          version: coerceCleanSemver(aSpec),
          previousVersion: coerceCleanSemver(rSpec),
          intent: 'modify',
          sourceFile: pkgFile,
          excerpt: `-"${name}": "${rSpec}" -> +"${name}": "${aSpec}"`,
        });
      }
    }
  }

  // Merge structured packageJsonDiff if supplied
  if (input.packageJsonDiff) {
    const pFile = normalizePath(input.packageJsonDiff.path ?? 'package.json');
    files.add(pFile);
    for (const item of diffPackageJsonPair(input.packageJsonDiff)) {
      depChangesByKey.set(`${item.sourceFile}:${item.name}`, item);
    }
  }

  return {
    changedFiles: [...files].sort((a, b) => a.localeCompare(b)),
    dependencyChanges: [...depChangesByKey.values()].sort(
      (a, b) => a.sourceFile.localeCompare(b.sourceFile) || a.name.localeCompare(b.name),
    ),
    addedTextLines: addedLines,
    removedTextLines: removedLines,
  };
}
