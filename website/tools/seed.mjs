// Demo data for the app's mock backend (its localStorage key `neurix.mock`).
// Written for the site's screenshots. None of it is real user data, and the replies are scripted, not model output.

const HOUR = 3_600_000
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString()

export const PROMPT = 'I have rice, 3 eggs, an onion and one tomato. What can I make?'

export const REPLY = [
  'Egg fried rice works well with that:',
  '',
  '1. **Cook the rice** and let it cool a little.',
  '2. **Fry the onion** until soft, then add the tomato.',
  '3. **Push it aside,** scramble the eggs, then mix.',
  '4. **Add the rice** and fry for 3 to 4 minutes.',
].join('\n')

const chat = (id, title, model, character, hours, ...turns) => ({
  id,
  title,
  model_id: model[0],
  model_name: model[1],
  character_id: `preset:${character.toLowerCase()}`,
  character_name: character,
  created_at: ago(hours),
  updated_at: ago(hours),
  messages: turns.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, timestamp: ago(hours) })),
})

const QWEN = ['qwen-3.5-2b', 'Qwen 3.5 2B']
const LFM = ['lfm-2.5-1.2b', 'LFM 2.5 1.2B']
const SMART = ['qwen-3.5-4b', 'Qwen 3.5 4B']

const dinner = chat('demo-dinner', 'Dinner with rice and eggs', QWEN, 'Default', 0.2, PROMPT, REPLY)

const history = [
  dinner,
  chat(
    'demo-pack',
    'Packing list for a weekend trip',
    QWEN,
    'Friendly',
    5,
    'Give me a packing list for a weekend trip.',
    "Happy to help! Here's a simple list:\n\n- Two changes of clothes\n- Comfortable shoes\n- Chargers and headphones\n- A light jacket",
  ),
  chat(
    'demo-quiz',
    'Quiz me on the water cycle',
    QWEN,
    'Tutor',
    21,
    'Quiz me on the water cycle.',
    'Let us take it one step at a time.\n\n**Question 1.** What is it called when water turns from liquid into vapour?',
  ),
  chat(
    'demo-csv',
    'Sum a column in a CSV file',
    SMART,
    'Concise',
    27,
    'Python: read a CSV and sum the "amount" column.',
    '```python\nimport csv\n\nwith open("data.csv") as f:\n    total = sum(float(row["amount"]) for row in csv.DictReader(f))\n\nprint(total)\n```',
  ),
  chat(
    'demo-mail',
    'Follow-up email about a booking',
    LFM,
    'Professional',
    52,
    'Draft a polite follow-up email about my booking.',
    'Dear Sir or Madam,\n\nI am writing to confirm my reservation for two nights. Could you please let me know whether it is still held?\n\nKind regards',
  ),
  chat(
    'demo-tea',
    'Names for a coffee shop',
    QWEN,
    'Creative',
    76,
    'Help me name a coffee shop.',
    'A few to try:\n\n- **Second Cup**\n- **The Corner Pour**\n- **Slow Drip**',
  ),
  chat('demo-visit', 'Questions for the clinic visit', QWEN, 'Default', 124, 'What should I ask at a clinic visit?', 'Start with what worries you most, then ask what happens next.'),
]

/** `conversations`: omit for the full demo history, or `[]` for none. */
export function seed({ theme = 'obsidian', installed = [QWEN[0], LFM[0], SMART[0]], conversations } = {}) {
  const list = conversations ?? history
  return {
    settings: {
      wifi_only: true,
      save_history: true,
      show_speed: false,
      system_prompt: '',
      temperature: 0.7,
      top_p: 0.9,
      max_tokens: 512,
      font_size: 'medium',
      theme,
      onboarding_done: true,
      last_model_id: installed[0] ?? null,
      active_character_id: 'preset:default',
      custom_characters: [],
    },
    conversations: Object.fromEntries(list.map((c) => [c.id, c])),
    installed,
    partial: {},
  }
}
