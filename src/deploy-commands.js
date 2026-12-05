// Registers the slash commands with Discord. Run once, and again whenever command definitions change.
import { REST, Routes } from 'discord.js';
import { commands } from './commands.js';
import { loadConfig } from './config.js';

const config = loadConfig({ needYouTube: false });
const rest = new REST().setToken(config.discordToken);
const body = commands.map((c) => c.data.toJSON());

// Guild commands appear instantly; global commands can take up to an hour to show up.
const route = config.discordGuildId
  ? Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId)
  : Routes.applicationCommands(config.discordClientId);

const result = await rest.put(route, { body });
console.log(
  `Registered ${result.length} commands ${config.discordGuildId ? `to guild ${config.discordGuildId}` : 'globally'}: ` +
    result.map((c) => `/${c.name}`).join(', '),
);
