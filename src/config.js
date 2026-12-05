function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return value;
}

function optional(name) {
  return process.env[name]?.trim() || undefined;
}

export function loadConfig({ needYouTube = true } = {}) {
  return {
    discordToken: required('DISCORD_TOKEN'),
    discordClientId: required('DISCORD_CLIENT_ID'),
    discordGuildId: optional('DISCORD_GUILD_ID'),
    youtubeApiKey: needYouTube ? required('YOUTUBE_API_KEY') : optional('YOUTUBE_API_KEY'),
    defaultChannel: optional('DEFAULT_CHANNEL'),
    cacheTtlSeconds: Number(optional('CACHE_TTL_SECONDS') ?? 60),
  };
}
