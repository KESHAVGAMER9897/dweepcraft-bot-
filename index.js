const http = require('http');
const mongoose = require('mongoose');
const {
  Client,
  Events,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionsBitField,
  ChannelType,
  MessageFlags
} = require('discord.js');

// --- CONFIGURATION ---
const CONFIG = {
  SERVER_NAME: 'DWEEPCRAFT',
  SERVER_IP: 'play.dweepcraft.com',
  PRICE: 50,
  DURATION_DAYS: 30,
  MEMBER_ROLE_ID: '1584479295294939216',
  LOG_CHANNEL_ID: '1585289744487551107',
  MC_CONSOLE_CHANNEL_ID: '', // DiscordSRV console channel ID (optional)
  QR_IMAGE_URL: 'https://i.imgur.com/placeholder.png' // Apna QR code link yahan daalo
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

// --- HELPER: SEND LOG EMBED ---
async function sendLog(guild, embed) {
  try {
    const logChannel =
      (await guild.channels.fetch(CONFIG.LOG_CHANNEL_ID).catch(() => null)) ||
      (await client.channels.fetch(CONFIG.LOG_CHANNEL_ID).catch(() => null));

    if (!logChannel) {
      console.error(`❌ Log channel (${CONFIG.LOG_CHANNEL_ID}) nahi mila! ID check karo.`);
      return;
    }
    await logChannel.send({ embeds: [embed] });
    console.log(`✅ Transaction log sent to #${logChannel.name}`);
  } catch (err) {
    console.error('❌ Transaction log error (Bot ki channel permissions check karo):', err.message);
  }
}

// --- HELPER: SEND MINECRAFT CONSOLE COMMANDS ---
async function sendMcCommands(guild, commands) {
  if (!/^\d{17,20}$/.test(CONFIG.MC_CONSOLE_CHANNEL_ID)) return;
  try {
    const mcChannel = await guild.channels.fetch(CONFIG.MC_CONSOLE_CHANNEL_ID).catch(() => null);
    if (!mcChannel) return;
    for (const cmd of commands) {
      await mcChannel.send(cmd);
    }
  } catch (err) {
    console.error('❌ MC Console command error:', err.message);
  }
}

// --- BOT READY EVENT ---
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Bot Online hai: ${readyClient.user.tag}`);

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ MongoDB Atlas connected successfully!');
  } catch (err) {
    console.error('❌ MongoDB connection error:', err);
  }

  // Har 10 minute mein expired memberships check karega
  setInterval(checkExpiredMemberships, 10 * 60 * 1000);
});

// --- AUTO EXPIRE FUNCTION ---
async function checkExpiredMemberships() {
  if (mongoose.connection.readyState !== 1) return;

  try {
    const now = new Date();
    const expiredList = await Membership.find({ expiresAt: { $lte: now } });

    for (const record of expiredList) {
      for (const guild of client.guilds.cache.values()) {
        const member = await guild.members.fetch(record.discordId).catch(() => null);
        if (member && member.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
          await member.roles.remove(CONFIG.MEMBER_ROLE_ID).catch(() => null);
        }

        await sendMcCommands(guild, [
          `lp user ${record.mcName} parent remove vip`,
          `whitelist remove ${record.mcName}`
        ]);

        const expireEmbed = new EmbedBuilder()
          .setColor('#FF4444')
          .setTitle('⏰ Membership Expired')
          .addFields(
            { name: 'User', value: `<@${record.discordId}> (\`${record.discordId}\`)`, inline: true },
            { name: 'MC IGN', value: `\`${record.mcName}\``, inline: true }
          )
          .setTimestamp();

        await sendLog(guild, expireEmbed);
      }

      await Membership.deleteOne({ _id: record._id });
    }
  } catch (err) {
    console.error('❌ Expiry check error:', err);
  }
}

// --- APPROVE HELPER FUNCTION ---
async function approveMember(guild, targetMember, mcName, approvedBy) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.DURATION_DAYS * 24 * 60 * 60 * 1000);
  const expiryUnix = Math.floor(expiresAt.getTime() / 1000);

  // 1. MongoDB mein save ya update karo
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

  // 2. Discord Role do
  if (!targetMember.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
    await targetMember.roles.add(CONFIG.MEMBER_ROLE_ID);
  }

  // 3. Minecraft VIP & Whitelist (DiscordSRV)
  await sendMcCommands(guild, [
    `whitelist add ${mcName}`,
    `lp user ${mcName} parent add vip`
  ]);

  // 4. Transaction Log Channel mein Embed bhejo
  const txEmbed = new EmbedBuilder()
    .setColor('#00FF88')
    .setTitle('💰 New Membership Transaction')
    .addFields(
      { name: '👤 User', value: `${targetMember} (\`${targetMember.id}\`)`, inline: true },
      { name: '🎮 MC IGN', value: `\`${mcName}\``, inline: true },
      { name: '💵 Amount', value: `₹${CONFIG.PRICE} (${CONFIG.DURATION_DAYS} Days)`, inline: true },
      { name: '⏳ Expires On', value: `<t:${expiryUnix}:D> (<t:${expiryUnix}:R>)`, inline: true },
      { name: '✅ Approved By', value: `${approvedBy}`, inline: true }
    )
    .setFooter({ text: CONFIG.SERVER_NAME })
    .setTimestamp();

  await sendLog(guild, txEmbed);

  return expiresAt;
}

