# Streamer Stat Checker

A Discord bot that shows YouTube live-stream statistics on demand for any public channel. The channel doesn't need to be yours: everything comes from public data through the YouTube Data API v3.

## Commands

All commands take an optional `channel` option: an `@handle`, a channel ID (`UC...`) or a `youtube.com/@handle` or `/channel/` URL. If you leave it out, the bot uses `DEFAULT_CHANNEL`.

| Command | Shows |
| --- | --- |
| `/live` | Whether the streamer is live. If live: viewers watching now, uptime, start time, views, likes and comments. If offline: the last stream and the next scheduled one. |
| `/channel` | Subscribers, total views, video count, creation date |
| `/streams [count]` | Recent finished streams, with date, duration, views and likes, plus totals |
| `/schedule` | Upcoming scheduled streams, shown in each viewer's local time |

## Setup

Requires Node.js 22 or later.

1. **Create the Discord bot.** At <https://discord.com/developers/applications>, create an application. Under **Bot**, reset and copy the token. Under **General Information**, copy the Application ID.
2. **Invite it to your server.** Under **OAuth2 → URL Generator**, tick the `bot` and `applications.commands` scopes and the **Send Messages** and **Embed Links** permissions, then open the generated URL.
3. **Get a YouTube API key.** In the [Google Cloud Console](https://console.cloud.google.com/), create a project, enable **YouTube Data API v3**, then go to **Credentials → Create credentials → API key**. Restricting the key to the YouTube Data API is recommended.
4. **Configure and run:**

   ```sh
   npm install
   cp .env.example .env      # then fill in the values
   npm run deploy-commands   # register the slash commands (repeat when commands change)
   npm start
   ```

   Set `DISCORD_GUILD_ID` while developing: guild commands register instantly, while global ones can take up to an hour to appear.

## API quota

YouTube gives each API key 10,000 quota units a day. The bot avoids `search.list`, which costs 100 units per call. Instead it reads the channel's uploads playlist and calls `videos.list`, so one lookup costs about 3 units. Responses are cached for `CACHE_TTL_SECONDS` (60 by default), so repeated commands within that window cost nothing. That comes to roughly 3,000 uncached lookups a day.

## Limitations

- **Live viewer count** is "Hidden" if the streamer has turned off the public viewer count.
- **Subscriber counts** are rounded by YouTube (for example 1.23M), and hidden if the streamer hides them.
- **Detection window:** live, upcoming and past streams are found among the channel's 50 most recent uploads. A channel that posts many videos between streams might push an older scheduled stream out of that window.
- **Members-only streams** may not appear in the uploads playlist.
- **Not available from the API:** chat messages per minute, peak viewers, Super Chat totals and other analytics that only the channel owner can see.

## Development

```sh
npm test   # runs offline against a mocked YouTube API
```

- `src/youtube.js`: YouTube API client (channel lookup, stream classification, caching)
- `src/commands.js`: slash command definitions and embeds
- `src/index.js`: Discord client and interaction handling
- `src/deploy-commands.js`: registers the slash commands with Discord
