const http = require('http');
const mongoose = require('mongoose');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionsBitField,
  ChannelType
} = require('discord.js');

// --- CONFIGURATION ---
const CONFIG = {
  SERVER_NAME: 'DWEEPCRAFT',
  SERVER_IP: 'play.dweepcraft.com',
  PRICE: 50,
  DURATION_DAYS: 30,
  MEMBER_ROLE_ID: '1584479295294939216',
  LOG_CHANNEL_ID: '1585289744487551107',
  MC_CONSOLE_CHANNEL_ID: 'YAHAN_DISCORDSRV_CONSOLE_ID', // Agar DiscordSRV use karte ho toh ID daalo
  QR_IMAGE_URL: 'https://i.imgur.com/placeholder.png' // Apna QR code image link yahan rakho
};

// --- KEEP-ALIVE SERVER (24/7 UptimeRobot) ---
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DWEEPCRAFT Bot is Online 24/7!');
}).listen(PORT, () => console.log('Keep-alive server running!'));

// --- MONGODB SCHEMA & MODEL ---
const membershipSchema = new mongoose.Schema({
  discordId: { type: String, required: true, unique: true },
  mcName: { type: String, required: true },
  amount: { type: Number, default: CONFIG.PRICE },
  purchasedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
});

const Membership = mongoose.model('Membership', membershipSchema);

// --- DISCORD CLIENT ---
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

client.once('ready', async () => {
  console.log(`✅ Bot Online hai: ${client.user.tag}`);

  // MongoDB Connect
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ MongoDB Atlas connected successfully!');
  } catch (err) {
    console.error('❌ MongoDB connection error:', err);
  }

  // Auto-expire check har 10 minute mein
  setInterval(checkExpiredMemberships, 10 * 60 * 1000);
});

// --- AUTO EXPIRE FUNCTION ---
async function checkExpiredMemberships() {
  try {
    const now = new Date();
    const expiredList = await Membership.find({ expiresAt: { $lte: now } });

    for (const record of expiredList) {
      for (const guild of client.guilds.cache.values()) {
        const member = await guild.members.fetch(record.discordId).catch(() => null);
        if (member && member.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
          await member.roles.remove(CONFIG.MEMBER_ROLE_ID).catch(() => null);
        }

        const mcChannel = guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
        if (mcChannel) {
          mcChannel.send(`lp user ${record.mcName} parent remove vip`);
          mcChannel.send(`whitelist remove ${record.mcName}`);
        }

        const logChannel = guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
        if (logChannel) {
          logChannel.send(`⏰ **Membership Expired:** <@${record.discordId}> (MC: \`${record.mcName}\`) ki 30-day membership khatam ho gayi hai.`);
        }
      }
      await Membership.deleteOne({ _id: record._id });
    }
  } catch (err) {
    console.error('Expiry check error:', err);
  }
}

// --- APPROVE HELPER FUNCTION ---
async function approveMember(guild, targetMember, mcName, approvedBy) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.DURATION_DAYS * 24 * 60 * 60 * 1000);

  // MongoDB mein save ya update karo
  await Membership.findOneAndUpdate(
    { discordId: targetMember.id },
    {
      discordId: targetMember.id,
      mcName,
      amount: CONFIG.PRICE,
      purchasedAt: now,
      expiresAt
    },
    { upsert: true, new: true }
  );

  // Discord Role do
  if (!targetMember.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
    await targetMember.roles.add(CONFIG.MEMBER_ROLE_ID);
  }

  // Minecraft VIP & Whitelist (DiscordSRV)
  const mcChannel = guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
  if (mcChannel) {
    mcChannel.send(`whitelist add ${mcName}`);
    mcChannel.send(`lp user ${mcName} parent add vip`);
  }

  // Log Channel mein update
  const logChannel = guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
  if (logChannel) {
    logChannel.send(`✅ **Membership Approved:** ${targetMember} | MC: \`${mcName}\` | Plan: ₹${CONFIG.PRICE} (30 Days) | By: ${approvedBy}`);
  }

  return expiresAt;
}

