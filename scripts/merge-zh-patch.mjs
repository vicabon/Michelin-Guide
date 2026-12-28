import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { computeUpstreamHash, regionFromCountry } from './zh-name-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GLOBAL_DIR = path.join(ROOT, 'public', 'data', 'global');
const REGISTRY_PATH = path.join(ROOT, 'data', 'zh-name-registry.json');

const convCnToTw = OpenCC.Converter({ from: 'cn', to: 'tw' });
const convTwToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });
const convHkToTw = OpenCC.Converter({ from: 'hk', to: 'tw' });
const convHkToCn = OpenCC.Converter({ from: 'hk', to: 'cn' });

function computeVariants(zhText, region) {
  const clean = String(zhText || '').trim();
  if (!clean) return { zhNameOfficial: '', zhNameTw: '', zhNameCn: '' };
  if (region === 'CN') return { zhNameOfficial: clean, zhNameTw: convCnToTw(clean), zhNameCn: clean };
  if (region === 'HK') return { zhNameOfficial: clean, zhNameTw: convHkToTw(clean), zhNameCn: convHkToCn(clean) };
  return { zhNameOfficial: clean, zhNameTw: clean, zhNameCn: convTwToCn(clean) };
}

async function main() {
  const patchArg = process.argv[2];
  if (!patchArg) {
    console.error('Usage: npm run merge:zh-patch -- <path-to-patch.json>');
    process.exit(1);
  }

  const patchRaw = JSON.parse(await fs.readFile(path.resolve(patchArg), 'utf8'));

  // Build map of upstream TW/HK/CN restaurants for accurate hash & region
  const restById = new Map();
  for (const fname of ['taiwan-region.json', 'hong-kong-sar.json', 'chinese-mainland.json']) {
    try {
      const list = JSON.parse(await fs.readFile(path.join(GLOBAL_DIR, fname), 'utf8'));
      for (const r of list) restById.set(r.id, r);
    } catch {
      // Optional if global shards not generated yet
    }
  }

  let registry = { version: 1, updatedAt: new Date().toISOString(), entries: {} };
  try {
    registry = JSON.parse(await fs.readFile(REGISTRY_PATH, 'utf8'));
  } catch {
    // Fresh
  }

  const now = new Date().toISOString();
  let merged = 0;

  // Format A: Registry patch { entries: { [id]: { zhNameOfficial, ... } } }
  if (patchRaw && typeof patchRaw.entries === 'object' && patchRaw.entries !== null) {
    for (const [id, rawEntry] of Object.entries(patchRaw.entries)) {
      const e = rawEntry || {};
      const rest = restById.get(id);
      const region = e.region || (rest ? regionFromCountry(rest.country) : null);
      const zhText = String(e.zhNameOfficial || '').trim();
      if (!region || !zhText) continue;

      const variants = computeVariants(zhText, region);
      const nextStatus = e.status === 'verified_official' ? 'verified_official' : 'locked_manual';
      registry.entries[id] = {
        upstreamHash: rest ? computeUpstreamHash(rest) : e.upstreamHash || '',
        region,
        nameEn: rest?.nameEn || e.nameEn || '',
        zhNameOfficial: variants.zhNameOfficial,
        zhNameTw: variants.zhNameTw,
        zhNameCn: variants.zhNameCn,
        isEnglishOfficial: Boolean(e.isEnglishOfficial),
        status: nextStatus,
        source: e.source || 'manual',
        confidence: typeof e.confidence === 'number' ? e.confidence : 100,
        evidence: e.evidence || 'manual_patch_merge',
        updatedAt: now,
      };
      merged++;
    }
  }
  // Format B: Personal user backup JSON { overrides: [ { restaurantId, customLocalName } ] }
  else if (patchRaw && Array.isArray(patchRaw.overrides)) {
    for (const ov of patchRaw.overrides) {
      const id = String(ov?.restaurantId || '').trim();
      const zhText = String(ov?.customLocalName || '').trim();
      if (!id || !zhText) continue;
      const rest = restById.get(id);
      if (!rest) continue;
      const region = regionFromCountry(rest.country);
      if (!region) continue;
      const variants = computeVariants(zhText, region);
      registry.entries[id] = {
        upstreamHash: computeUpstreamHash(rest),
        region,
        nameEn: rest.nameEn,
        zhNameOfficial: variants.zhNameOfficial,
        zhNameTw: variants.zhNameTw,
        zhNameCn: variants.zhNameCn,
        isEnglishOfficial: false,
        status: 'locked_manual',
        source: 'manual',
        confidence: 100,
        evidence: 'merged_from_user_override_backup',
        updatedAt: now,
      };
      merged++;
    }
  } else {
    throw new Error('Unrecognized patch JSON format. Expected { entries: {...} } or { overrides: [...] }.');
  }

  const sorted = {};
  for (const k of Object.keys(registry.entries).sort()) sorted[k] = registry.entries[k];
  registry.version = 1;
  registry.updatedAt = now;
  registry.entries = sorted;
  await fs.mkdir(path.dirname(REGISTRY_PATH), { recursive: true });
  await fs.writeFile(REGISTRY_PATH, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
  console.log(`Merged ${merged} entry/entries into ${REGISTRY_PATH}. Run "npm run sync:data" to update JSON shards.`);
}

main().catch((err) => {
  console.error('merge-zh-patch failed:', err);
  process.exit(1);
});
