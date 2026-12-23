// Every page of the site, in one place. The build reads this for titles, previews, breadcrumbs and the sitemap.
// Change `updated` when a page's words change: it is what the sitemap tells search engines.
export const site = {
  url: 'https://razee4315.github.io/neurix/',
  name: 'Neurix',
  repo: 'https://github.com/Razee4315/neurix',
  download: 'https://github.com/Razee4315/neurix/releases/latest',
}

export const pages = [
  {
    path: '',
    title: 'Neurix: free offline AI chat for Windows and Android',
    description: 'Chat with AI without internet. Neurix runs the model on your own phone or PC, so chats stay private. Free, open source, no account.',
    updated: '2026-12-23',
  },
  {
    path: 'android/',
    name: 'Android',
    title: 'Offline AI app for Android, free and open source | Neurix',
    description: 'Run AI on your Android phone with no internet. How to install Neurix, which model fits your phone, and what it can and cannot do. Free, no account.',
    updated: '2026-12-23',
  },
  {
    path: 'windows/',
    name: 'Windows',
    title: 'Offline AI for Windows 10 and 11, free | Neurix',
    description: 'A free AI chat app that runs on your own PC, without internet, an account or a graphics card. Install it in three steps on Windows 10 or 11.',
    updated: '2026-12-23',
  },
  {
    path: 'models/',
    name: 'Models',
    title: 'Which local AI model fits 4, 8 or 16 GB of RAM? | Neurix',
    description: 'Pick a local AI model by the memory you have. Download sizes and RAM needs for Qwen 3.5, LFM 2.5 and Gemma 4, from 640 MB to 5.2 GB.',
    updated: '2026-12-23',
  },
  {
    path: 'chatgpt-offline/',
    name: 'ChatGPT offline',
    title: 'Can you use ChatGPT offline? No, but this works | Neurix',
    description: 'ChatGPT needs the internet. See what does work offline, how it compares, and how to run a private AI on your own phone or PC for free.',
    updated: '2026-12-23',
  },
  {
    path: 'compare/',
    name: 'Compare',
    title: 'Neurix vs LM Studio, Ollama, Jan and PocketPal',
    description: 'Six apps that run AI on your own device, side by side: which work on Windows, Android and iPhone, which are open source, and who each one suits.',
    updated: '2026-12-23',
  },
]