// --- PREFIX COMMANDS (!) ---
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith('!')) return;

  const args = message.content.slice(1).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  try {
    // 1. HELP
    if (command === 'help') {
      const embed = new EmbedBuilder()
        .setColor('#00AAFF')
        .setTitle(`📌 ${CONFIG.SERVER_NAME} Bot Commands`)
        .setDescription(
          '`!ip` - Server IP dekho\n' +
          '`!check [@user]` - Membership validity check karo\n\n' +
          '**Admin Commands:**\n' +
          '`!setup` - Open Ticket panel lagao\n' +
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
        `⏳ Expires: <t:${expiryUnix}:R> (<t:${expiryUnix}:D>)`
      );
    }

    // --- ADMIN ONLY CHECK ---
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return;
    }

    // 4. SETUP TICKET PANEL (SIRF OPEN TICKET BUTTON)
    if (command === 'setup') {
      const embed = new EmbedBuilder()
        .setColor('#00FF88')
        .setTitle(`🎫 ${CONFIG.SERVER_NAME} Support & Membership`)
        .setDescription(
          `VIP Membership buy karne ya help ke liye neeche **Open Ticket** button par click karein.`
        )
        .setFooter({ text: `${CONFIG.SERVER_NAME} • Ticket System` });

      const openBtn = new ButtonBuilder()
        .setCustomId('open_ticket_btn')
        .setLabel('Open Ticket')
        .setStyle(ButtonStyle.Success)
        .setEmoji('🎫');

      const row = new ActionRowBuilder().addComponents(openBtn);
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
      const expiresAt = await approveMember(message.guild, target, mcName, message.author);
      const expiryUnix = Math.floor(expiresAt.getTime() / 1000);
      return message.reply(
        `✅ **Approved!** ${target} (MC: \`${mcName}\`) ko VIP mil gaya hai.\n⏳ Expires: <t:${expiryUnix}:D>`
      );
    }

    // 7. ALL ACTIVE MEMBERS LIST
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

    // 8. MANUAL REMOVE MEMBERSHIP
    if (command === 'remove') {
      const target = message.mentions.members.first();
      if (!target) {
        return message.reply('⚠️ Sahi format: `!remove @user`');
      }

      const data = await Membership.findOne({ discordId: target.id });
      if (!data) {
        return message.reply(`ℹ️ ${target.user.username} ke paas koi active membership nahi hai.`);
      }

      if (target.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
        await target.roles.remove(CONFIG.MEMBER_ROLE_ID);
      }

      await sendMcCommands(message.guild, [
        `lp user ${data.mcName} parent remove vip`,
        `whitelist remove ${data.mcName}`
      ]);

      const removeEmbed = new EmbedBuilder()
        .setColor('#FF4444')
        .setTitle('🗑️ Membership Removed')
        .addFields(
          { name: 'User', value: `${target} (\`${target.id}\`)`, inline: true },
          { name: 'MC IGN', value: `\`${data.mcName}\``, inline: true },
          { name: 'Removed By', value: `${message.author}`, inline: true }
        )
        .setTimestamp();

      await sendLog(message.guild, removeEmbed);
      await Membership.deleteOne({ discordId: target.id });

      return message.reply(
        `✅ **Done!** ${target} (MC: \`${data.mcName}\`) ki membership, role aur whitelist hata diya gaya hai.`
      );
    }
  } catch (err) {
    console.error('❌ Command error:', err);
    return message.reply('❌ Command chalane mein error aaya. Check karo Bot ka role sabse upar hai.');
  }
});

