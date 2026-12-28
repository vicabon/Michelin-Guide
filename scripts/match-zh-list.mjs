import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import * as OpenCC from 'opencc-js';
import { GoogleGenAI } from '@google/genai';
import {
  computePhoneticScore,
  computeUpstreamHash,
  parseOfficialChineseListText,
  solveBipartiteMatching,
} from './zh-name-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GLOBAL_DIR = path.join(ROOT, 'public', 'data', 'global');
const REGISTRY_PATH = path.join(ROOT, 'data', 'zh-name-registry.json');

const REGION_FILES = {
  TW: 'taiwan-region.json',
  HK: 'hong-kong-sar.json',
  CN: 'chinese-mainland.json',
};

const convCnToTw = OpenCC.Converter({ from: 'cn', to: 'tw' });
const convTwToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });
const convHkToTw = OpenCC.Converter({ from: 'hk', to: 'tw' });
const convHkToCn = OpenCC.Converter({ from: 'hk', to: 'cn' });

function computeVariants(zhText, region) {
  const clean = String(zhText || '').trim();
  if (region === 'CN') return { zhNameOfficial: clean, zhNameTw: convCnToTw(clean), zhNameCn: clean };
  if (region === 'HK') return { zhNameOfficial: clean, zhNameTw: convHkToTw(clean), zhNameCn: convHkToCn(clean) };
  return { zhNameOfficial: clean, zhNameTw: clean, zhNameCn: convTwToCn(clean) };
}

function parseArgs(argv) {
  const opts = {
    region: '',
    city: '',
    award: '',
    file: '',
    useLlm: false,
    write: false,
    minScore: 0.62,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--region' && argv[i + 1]) opts.region = argv[++i].toUpperCase();
    else if (a.startsWith('--region=')) opts.region = a.split('=')[1].toUpperCase();
    else if (a === '--city' && argv[i + 1]) opts.city = argv[++i];
    else if (a.startsWith('--city=')) opts.city = a.split('=')[1];
    else if (a === '--award' && argv[i + 1]) opts.award = argv[++i];
    else if (a.startsWith('--award=')) opts.award = a.split('=')[1];
    else if (a === '--file' && argv[i + 1]) opts.file = argv[++i];
    else if (a.startsWith('--file=')) opts.file = a.split('=')[1];
    else if (a === '--min-score' && argv[i + 1]) opts.minScore = Number(argv[++i]) || 0.62;
    else if (a === '--use-llm') opts.useLlm = true;
    else if (a === '--write') opts.write = true;
  }
  return opts;
}

const CLOSED_SET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['matches'],
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'zhName', 'isEnglishOfficial'],
        properties: {
          id: { type: 'string' },
          zhName: { type: 'string' },
          isEnglishOfficial: { type: 'boolean' },
        },
      },
    },
  },
};