// --- PREFIX COMMANDS (!) ---
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.content.startsWith('!')) return;

  const args = message.content.slice(1).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // 1. HELP
  if (command === 'help') {
    const embed = new EmbedBuilder()
      .setColor('#00AAFF')
      .setTitle(`📌 ${CONFIG.SERVER_NAME} Bot Commands`)
      .setDescription(
        '`!ip` - Server IP dekho\n' +
        '`!check [@user]` - Membership validity check karo\n' +
        '**Admin Commands:**\n' +
        '`!setup` - Ticket & Membership panel lagao\n' +
        '`!approve @user <MC_IGN>` - Manually membership approve karo\n' +
        '`!members` ya `!list` - Active members list dekho\n' +
        '`!remove @user` - Kisi member ko manually remove karo\n' +
        '`!nuke` - Channel clear karo'
      );
    return message.reply({ embeds: [embed] });
  }

  // 2. IP
  if (command === 'ip') {
    return message.reply(`🎮 **${CONFIG.SERVER_NAME} Server IP:** \`${CONFIG.SERVER_IP}\``);
  }

  // 3. CHECK
  if (command === 'check') {
    const target = message.mentions.members.first() || message.member;
    const data = await Membership.findOne({ discordId: target.id });
    if (!data) {
      return message.reply(`ℹ️ ${target.user.username} ke paas koi active membership nahi hai.`);
    }
    const expiryUnix = Math.floor(new Date(data.expiresAt).getTime() / 1000);
    return message.reply(
      `✅ **Active Membership**\n` +
      `👤 User: ${target}\n` +
      `🎮 MC IGN: \`${data.mcName}\`\n` +
      `⏳ Expires: <t:${expiryUnix}:R> (<t:${expiryUnix}:d>)`
    );
  }

  // Admin check
  if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
    return;
  }

  // 4. SETUP TICKET PANEL
  if (command === 'setup') {
    const embed = new EmbedBuilder()
      .setColor('#00FF88')
      .setTitle(`💎 ${CONFIG.SERVER_NAME} VIP Membership`)
      .setDescription(
        `**Plan:** ₹${CONFIG.PRICE} / ${CONFIG.DURATION_DAYS} Days\n\n` +
        `Neeche menu se **Buy Membership** select karein aur apna Minecraft IGN daalein.`
      );

    const menu = new StringSelectMenuBuilder()
      .setCustomId('ticket_select')
      .setPlaceholder('Yahan se option select karein...')
      .addOptions([
        {
          label: `VIP Membership (₹${CONFIG.PRICE} / 30 Days)`,
          description: 'Purchase karne ke liye ticket open karein',
          value: 'buy_vip',
          emoji: '💎'
        }
      ]);

    const row = new ActionRowBuilder().addComponents(menu);
    await message.channel.send({ embeds: [embed], components: [row] });
    return message.delete().catch(() => null);
  }

  // 5. NUKE
  if (command === 'nuke') {
    const pos = message.channel.position;
    const newChannel = await message.channel.clone();
    await message.channel.delete();
    await newChannel.setPosition(pos);
    return newChannel.send('💣 Channel nuked & cleaned!');
  }

  // 6. MANUAL APPROVE
  if (command === 'approve') {
    const target = message.mentions.members.first();
    const mcName = args[1];
    if (!target || !mcName) {
      return message.reply('⚠️ Sahi format: `!approve @user <MC_IGN>`');
    }
    try {
      const expiresAt = await approveMember(message.guild, target, mcName, message.author);
      const expiryUnix = Math.floor(expiresAt.getTime() / 1000);
      return message.reply(`✅ **Approved!** ${target} (MC: \`${mcName}\`) ko VIP mil gaya hai. Expires: <t:${expiryUnix}:d>`);
    } catch (err) {
      console.error(err);
      return message.reply('❌ Role dene mein error aaya. Check karo Bot ka role upar ho.');
    }
  }

  // 6.5. ALL ACTIVE MEMBERS LIST (!members ya !list)
  if (command === 'members' || command === 'list') {
    const allMembers = await Membership.find({}).sort({ expiresAt: 1 });
    if (allMembers.length === 0) {
      return message.reply('ℹ️ Abhi koi active membership nahi hai.');
    }

    const lines = allMembers.map((m, i) => {
      const exp = Math.floor(new Date(m.expiresAt).getTime() / 1000);
      return `**${i + 1}.** <@${m.discordId}> | MC: \`${m.mcName}\` | Exp: <t:${exp}:R>`;
    });

    const embed = new EmbedBuilder()
      .setColor('#00AAFF')
      .setTitle(`📋 Active Memberships (${allMembers.length})`)
      .setDescription(lines.join('\n').slice(0, 4000));

    return message.reply({ embeds: [embed] });
  }

  // 6.6. MANUAL REMOVE MEMBERSHIP (!remove @user)
  if (command === 'remove') {
    const target = message.mentions.members.first();
    if (!target) {
      return message.reply('⚠️ Sahi format: `!remove @user`');
    }

    const data = await Membership.findOne({ discordId: target.id });
    if (!data) {
      return message.reply(`ℹ️ ${target.user.username} ke paas koi active membership nahi hai.`);
    }

    try {
      if (target.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
        await target.roles.remove(CONFIG.MEMBER_ROLE_ID);
      }

      const mcChannel = message.guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
      if (mcChannel) {
        mcChannel.send(`lp user ${data.mcName} parent remove vip`);
        mcChannel.send(`whitelist remove ${data.mcName}`);
      }

      const logChannel = message.guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
      if (logChannel) {
        logChannel.send(`🗑️ **Membership Removed:** ${target} (MC: \`${data.mcName}\`) ki membership ${message.author} ne remove kar di hai.`);
      }

      await Membership.deleteOne({ discordId: target.id });
      return message.reply(`✅ **Done!** ${target} (MC: \`${data.mcName}\`) ki membership, role aur whitelist hata diya gaya hai.`);
    } catch (err) {
      console.error(err);
      return message.reply('❌ Role hatane mein error aaya.');
    }
  }
});

