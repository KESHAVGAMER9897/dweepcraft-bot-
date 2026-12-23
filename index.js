const http = require('http');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  PermissionsBitField,
  ActivityType,
  Events,
} = require('discord.js');

// 1. Render Free Web Service ke liye HTTP server (port timeout error nahi aayega)
const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('DC-MANAGER Bot is Online!');
  })
  .listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] Web server port ${PORT} par chal raha hai.`);
  });

// 2. Token check (Render ke Environment tab se aayega)
const TOKEN = process.env.TOKEN;
const PREFIX = process.env.PREFIX || '!';

if (!TOKEN) {
  console.error('[ERROR] TOKEN missing hai! Render ke Environment tab me TOKEN add karo.');
  process.exit(1);
}

// 3. Discord Client setup
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

// Bot online hone par
client.once(Events.ClientReady, (readyClient) => {
  console.log(`[BOT] Logged in as ${readyClient.user.tag}`);
  readyClient.user.setActivity(`${PREFIX}help | Server Manager`, {
    type: ActivityType.Watching,
  });
});

// 4. Commands handler
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift().toLowerCase();

  try {
    // !ping
    if (command === 'ping') {
      const sent = await message.reply('Ping check ho raha hai...');
      const latency = sent.createdTimestamp - message.createdTimestamp;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('Pong!')
        .addFields(
          { name: 'Bot Latency', value: `${latency}ms`, inline: true },
          { name: 'API Ping', value: `${Math.round(client.ws.ping)}ms`, inline: true }
        );
      return sent.edit({ content: '', embeds: [embed] });
    }

    // !help
    if (command === 'help') {
      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle('DC-MANAGER Commands')
        .setDescription(`Current Prefix: \`${PREFIX}\``)
        .addFields(
          { name: `${PREFIX}ping`, value: 'Bot ka status aur ping check karo' },
          { name: `${PREFIX}serverinfo`, value: 'Server ki details dekho' },
          { name: `${PREFIX}clear <1-100>`, value: 'Channel ke purane messages delete karo' },
          { name: `${PREFIX}kick @user [reason]`, value: 'Member ko server se kick karo' },
          { name: `${PREFIX}ban @user [reason]`, value: 'Member ko server se ban karo' },
          { name: `${PREFIX}say <message>`, value: 'Bot se announcement bhejwaao' }
        )
        .setFooter({ text: 'DC-MANAGER • Hosted on Render' });
      return message.reply({ embeds: [embed] });
    }

    // !serverinfo
    if (command === 'serverinfo') {
      const { guild } = message;
      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle(guild.name)
        .setThumbnail(guild.iconURL({ dynamic: true }))
        .addFields(
          { name: 'Total Members', value: `${guild.memberCount}`, inline: true },
          { name: 'Boost Level', value: `Level ${guild.premiumTier}`, inline: true },
          {
            name: 'Created On',
            value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`,
            inline: true,
          }
        );
      return message.reply({ embeds: [embed] });
    }

    // !clear <number>
    if (command === 'clear') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
        return message.reply('Tumhare paas **Manage Messages** permission nahi hai.');
      }
      if (!message.guild.members.me.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
        return message.reply('Mujhe is channel me **Manage Messages** permission do.');
      }

      const amount = parseInt(args[0], 10);
      if (isNaN(amount) || amount < 1 || amount > 100) {
        return message.reply(`Sahi number daalo (1 se 100 ke beech). Example: \`${PREFIX}clear 10\``);
      }

      const deleted = await message.channel.bulkDelete(amount, true);
      const replyMsg = await message.channel.send(`${deleted.size} messages delete kar diye gaye.`);
      setTimeout(() => replyMsg.delete().catch(() => {}), 4000);
      return;
    }

    // !kick @user [reason]
    if (command === 'kick') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.KickMembers)) {
        return message.reply('Tumhare paas **Kick Members** permission nahi hai.');
      }
      const target = message.mentions.members.first();
      if (!target) {
        return message.reply(`Kise kick karna hai usko mention karo. Example: \`${PREFIX}kick @user spam\``);
      }
      if (!target.kickable) {
        return message.reply('Main is member ko kick nahi kar sakta (unka role mere role se upar ya barabar hai).');
      }

      const reason = args.slice(1).join(' ') || 'Koi reason nahi diya gaya';
      await target.kick(reason);
      return message.reply(`**${target.user.tag}** ko kick kar diya gaya. Reason: ${reason}`);
    }

    // !ban @user [reason]
    if (command === 'ban') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.BanMembers)) {
        return message.reply('Tumhare paas **Ban Members** permission nahi hai.');
      }
      const target = message.mentions.members.first();
      if (!target) {
        return message.reply(`Kise ban karna hai usko mention karo. Example: \`${PREFIX}ban @user rules break\``);
      }
      if (!target.bannable) {
        return message.reply('Main is member ko ban nahi kar sakta (unka role mere role se upar ya barabar hai).');
      }

      const reason = args.slice(1).join(' ') || 'Koi reason nahi diya gaya';
      await target.ban({ reason });
      return message.reply(`**${target.user.tag}** ko ban kar diya gaya. Reason: ${reason}`);
    }

    // !say <message>
    if (command === 'say') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
        return message.reply('Tumhare paas **Manage Messages** permission nahi hai.');
      }
      const text = args.join(' ');
      if (!text) {
        return message.reply(`Kuch text to likho. Example: \`${PREFIX}say Hello everyone!\``);
      }
      await message.delete().catch(() => {});
      return message.channel.send(text);
    }
  } catch (err) {
    console.error(`[COMMAND ERROR] ${command}:`, err);
    message.reply('Command chalane me kuch error aa gaya, logs check karo.').catch(() => {});
  }
});

// 5. Anti-crash handlers (chote error se bot band nahi hoga)
client.on('error', (err) => console.error('[CLIENT ERROR]', err));
process.on('unhandledRejection', (err) => console.error('[UNHANDLED REJECTION]', err));
process.on('uncaughtException', (err) => console.error('[UNCAUGHT EXCEPTION]', err));

// 6. Bot Login
client.login(TOKEN).catch((err) => {
  console.error('[LOGIN ERROR] Bot login fail ho gaya (TOKEN check karo):', err.message);
});