function extractTextFromInteraction(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = interaction?.outputs;
  if (Array.isArray(outputs)) {
    for (let i = outputs.length - 1; i >= 0; i--) {
      const out = outputs[i];
      if (out?.type === 'text' && typeof out.text === 'string') return out.text.trim();
    }
  }
  const steps = interaction?.steps;
  if (Array.isArray(steps)) {
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i]?.type === 'model_output' && Array.isArray(steps[i].content)) {
        const joined = steps[i].content
          .filter((p) => p?.type === 'text' && typeof p.text === 'string')
          .map((p) => p.text)
          .join('')
          .trim();
        if (joined) return joined;
      }
    }
  }
  return '';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.region || !REGION_FILES[opts.region] || !opts.file) {
    console.error(
      'Usage: npm run match:zh-list -- --region TW|HK|CN [--city Taipei] [--award bib-gourmand] --file list.txt [--use-llm] [--write]'
    );
    process.exit(1);
  }

  const targetPath = path.join(GLOBAL_DIR, REGION_FILES[opts.region]);
  const rawRecords = JSON.parse(await fs.readFile(targetPath, 'utf8'));
  const candidates = rawRecords.filter((r) => {
    if (opts.city && !r.location.toLowerCase().includes(opts.city.toLowerCase())) return false;
    if (opts.award && r.award !== opts.award) return false;
    return true;
  });

  const rawListText = await fs.readFile(path.resolve(opts.file), 'utf8');
  const zhNames = parseOfficialChineseListText(rawListText);
  if (candidates.length === 0 || zhNames.length === 0) {
    console.error(`Nothing to match (restaurants=${candidates.length}, zhNames=${zhNames.length}).`);
    process.exit(1);
  }

  console.log(
    `Closed-set bipartite matching: ${candidates.length} restaurants × ${zhNames.length} Chinese names (region=${opts.region}, city=${opts.city || 'ALL'}, award=${opts.award || 'ALL'})`
  );

  // Step 1: 0-Token Hungarian Pinyin Matching
  const weights = candidates.map((r) =>
    zhNames.map((zh) => {
      const ph = computePhoneticScore(zh, r.nameEn, pinyin);
      return ph.score >= opts.minScore ? Math.round(ph.score * 1000) : 0;
    })
  );
  const pairs = solveBipartiteMatching(weights);
  const usedRows = new Set();
  const usedCols = new Set();
  const matches = [];

  for (const p of pairs) {
    usedRows.add(p.row);
    usedCols.add(p.col);
    const r = candidates[p.row];
    const zh = zhNames[p.col];
    const ph = computePhoneticScore(zh, r.nameEn, pinyin);
    matches.push({
      restaurant: r,
      zhName: zh,
      score: Math.round(ph.score * 100),
      isEnglishOfficial: ph.isVerbatimLatin,
      source: 'bipartite_list_match',
    });
  }

  const unmatchedRests = candidates.filter((_, idx) => !usedRows.has(idx));
  const unmatchedZh = zhNames.filter((_, idx) => !usedCols.has(idx));
  console.log(
    `[0-Token Pinyin] Matched: ${matches.length} | Residual restaurants: ${unmatchedRests.length} | Residual zhNames: ${unmatchedZh.length}`
  );

  // Step 2: Optional ultra-low-token Gemini closed-set disambiguation (NO grounding tools!)
  if (opts.useLlm && unmatchedRests.length > 0 && unmatchedZh.length > 0) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('--use-llm requires GEMINI_API_KEY in environment.');
    }
    const ai = new GoogleGenAI({ apiKey });
    const allowedSet = new Set(unmatchedZh);
    const allowedRestIds = new Set(unmatchedRests.map((r) => r.id));

    const prompt = [
      '請在以下「閉集清單」之間進行嚴格一對一配對（例如意譯名或外文品牌保留原名）。',
      '規則：',
      '1. 每個 zhName 必須「一字不差」來自提供的候選中文清單，嚴禁自行編造清單外名稱。',
      '2. 若某間餐廳無把握配對，請略過不要硬配。',
      '3. 若 zhName 本身是英文字母（如 RAW、Amber、logy），請將 isEnglishOfficial 設為 true。',
      '',
      '待配對英文餐廳：',
      ...unmatchedRests.map(
        (r) => `- id=${r.id} | nameEn=${r.nameEn} | cuisine=${r.cuisinesEn.join(', ')} | desc=${(r.descriptionEn || '').slice(0, 140)}`
      ),
      '',
      '剩餘官方中文名單（僅能從此集合選擇）：',
      ...unmatchedZh.map((z) => `- ${z}`),
    ].join('\n');

    console.log(`[Closed-Set LLM] Sending ${unmatchedRests.length} × ${unmatchedZh.length} residual items to gemini-helium (store: false, zero grounding)...`);
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      input: prompt,
      response_format: {
        type: 'text',
        format: {
          type: 'json_schema',
          name: 'closed_set_zh_match',
          schema: CLOSED_SET_SCHEMA,
          strict: true,
        },
      },
    });
    const text = extractTextFromInteraction(interaction);
    const parsed = JSON.parse(text);
    const usedLlmZh = new Set();
    let llmHits = 0;
    for (const m of parsed.matches || []) {
      if (!allowedRestIds.has(m.id)) continue;
      if (!allowedSet.has(m.zhName)) continue; // Strict closed-set guard!
      if (usedLlmZh.has(m.zhName)) continue;
      const r = unmatchedRests.find((x) => x.id === m.id);
      if (!r) continue;
      usedLlmZh.add(m.zhName);
      matches.push({
        restaurant: r,
        zhName: m.zhName,
        score: 90,
        isEnglishOfficial: Boolean(m.isEnglishOfficial),
        source: 'bipartite_llm_closed_set',
      });
      llmHits++;
    }
    console.log(`[Closed-Set LLM] Verified exact closed-set matches: ${llmHits}`);
  }

  console.log('\n--- Preview (up to 40 matches) ---');
  for (const m of matches.slice(0, 40)) {
    console.log(`  [${m.source} ${m.score}%] ${m.restaurant.nameEn} -> ${m.zhName}`);
  }

  if (!opts.write) {
    console.log('\nDry-run complete. Re-run with --write to persist into data/zh-name-registry.json.');
    return;
  }

  let registry = { version: 1, updatedAt: new Date().toISOString(), entries: {} };
  try {
    registry = JSON.parse(await fs.readFile(REGISTRY_PATH, 'utf8'));
  } catch {
    // fresh
  }

  const now = new Date().toISOString();
  let written = 0;
  for (const m of matches) {
    const existing = registry.entries[m.restaurant.id];
    if (existing?.status === 'locked_manual') continue;
    const variants = computeVariants(m.zhName, opts.region);
    registry.entries[m.restaurant.id] = {
      upstreamHash: computeUpstreamHash(m.restaurant),
      region: opts.region,
      nameEn: m.restaurant.nameEn,
      zhNameOfficial: variants.zhNameOfficial,
      zhNameTw: variants.zhNameTw,
      zhNameCn: variants.zhNameCn,
      isEnglishOfficial: m.isEnglishOfficial,
      status: 'verified_official',
      source: m.source,
      confidence: m.score,
      evidence: `closed_set_list_match; score=${m.score}`,
      updatedAt: now,
    };
    written++;
  }

  const sorted = {};
  for (const k of Object.keys(registry.entries).sort()) sorted[k] = registry.entries[k];
  registry.entries = sorted;
  registry.updatedAt = now;
  await fs.mkdir(path.dirname(REGISTRY_PATH), { recursive: true });
  await fs.writeFile(REGISTRY_PATH, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
  console.log(`\nWrote ${written} verified entries to ${REGISTRY_PATH}. Run "npm run sync:data" to rebuild shards.`);
}

main().catch((err) => {
  console.error('match-zh-list failed:', err);
  process.exit(1);
});