// --- INTERACTIONS (SELECT MENU, MODAL, BUTTONS) ---
client.on('interactionCreate', async (interaction) => {
  // 1. Select Menu -> Modal open karo
  if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_select') {
    const modal = new ModalBuilder()
      .setCustomId('ign_modal')
      .setTitle('Minecraft Username Daalein');

    const ignInput = new TextInputBuilder()
      .setCustomId('mc_ign')
      .setLabel('Apna exact Minecraft IGN likho')
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(ignInput));
    return interaction.showModal(modal);
  }

  // 2. Modal Submit -> Ticket Channel banao
  if (interaction.isModalSubmit() && interaction.customId === 'ign_modal') {
    const mcIgn = interaction.fields.getTextInputValue('mc_ign').trim();
    const guild = interaction.guild;

    const channel = await guild.channels.create({
      name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, ''),
      type: ChannelType.GuildText,
      permissionOverwrites: [
        { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages] },
        { id: client.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ManageChannels] }
      ]
    });

    const embed = new EmbedBuilder()
      .setColor('#FFAA00')
      .setTitle(`🎫 VIP Membership Ticket`)
      .setDescription(
        `👤 **User:** ${interaction.user}\n` +
        `🎮 **MC IGN:** \`${mcIgn}\`\n` +
        `💰 **Amount:** ₹${CONFIG.PRICE} / ${CONFIG.DURATION_DAYS} Days\n\n` +
        `Neeche diye gaye QR code par payment karke **screenshot** yahan bhej do. Staff verify karke approve kar dega.`
      )
      .setImage(CONFIG.QR_IMAGE_URL);

    const approveBtn = new ButtonBuilder()
      .setCustomId(`approve_${interaction.user.id}_${mcIgn}`)
      .setLabel('Approve (Admin Only)')
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅');

    const row = new ActionRowBuilder().addComponents(approveBtn);
    await channel.send({ content: `${interaction.user}`, embeds: [embed], components: [row] });

    return interaction.reply({ content: `✅ Tumhara ticket ban gaya hai: ${channel}`, ephemeral: true });
  }

  // 3. Approve Button -> Close Ticket Button
  if (interaction.isButton() && interaction.customId.startsWith('approve_')) {
    if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: '❌ Sirf Admins yeh button daba sakte hain!', ephemeral: true });
    }

    const parts = interaction.customId.split('_');
    const userId = parts[1];
    const mcName = parts.slice(2).join('_');

    const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);
    if (!targetMember) {
      return interaction.reply({ content: '❌ User server mein nahi mila.', ephemeral: true });
    }

    await approveMember(interaction.guild, targetMember, mcName, interaction.user);

    const closeBtn = new ButtonBuilder()
      .setCustomId('close_ticket')
      .setLabel('Close Ticket')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔒');

    await interaction.update({ components: [new ActionRowBuilder().addComponents(closeBtn)] });
    return interaction.followUp(`✅ **Payment Approved!** ${targetMember} ko VIP role de diya gaya hai.`);
  }

  // 4. Close Ticket Button
  if (interaction.isButton() && interaction.customId === 'close_ticket') {
    await interaction.reply('🔒 Yeh ticket **5 seconds** mein delete ho jayega...');
    setTimeout(() => {
      interaction.channel.delete().catch(() => null);
    }, 5000);
  }
});

client.login(process.env.TOKEN);
