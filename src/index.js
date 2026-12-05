import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { commands } from './commands.js';
import { loadConfig } from './config.js';
import { YouTubeClient, YouTubeError } from './youtube.js';

const config = loadConfig();
const youtube = new YouTubeClient(config.youtubeApiKey, { cacheTtlSeconds: config.cacheTtlSeconds });
const commandMap = new Map(commands.map((c) => [c.data.name, c]));

// Slash commands need no privileged intents.
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}. Default channel: ${config.defaultChannel ?? '(none set)'}`);
});

function userFacingError(err) {
  if (err instanceof YouTubeError) {
    if (err.reason === 'quotaExceeded') return 'The daily YouTube API quota is used up. Try again after midnight Pacific time.';
    if (err.reason === 'keyInvalid' || err.status === 403) return 'The bot\'s YouTube API key was rejected. Check YOUTUBE_API_KEY.';
    return err.message;
  }
  return 'Something went wrong while fetching YouTube data.';
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const command = commandMap.get(interaction.commandName);
  if (!command) return;

  const channelInput = interaction.options.getString('channel') ?? config.defaultChannel;
  if (!channelInput) {
    await interaction.reply({
      content: 'No channel given and no DEFAULT_CHANNEL is configured. Pass a `channel` option, e.g. `@somestreamer`.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // YouTube calls can take longer than Discord's 3-second reply window, so defer first.
  await interaction.deferReply();
  try {
    await interaction.editReply(await command.execute({ youtube, channelInput, interaction }));
  } catch (err) {
    if (!(err instanceof YouTubeError) || !err.reason) console.error(`/${interaction.commandName} failed:`, err);
    await interaction.editReply({ content: `⚠️ ${userFacingError(err)}` }).catch(() => {});
  }
});

client.login(config.discordToken);
