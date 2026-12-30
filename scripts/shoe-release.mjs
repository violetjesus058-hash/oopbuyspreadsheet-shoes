#!/usr/bin/env node
import { readFile, writeFile, rename, unlink, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createInitialState, buildSnapshot, prepareBatch, finalizeBatch,
  normalizeTimestamp, validateCandidate
} from '../.vitepress/theme/release-logic.mjs';
import { applyQcReferences } from '../.vitepress/theme/qc-reference-logic.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourcePath = path.join(root, '.vitepress/theme/data/shoes-style-preview.json');
const qcSourcePath = path.join(root, '.vitepress/theme/data/shoes-qc-source.json');
const defaultState = path.join(root, '.vitepress/theme/data/shoes-release-state.json');
const defaultSnapshot = path.join(root, '.vitepress/theme/data/shoes-release-snapshot.json');
const help = `Usage: node scripts/shoe-release.mjs <command> [options]
  init      [--state PATH]                 Create preview ledger only if absent
  status    [--state PATH]                 Print counts and activation gates
  prepare   [--state PATH] --output PATH [--at ISO]
  render    [--state PATH] [--candidate PATH] [--output PATH]
  finalize  [--state PATH] --candidate PATH --deployment-url HTTPS_URL [--at ISO]

--candidate defaults to SHOES_RELEASE_CANDIDATE for render/finalize.
--state defaults to .vitepress/theme/data/shoes-release-state.json.
render defaults to .vitepress/theme/data/shoes-release-snapshot.json; it never
writes routes. --at defaults to the current real job time. Finalize records a
successful deployment receipt; it does not deploy or prove remote publication.
`;
const allowed = {
  init: ['state'], status: ['state'], prepare: ['state', 'output', 'at'],
  render: ['state', 'candidate', 'output'],
  finalize: ['state', 'candidate', 'deployment-url', 'at']
};

function parseArgs(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { command: 'help', options: {} };
  const [command, ...rest] = argv;
  if (!Object.hasOwn(allowed, command ?? '')) throw new Error('Expected command: init, status, prepare, render or finalize (use --help)');
  const options = {};
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    if (!flag.startsWith('--') || !allowed[command].includes(flag.slice(2))) throw new Error(`Unknown option for ${command}: ${flag}`);
    const key = flag.slice(2);
    if (Object.hasOwn(options, key)) throw new Error(`Duplicate option: ${flag}`);
    const value = rest[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    options[key] = value;
  }
  return { command, options };
}

const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const encode = value => `${JSON.stringify(value, null, 2)}\n`;
async function identity(file) {
  try { return await realpath(file); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return path.join(await realpath(path.dirname(file)).catch(() => path.dirname(file)), path.basename(file));
  }
}
async function guardOutput(file, protectedPaths) {
  const target = await identity(file);
  for (const protectedPath of [...protectedPaths, qcSourcePath]) {
    if (target === await identity(protectedPath)) throw new Error(`Refusing to overwrite protected input: ${protectedPath}`);
  }
}
async function writeJson(file, value, exclusive = false) {
  await mkdir(path.dirname(file), { recursive: true });
  if (exclusive) return writeFile(file, encode(value), { flag: 'wx' });
  const temporary = `${file}.tmp-${process.pid}`;
  try {
    await writeFile(temporary, encode(value), { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (command === 'help') { process.stdout.write(help); return; }
  const statePath = path.resolve(options.state ?? defaultState);
  await guardOutput(statePath, [sourcePath, defaultSnapshot]);
  const dataset = await readJson(sourcePath);
  if (command === 'init') {
    try {
      await writeJson(statePath, createInitialState(dataset), true);
      console.log(JSON.stringify({ changed: true, reason: 'initialized-preview', state: statePath }));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      console.log(JSON.stringify({ changed: false, reason: 'state-exists', state: statePath }));
    }
    return;
  }
  const state = await readJson(statePath);
  // Validate the canonical ledger against the immutable source in every command.
  const snapshot = buildSnapshot(dataset, state);
  if (command === 'status') {
    console.log(JSON.stringify({
      mode: state.mode, paused: state.paused, revision: state.revision,
      timezone: state.timezone, dailyLimit: state.dailyLimit, approvals: state.approvals,
      seedProductCount: state.seedProductIds.length,
      publishedProductCount: state.published.length,
      pendingProductCount: state.pendingProductIds.length,
      visibleParentCount: snapshot.release.parentCount,
      visibleStyleCount: snapshot.release.styleCount,
      eventCount: state.events.length, latestPublishedAt: snapshot.release.latestPublishedAt
    }));
    return;
  }
  if (command === 'prepare') {
    if (!options.output) throw new Error('prepare requires --output PATH');
    const output = path.resolve(options.output);
    await guardOutput(output, [sourcePath, statePath, defaultState, defaultSnapshot]);
    const candidate = prepareBatch(dataset, state, { now: options.at ?? new Date() });
    await writeJson(output, candidate);
    console.log(JSON.stringify({
      changed: candidate.changed, reason: candidate.reason, output,
      baseRevision: candidate.baseRevision, preparedAt: candidate.preparedAt,
      parentCount: candidate.productIds.length
    }));
    return;
  }
  const candidateFile = options.candidate ?? process.env.SHOES_RELEASE_CANDIDATE;
  const candidatePath = candidateFile ? path.resolve(candidateFile) : null;
  if (command === 'render') {
    const output = path.resolve(options.output ?? defaultSnapshot);
    await guardOutput(output, [sourcePath, statePath, defaultState, ...(candidatePath ? [candidatePath] : [])]);
    let renderState = state;
    if (candidatePath) {
      const candidate = await readJson(candidatePath);
      validateCandidate(state, candidate);
      renderState = candidate.nextState;
    }
    const rendered = applyQcReferences(buildSnapshot(dataset, renderState), await readJson(qcSourcePath));
    await writeJson(output, rendered);
    console.log(JSON.stringify({
      changed: true, reason: 'snapshot-rendered', output,
      mode: rendered.release.mode, parentCount: rendered.release.parentCount,
      styleCount: rendered.release.styleCount
    }));
    return;
  }
  if (!candidatePath) throw new Error('finalize requires --candidate PATH or SHOES_RELEASE_CANDIDATE');
  if (!options['deployment-url']) throw new Error('finalize requires --deployment-url HTTPS_URL');
  await guardOutput(statePath, [candidatePath]);
  const candidate = await readJson(candidatePath);
  // Re-read just before the optimistic-revision check and canonical write.
  const current = await readJson(statePath);
  buildSnapshot(dataset, current);
  const finalized = finalizeBatch(current, candidate, {
    deployedAt: normalizeTimestamp(options.at ?? new Date(), 'deployedAt'),
    deploymentUrl: options['deployment-url']
  });
  await writeJson(statePath, finalized);
  console.log(JSON.stringify({
    changed: true, reason: 'finalized', state: statePath,
    revision: finalized.revision, parentCount: candidate.productIds.length,
    deploymentUrl: finalized.events.at(-1).deploymentUrl,
    deployedAt: finalized.events.at(-1).deployedAt
  }));
}

main().catch(error => {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
});