// --- INTERACTIONS (BUTTONS & MODAL) ---
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // 1. Open Ticket Button -> Private Ticket Channel banao + Membership Select Button bhejo
    if (interaction.isButton() && interaction.customId === 'open_ticket_btn') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const guild = interaction.guild;
      const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'user';

      const channel = await guild.channels.create({
        name: `ticket-${safeName}`,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          {
            id: guild.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.AttachFiles
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.EmbedLinks,
              PermissionsBitField.Flags.ManageChannels
            ]
          }
        ]
      });

      const welcomeEmbed = new EmbedBuilder()
        .setColor('#00AAFF')
        .setTitle(`👋 Welcome to ${CONFIG.SERVER_NAME} Ticket`)
        .setDescription(
          `Hello ${interaction.user}!\n\n` +
          `Membership buy karne ke liye neeche **Select Membership** button par click karein aur apna Minecraft IGN enter karein.`
        );

      const selectMembershipBtn = new ButtonBuilder()
        .setCustomId('select_membership_btn')
        .setLabel(`VIP Membership (₹${CONFIG.PRICE} / ${CONFIG.DURATION_DAYS} Days)`)
        .setStyle(ButtonStyle.Primary)
        .setEmoji('💎');

      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket')
        .setLabel('Close Ticket')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🔒');

      const row = new ActionRowBuilder().addComponents(selectMembershipBtn, closeBtn);
      await channel.send({ content: `${interaction.user}`, embeds: [welcomeEmbed], components: [row] });

      return await interaction.editReply({ content: `✅ Tumhara ticket ban gaya hai: ${channel}` });
    }

    // 2. Select Membership Button -> IGN Modal kholo
    if (interaction.isButton() && interaction.customId === 'select_membership_btn') {
      const modal = new ModalBuilder()
        .setCustomId('ign_modal')
        .setTitle('Minecraft Username Daalein');

      const ignInput = new TextInputBuilder()
        .setCustomId('mc_ign')
        .setLabel('Apna exact Minecraft IGN likho')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(25)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(ignInput));
      return await interaction.showModal(modal);
    }

    // 3. Modal Submit -> Isi Ticket mein QR Payment Embed + Approve Button bhejo
    if (interaction.isModalSubmit() && interaction.customId === 'ign_modal') {
      await interaction.deferReply();

      const mcIgn = interaction.fields.getTextInputValue('mc_ign').trim();

      const payEmbed = new EmbedBuilder()
        .setColor('#FFAA00')
        .setTitle('💳 VIP Membership Payment')
        .setDescription(
          `👤 **User:** ${interaction.user}\n` +
          `🎮 **MC IGN:** \`${mcIgn}\`\n` +
          `💰 **Plan:** VIP Membership — **₹${CONFIG.PRICE} / ${CONFIG.DURATION_DAYS} Days**\n\n` +
          `Neeche diye gaye QR code par payment karke **screenshot** isi ticket mein bhej do. Staff verify karke approve kar dega.`
        )
        .setImage(CONFIG.QR_IMAGE_URL);

      const approveBtn = new ButtonBuilder()
        .setCustomId(`approve_${interaction.user.id}_${mcIgn}`)
        .setLabel('Approve (Admin Only)')
        .setStyle(ButtonStyle.Success)
        .setEmoji('✅');

      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket')
        .setLabel('Close Ticket')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🔒');

      const row = new ActionRowBuilder().addComponents(approveBtn, closeBtn);
      return await interaction.editReply({ embeds: [payEmbed], components: [row] });
    }

    // 4. Approve Button -> Role + MongoDB + Transaction Log
    if (interaction.isButton() && interaction.customId.startsWith('approve_')) {
      if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return await interaction.reply({
          content: '❌ Sirf Admins yeh button daba sakte hain!',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferUpdate();

      const parts = interaction.customId.split('_');
      const userId = parts[1];
      const mcName = parts.slice(2).join('_');

      const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);
      if (!targetMember) {
        return await interaction.followUp({
          content: '❌ User server mein nahi mila.',
          flags: MessageFlags.Ephemeral
        });
      }

      const expiresAt = await approveMember(interaction.guild, targetMember, mcName, interaction.user);
      const expiryUnix = Math.floor(expiresAt.getTime() / 1000);

      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket')
        .setLabel('Close Ticket')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🔒');

      await interaction.editReply({ components: [new ActionRowBuilder().addComponents(closeBtn)] });
      return await interaction.followUp(
        `✅ **Payment Approved!** ${targetMember} (MC: \`${mcName}\`) ko VIP role de diya gaya hai.\n⏳ Expires: <t:${expiryUnix}:D>`
      );
    }

    // 5. Close Ticket Button
    if (interaction.isButton() && interaction.customId === 'close_ticket') {
      if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return await interaction.reply({
          content: '❌ Sirf Admins ticket close kar sakte hain!',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.reply('🔒 Yeh ticket **5 seconds** mein delete ho jayega...');
      setTimeout(() => {
        interaction.channel.delete().catch(() => null);
      }, 5000);
    }
  } catch (err) {
    console.error('❌ Interaction error:', err);
    if (interaction.isRepliable()) {
      const msg = { content: '❌ Error aaya! Render logs check karo.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg).catch(() => null);
      } else {
        await interaction.reply(msg).catch(() => null);
      }
    }
  }
});

client.login(process.env.TOKEN);
