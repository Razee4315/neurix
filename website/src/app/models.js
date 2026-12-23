// The app's model catalogue (src-tauri/src/models/catalog.rs), smallest download first.
export const models = [
  { name: 'Qwen 3.5 0.8B', size: '640 MB', ram: 3, quality: 2, speed: 5, line: 'Tiny. Runs on almost anything.' },
  { name: 'LFM 2.5 1.2B', size: '840 MB', ram: 3, quality: 2, speed: 5, line: 'Very fast.' },
  { name: 'Qwen 3.5 2B', size: '1.3 GB', ram: 4, quality: 3, speed: 4, line: 'The best all-rounder.' },
  { name: 'LFM 2.5 2.6B', size: '1.7 GB', ram: 6, quality: 4, speed: 3, always: true, line: 'Thinks step by step.' },
  { name: 'Qwen 3.5 4B', size: '2.7 GB', ram: 8, quality: 5, speed: 2, line: 'Best for code and analysis.' },
  { name: 'Gemma 4 E2B', size: '3.3 GB', ram: 8, quality: 4, speed: 3, line: 'Natural writing.' },
  { name: 'Gemma 4 E4B', size: '5.2 GB', ram: 12, quality: 5, speed: 1, line: 'The strongest.' },
]

/** The memory sizes offered. The last one stands for anything larger too. */
export const memory = [3, 4, 6, 8, 12, 16]

/** The model the app itself would suggest first: the same rule as src/utils/modelFit.ts. */
export function suggest(ram) {
  const pool = models.filter((m) => !m.always)
  const roomy = pool.filter((m) => m.ram + 2 <= ram)
  const fits = roomy.length ? roomy : pool.filter((m) => m.ram <= ram)
  return [...fits].sort((a, b) => b.quality - a.quality || b.speed - a.speed || models.indexOf(b) - models.indexOf(a))[0]
}

/** The screens in the window, captured from the app by tools/capture.mjs. */
export const screens = [
  { id: 'chat', name: 'Chat', note: 'Answers stream in live.' },
  { id: 'friends', name: 'Friends', note: 'Create your own characters.' },
  { id: 'connectors', name: 'Connectors', note: 'Your files, Gmail and GitHub.' },
  { id: 'store', name: 'Model store', note: 'Warns you if one is too big.' },
  { id: 'history', name: 'History', note: 'Search every chat.' },
  { id: 'settings', name: 'Settings', note: 'Themes, text size, backups.' },
]
