import { EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import {
  bestThumbnail,
  channelUrl,
  discordTime,
  formatCompact,
  formatDuration,
  formatNumber,
  truncate,
  videoUrl,
} from './format.js';

const YOUTUBE_RED = 0xff0000;
const OFFLINE_GREY = 0x5865f2;

const channelOption = (option) =>
  option
    .setName('channel')
    .setDescription('YouTube @handle, channel ID or URL (defaults to the configured streamer)');

function authorFor(channel) {
  return {
    name: channel.snippet.title,
    url: channelUrl(channel),
    iconURL: channel.snippet.thumbnails?.default?.url,
  };
}

function streamLine(video) {
  const d = video.liveStreamingDetails;
  const duration = formatDuration(Date.parse(d.actualEndTime) - Date.parse(d.actualStartTime));
  const title = truncate(video.snippet.title, 80).replace(/[[\]]/g, '');
  return (
    `**[${title}](${videoUrl(video)})**\n` +
    `${discordTime(d.actualStartTime, 'D')} · ${duration} · ` +
    `${formatNumber(video.statistics?.viewCount)} views · ${formatNumber(video.statistics?.likeCount)} likes`
  );
}

/** /live — is the streamer live right now, and how is the stream doing? */
async function live({ youtube, channelInput }) {
  const { channel, live: stream, upcoming, past } = await youtube.getStreamOverview(channelInput);

  if (!stream) {
    const embed = new EmbedBuilder()
      .setColor(OFFLINE_GREY)
      .setAuthor(authorFor(channel))
      .setTitle(`${channel.snippet.title} is offline`)
      .setThumbnail(channel.snippet.thumbnails?.high?.url ?? null);

    const lastStream = past[0];
    if (lastStream) {
      embed.addFields({
        name: 'Last stream',
        value: `${streamLine(lastStream)}\nEnded ${discordTime(lastStream.liveStreamingDetails.actualEndTime)}`,
      });
    }
    const next = upcoming[0];
    if (next) {
      embed.addFields({
        name: 'Next scheduled stream',
        value: `**[${truncate(next.snippet.title, 80)}](${videoUrl(next)})**\n${discordTime(next.liveStreamingDetails?.scheduledStartTime, 'f')} (${discordTime(next.liveStreamingDetails?.scheduledStartTime)})`,
      });
    }
    if (!lastStream && !next) embed.setDescription('No recent or scheduled streams found.');
    return { embeds: [embed] };
  }

  const d = stream.liveStreamingDetails ?? {};
  const uptime = d.actualStartTime ? formatDuration(Date.now() - Date.parse(d.actualStartTime)) : '—';
  const embed = new EmbedBuilder()
    .setColor(YOUTUBE_RED)
    .setAuthor(authorFor(channel))
    .setTitle(`🔴 LIVE: ${truncate(stream.snippet.title, 240)}`)
    .setURL(videoUrl(stream))
    .setImage(bestThumbnail(stream.snippet.thumbnails))
    .addFields(
      // concurrentViewers is omitted when the streamer hides the live viewer count.
      { name: 'Watching now', value: d.concurrentViewers ? formatNumber(d.concurrentViewers) : 'Hidden', inline: true },
      { name: 'Uptime', value: uptime, inline: true },
      { name: 'Started', value: discordTime(d.actualStartTime), inline: true },
      { name: 'Total views', value: formatNumber(stream.statistics?.viewCount), inline: true },
      { name: 'Likes', value: formatNumber(stream.statistics?.likeCount), inline: true },
      { name: 'Comments', value: formatNumber(stream.statistics?.commentCount), inline: true },
    )
    .setFooter({ text: 'YouTube data can lag by up to a minute' })
    .setTimestamp();
  return { embeds: [embed] };
}

/** /channel — overall channel statistics. */
async function channelStats({ youtube, channelInput }) {
  const channel = await youtube.getChannel(channelInput);
  const s = channel.statistics ?? {};

  const embed = new EmbedBuilder()
    .setColor(YOUTUBE_RED)
    .setTitle(channel.snippet.title)
    .setURL(channelUrl(channel))
    .setThumbnail(channel.snippet.thumbnails?.high?.url ?? null)
    .setDescription(truncate(channel.snippet.description || '*No description*', 300))
    .addFields(
      {
        name: 'Subscribers',
        // YouTube's public API rounds subscriber counts down to 3 significant figures.
        value: s.hiddenSubscriberCount ? 'Hidden' : `~${formatCompact(s.subscriberCount)}`,
        inline: true,
      },
      { name: 'Total views', value: formatNumber(s.viewCount), inline: true },
      { name: 'Videos', value: formatNumber(s.videoCount), inline: true },
      { name: 'Channel created', value: discordTime(channel.snippet.publishedAt, 'D'), inline: true },
      { name: 'Country', value: channel.snippet.country ?? '—', inline: true },
      { name: 'Handle', value: channel.snippet.customUrl ?? '—', inline: true },
    )
    .setTimestamp();
  return { embeds: [embed] };
}

/** /streams — the most recent finished streams. */
async function recentStreams({ youtube, channelInput, interaction }) {
  const count = interaction.options.getInteger('count') ?? 5;
  const { channel, past } = await youtube.getStreamOverview(channelInput);

  const embed = new EmbedBuilder()
    .setColor(YOUTUBE_RED)
    .setAuthor(authorFor(channel))
    .setTitle('Recent streams');

  const streams = past.slice(0, count);
  if (streams.length === 0) {
    embed.setDescription('No past streams found among the channel\'s 50 most recent uploads.');
    return { embeds: [embed] };
  }

  const totalMs = streams.reduce(
    (sum, v) => sum + (Date.parse(v.liveStreamingDetails.actualEndTime) - Date.parse(v.liveStreamingDetails.actualStartTime)),
    0,
  );
  const totalViews = streams.reduce((sum, v) => sum + Number(v.statistics?.viewCount ?? 0), 0);

  embed
    .setDescription(streams.map(streamLine).join('\n\n'))
    .setFooter({
      text: `Last ${streams.length} streams: ${formatDuration(totalMs)} streamed · avg ${formatNumber(Math.round(totalViews / streams.length))} views`,
    });
  return { embeds: [embed] };
}

/** /schedule — upcoming scheduled streams. */
async function schedule({ youtube, channelInput }) {
  const { channel, upcoming } = await youtube.getStreamOverview(channelInput);

  const embed = new EmbedBuilder()
    .setColor(OFFLINE_GREY)
    .setAuthor(authorFor(channel))
    .setTitle('Upcoming streams');

  if (upcoming.length === 0) {
    embed.setDescription('No streams are scheduled right now.');
  } else {
    embed.setDescription(
      upcoming
        .slice(0, 10)
        .map((v) => {
          const at = v.liveStreamingDetails?.scheduledStartTime;
          return `**[${truncate(v.snippet.title, 80)}](${videoUrl(v)})**\n${discordTime(at, 'f')} (${discordTime(at)})`;
        })
        .join('\n\n'),
    );
  }
  return { embeds: [embed] };
}

export const commands = [
  {
    data: new SlashCommandBuilder()
      .setName('live')
      .setDescription('Check whether the streamer is live and show current stream stats')
      .addStringOption(channelOption),
    execute: live,
  },
  {
    data: new SlashCommandBuilder()
      .setName('channel')
      .setDescription('Show channel statistics: subscribers, total views, video count')
      .addStringOption(channelOption),
    execute: channelStats,
  },
  {
    data: new SlashCommandBuilder()
      .setName('streams')
      .setDescription('Show recent past streams with duration, views and likes')
      .addStringOption(channelOption)
      .addIntegerOption((option) =>
        option.setName('count').setDescription('How many streams to show (1-10)').setMinValue(1).setMaxValue(10),
      ),
    execute: recentStreams,
  },
  {
    data: new SlashCommandBuilder()
      .setName('schedule')
      .setDescription('Show upcoming scheduled streams')
      .addStringOption(channelOption),
    execute: schedule,
  },
];
